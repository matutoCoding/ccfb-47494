// GPU 粒子系统:storage 双缓冲 + compute ping-pong
import particleWgsl from './shaders/particles.wgsl?raw';
import fieldWgsl from './shaders/field.wgsl?raw';
import type { FieldInput } from '../physics/downwash';

export const PARTICLE_STRIDE = 32; // pos(12)+life(4)+vel(12)+seed(4)

// 与 WGSL SimParams 对齐: 4*4 (dt..seed) + FieldInput 32 + 16 = 64
const UNIFORM_SIZE = 64;
// Box: 8 f32 = 32 字节
const BOX_STRIDE = 32;
export const MAX_BOXES = 8;

export interface GpuBox {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
}

export class ParticleSystem {
  private device: GPUDevice;
  private pipeline: GPUComputePipeline;
  private bindGroupA: GPUBindGroup;
  private bindGroupB: GPUBindGroup;
  private buffers: [GPUBuffer, GPUBuffer];
  private uniform: GPUBuffer;
  private boxBuffer: GPUBuffer;
  private uniformData = new Float32Array(UNIFORM_SIZE / 4);
  private count: number;
  private seed = 1;
  private toggle = false;

  constructor(device: GPUDevice, count: number) {
    this.device = device;
    this.count = count;
    const module = device.createShaderModule({ code: fieldWgsl + '\n' + particleWgsl });

    this.uniform = device.createBuffer({ size: UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.boxBuffer = device.createBuffer({
      size: BOX_STRIDE * MAX_BOXES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const byteSize = count * PARTICLE_STRIDE;
    this.buffers = [
      device.createBuffer({ size: byteSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
      device.createBuffer({ size: byteSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
    ];
    this.seedParticles(this.buffers[0]);

    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      ],
    });
    this.pipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module, entryPoint: 'main' },
    });
    const mk = (inB: GPUBuffer, outB: GPUBuffer) =>
      device.createBindGroup({
        layout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: { buffer: inB } },
          { binding: 2, resource: { buffer: outB } },
          { binding: 3, resource: { buffer: this.boxBuffer } },
        ],
      });
    this.bindGroupA = mk(this.buffers[0], this.buffers[1]);
    this.bindGroupB = mk(this.buffers[1], this.buffers[0]);
  }

  private seedParticles(buffer: GPUBuffer) {
    const data = new Float32Array(this.count * (PARTICLE_STRIDE / 4));
    for (let i = 0; i < this.count; i++) {
      const o = i * 8;
      const a = Math.random() * Math.PI * 2;
      data[o] = 0;
      data[o + 1] = 0;
      data[o + 2] = 1;
      data[o + 3] = Math.random() * 2;
      data[o + 4] = 0;
      data[o + 5] = 0;
      data[o + 6] = 0;
      data[o + 7] = Math.random();
      void a;
    }
    this.device.queue.writeBuffer(buffer, 0, data);
  }

  get particleCount() {
    return this.count;
  }

  /** 当前可读的粒子缓冲(渲染用) */
  currentBuffer(): GPUBuffer {
    return this.toggle ? this.buffers[1] : this.buffers[0];
  }

  updateBoxes(boxes: GpuBox[]) {
    const data = new Float32Array(MAX_BOXES * 8);
    boxes.slice(0, MAX_BOXES).forEach((b, i) => {
      const o = i * 8;
      data[o] = b.minX; data[o + 1] = b.maxX;
      data[o + 2] = b.minY; data[o + 3] = b.maxY;
      data[o + 4] = b.minZ; data[o + 5] = b.maxZ;
      data[o + 6] = 0; data[o + 7] = 0;
    });
    this.device.queue.writeBuffer(this.boxBuffer, 0, data);
    // SimParams.boxCount 位于 byte 48 = float index 12
    this.uniformData[12] = Math.min(boxes.length, MAX_BOXES);
  }

  writeParams(input: FieldInput, vi: number, padTop: number, dt: number, timeScale: number) {
    const d = this.uniformData;
    d[0] = dt;
    d[1] = timeScale;
    d[2] = this.count;
    d[3] = ++this.seed;
    // FieldInput @offset16: R,h,vi,ambient,ambientDir,padTop,0,0
    d[4] = input.R;
    d[5] = input.h;
    d[6] = vi;
    d[7] = input.ambientWind;
    d[8] = (input.ambientWindDirDeg * Math.PI) / 180;
    d[9] = padTop;
    d[10] = 0;
    d[11] = 0;
    this.device.queue.writeBuffer(this.uniform, 0, d);
  }

  record(pass: GPUComputePassEncoder) {
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.toggle ? this.bindGroupB : this.bindGroupA);
    pass.dispatchWorkgroups(Math.ceil(this.count / 256));
    this.toggle = !this.toggle;
  }

  destroy() {
    this.buffers.forEach((b) => b.destroy());
    this.uniform.destroy();
    this.boxBuffer.destroy();
  }
}
