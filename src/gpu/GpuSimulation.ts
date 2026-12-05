// WebGPU 计算/渲染引擎：粒子平流、统计归约、点精灵与参考线渲染

import { RENDER_WGSL, SIM_WGSL } from './shaders';
import { buildViewProj, type Mat4 } from './mat4';
import { MAX_BUILDINGS, SIM_DT } from '../physics/constants';
import type { Building, FlowParamsLike } from './engineTypes';

const PARTICLE_STRIDE = 48; // 3 × vec4
const SIM_UNIFORM_SIZE = 512; // 5 vec4(80B) + 24 vec4(384B) = 464B，256 对齐取 512
const CAM_UNIFORM_SIZE = 80; // mat4x4(64B) + vec4(16B)
const LINE_STRIDE = 32; // vec4 pos + vec4 color

export interface CameraState {
  mode: 'plan' | 'orbit';
  center: [number, number, number];
  extent: number;
  azimuthDeg: number;
  elevationDeg: number;
}

export interface GpuStats {
  maxSpeed: number;
  meanSpeed: number;
  fps: number;
  frameMs: number;
}

export class GpuSimulation {
  device!: GPUDevice;
  context!: GPUCanvasContext;
  canvas: HTMLCanvasElement;
  private simPipeline!: GPUComputePipeline;
  private initPipeline!: GPUComputePipeline;
  private reduceGroupPipeline!: GPUComputePipeline;
  private reduceFinalPipeline!: GPUComputePipeline;
  private renderPipeline!: GPURenderPipeline;
  private linePipeline!: GPURenderPipeline;
  private simBindGroup!: GPUBindGroup;
  private renderBindGroup!: GPUBindGroup;
  private lineBindGroup!: GPUBindGroup;
  private particleBuffer!: GPUBuffer;
  private partialBuffer!: GPUBuffer;
  private simUniformBuffer!: GPUBuffer;
  private camUniformBuffer!: GPUBuffer;
  private lineCamBuffer!: GPUBuffer;
  private lineBuffer!: GPUBuffer;
  private lineCount = 0;
  private stagingBuffers: GPUBuffer[] = [];
  private particleCount = 0;
  private simTime = 0;
  private lastStats: GpuStats = { maxSpeed: 0, meanSpeed: 0, fps: 0, frameMs: 0 };
  private framesSinceRead = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private lastFpsT = performance.now();
  private depthTexture!: GPUTexture;
  initialized = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  static async isSupported(): Promise<boolean> {
    return !!(navigator.gpu && (await navigator.gpu.requestAdapter()));
  }

  async init(): Promise<void> {
    if (!navigator.gpu) throw new Error('当前浏览器不支持 WebGPU，请使用 Chrome/Edge 113+');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('未找到可用的 GPU 适配器');
    this.device = await adapter.requestDevice();
    this.device.lost.then((info) => {
      if (info.reason !== 'destroyed') console.error('GPU device lost:', info.message);
    });
    this.context = this.canvas.getContext('webgpu')!;
    const format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device: this.device, format, alphaMode: 'premultiplied' });

    const simModule = this.device.createShaderModule({ code: SIM_WGSL });
    const renderModule = this.device.createShaderModule({
      code: RENDER_WGSL,
    });

    this.simUniformBuffer = this.device.createBuffer({
      size: SIM_UNIFORM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.camUniformBuffer = this.device.createBuffer({
      size: CAM_UNIFORM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.lineCamBuffer = this.device.createBuffer({
      size: CAM_UNIFORM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const simLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const renderLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    const lineLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });

    this.initPipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [simLayout] }),
      compute: { module: simModule, entryPoint: 'initParticles' },
    });
    this.simPipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [simLayout] }),
      compute: { module: simModule, entryPoint: 'advect' },
    });
    this.reduceGroupPipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [simLayout] }),
      compute: { module: simModule, entryPoint: 'reduceGroups' },
    });
    this.reduceFinalPipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [simLayout] }),
      compute: { module: simModule, entryPoint: 'reducePartials' },
    });

    // point-list 点大小：新版 WebGPU 支持 point.size 描述符，旧版本回退到 1px 点
    const renderPipelineDesc: GPURenderPipelineDescriptor = {
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [renderLayout] }),
      vertex: { module: renderModule, entryPoint: 'vsMain' },
      fragment: {
        module: renderModule,
        entryPoint: 'fsMain',
        targets: [{
          format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'point-list' },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less',
      },
    };
    try {
      this.renderPipeline = this.device.createRenderPipeline({
        ...renderPipelineDesc,
        point: { size: 2.5 },
      } as GPURenderPipelineDescriptor);
    } catch {
      this.renderPipeline = this.device.createRenderPipeline(renderPipelineDesc);
    }

    // 线渲染管线使用 group 1；group 0 用粒子渲染布局占位（该管线不访问 group 0）
    this.linePipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [renderLayout, lineLayout] }),
      vertex: {
        module: renderModule,
        entryPoint: 'lineVs',
        buffers: [{
          arrayStride: LINE_STRIDE,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x4' },
            { shaderLocation: 1, offset: 16, format: 'float32x4' },
          ],
        }],
      },
      fragment: {
        module: renderModule,
        entryPoint: 'lineFs',
        targets: [{ format }],
      },
      primitive: { topology: 'line-list' },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less',
      },
    });

    this.lineBuffer = this.device.createBuffer({
      size: 8 * 1024 * LINE_STRIDE,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.initialized = true;
  }

  /** 按粒子数（重）建存储缓冲；数量不变时不重建 */
  setParticleCount(count: number): void {
    if (count === this.particleCount && this.particleBuffer) return;
    this.allocateParticles(count);
  }

  /** 强制重建并重新播种（切换机型/坪时调用） */
  forceReseed(count: number): void {
    if (this.particleBuffer) {
      this.particleBuffer.destroy();
      this.partialBuffer?.destroy();
      this.stagingBuffers.forEach((b) => b.destroy());
      this.stagingBuffers = [];
      this.particleBuffer = null as unknown as GPUBuffer;
      this.particleCount = 0;
    }
    this.allocateParticles(count);
  }

  private allocateParticles(count: number): void {
    if (count === this.particleCount && this.particleBuffer) return;
    if (this.particleBuffer) {
      this.particleBuffer.destroy();
      this.partialBuffer?.destroy();
      this.stagingBuffers.forEach((b) => b.destroy());
    }
    this.particleCount = count;
    const groups = Math.ceil(count / 256);
    this.particleBuffer = this.device.createBuffer({
      size: count * PARTICLE_STRIDE,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX,
    });
    this.partialBuffer = this.device.createBuffer({
      size: groups * 8,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    // 环形池：mapAsync 完成前同一缓冲不会被再次 copy（快速连续帧也安全）
    this.stagingBuffers = Array.from({ length: 8 }, () => this.device.createBuffer({
      size: 8,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    }));
    this.simBindGroup = this.device.createBindGroup({
      layout: this.initPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.simUniformBuffer } },
        { binding: 1, resource: { buffer: this.particleBuffer } },
        { binding: 2, resource: { buffer: this.partialBuffer } },
      ],
    });
    this.renderBindGroup = this.device.createBindGroup({
      layout: this.renderPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.camUniformBuffer } },
        { binding: 1, resource: { buffer: this.particleBuffer } },
      ],
    });
    this.seedParticles();
  }

  private seedParticles(): void {
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.initPipeline);
    pass.setBindGroup(0, this.simBindGroup);
    pass.dispatchWorkgroups(Math.ceil(this.particleCount / 256));
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    this.simTime = 0;
  }

  private lastFlow: { p: FlowParamsLike; buildings: Building[]; extent: number } | null = null;

  /** 写入流场参数（每帧或参数变化时）；simTime 由 frame() 内部推进 */
  updateUniforms(p: FlowParamsLike, buildings: Building[], extent: number): void {
    this.lastFlow = { p, buildings, extent };
    this.writeSimUniforms(p, buildings, extent);
  }

  private writeSimUniforms(p: FlowParamsLike, buildings: Building[], extent: number): void {
    const data = new Float32Array(SIM_UNIFORM_SIZE / 4);
    data.set([p.R, p.viOge, p.viH, p.h], 0);
    data.set([p.rotorX, p.rotorY, p.rotorZ, p.surfaceZ], 4);
    data.set([p.roofHalfX, p.roofHalfY, p.windSpeed, p.windBearingRad], 8);
    data.set([p.turbulence, this.simTime, SIM_DT, 0], 12);
    data.set([this.particleCount, extent, 0, 0], 16);
    for (let i = 0; i < MAX_BUILDINGS; i++) {
      const b = buildings[i];
      const base = 20 + i * 8;
      if (b) {
        data[base] = b.x;
        data[base + 1] = b.y;
        data[base + 2] = b.z;
        data[base + 3] = 0;
        data[base + 4] = b.halfX;
        data[base + 5] = b.halfY;
        data[base + 6] = b.height;
        data[base + 7] = -1;
      } else {
        data[base + 4] = 0; // halfX=0 表示空槽，着色器跳过
      }
    }
    this.device.queue.writeBuffer(this.simUniformBuffer, 0, data);
  }

  /** 更新参考线（场景变化时） */
  updateLines(verts: Float32Array): void {
    this.lineCount = verts.length / 8;
    if (verts.byteLength > this.lineBuffer.size) {
      this.lineBuffer.destroy();
      this.lineBuffer = this.device.createBuffer({
        size: Math.max(this.lineBuffer.size * 2, verts.byteLength),
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    }
    this.device.queue.writeBuffer(this.lineBuffer, 0, verts);
    this.lineBindGroup = this.device.createBindGroup({
      layout: this.linePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.lineCamBuffer } },
        { binding: 1, resource: { buffer: this.lineBuffer } },
      ],
    });
  }

  get lineVertexCount(): number {
    return this.lineCount;
  }

  /** 供测试/外部直接切换相机模式 */
  setCamera(patch: Partial<CameraState>): void {
    Object.assign(this.cameraState, patch);
  }
  cameraStatePublic(): CameraState {
    return this.cameraState;
  }
  private cameraState: CameraState = {
    mode: 'plan',
    center: [0, 0, 0],
    extent: 50,
    azimuthDeg: 45,
    elevationDeg: 35,
  };

  private ensureDepth(): void {
    const w = this.canvas.clientWidth * devicePixelRatio;
    const h = this.canvas.clientHeight * devicePixelRatio;
    // 同步 canvas 位图尺寸（否则与 depth texture 尺寸不匹配）
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (!this.depthTexture || this.depthTexture.width !== w || this.depthTexture.height !== h) {
      this.depthTexture?.destroy();
      this.depthTexture = this.device.createTexture({
        size: [w, h],
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    }
  }

  /** 推进一帧并渲染；steps>1 时做多次计算步进（加速收敛） */
  frame(cam: CameraState, steps = 1): GpuStats {
    const t0 = performance.now();
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    const viewProj: Mat4 = buildViewProj({
      mode: cam.mode,
      center: cam.center,
      extent: cam.extent,
      aspect,
      azimuthDeg: cam.azimuthDeg,
      elevationDeg: cam.elevationDeg,
    });
    this.device.queue.writeBuffer(
      this.camUniformBuffer,
      0,
      new Float32Array([...viewProj, this.particleCount, cam.mode === 'plan' ? 0 : 1, 0, 0]),
    );
    this.device.queue.writeBuffer(this.lineCamBuffer, 0, new Float32Array([...viewProj, 0, 0, 0, 0]));

    this.ensureDepth();
    const encoder = this.device.createCommandEncoder();

    for (let s = 0; s < steps; s++) {
      this.simTime += SIM_DT;
      if (this.lastFlow && s === 0) {
        this.writeSimUniforms(this.lastFlow.p, this.lastFlow.buildings, this.lastFlow.extent);
      }
      const groups = Math.ceil(this.particleCount / 256);
      const cpass = encoder.beginComputePass();
      cpass.setPipeline(this.simPipeline);
      cpass.setBindGroup(0, this.simBindGroup);
      cpass.dispatchWorkgroups(groups);
      cpass.setPipeline(this.reduceGroupPipeline);
      cpass.dispatchWorkgroups(groups);
      cpass.setPipeline(this.reduceFinalPipeline);
      cpass.dispatchWorkgroups(1);
      cpass.end();
    }

    // 每 90 帧回读一次统计；仅使用确定处于 unmapped 的槽位，全部繁忙则本轮跳过
    this.framesSinceRead++;
    if (this.framesSinceRead >= 90) {
      this.framesSinceRead = 0;
      const slot = this.stagingBuffers.findIndex((b) => b.mapState === 'unmapped');
      if (slot >= 0) {
        encoder.copyBufferToBuffer(this.partialBuffer, 0, this.stagingBuffers[slot], 0, 8);
        this.readStats(this.stagingBuffers[slot]);
      }
    }

    const view = this.context.getCurrentTexture().createView();
    const rpass = encoder.beginRenderPass({
      colorAttachments: [{
        view,
        clearValue: { r: 0.04, g: 0.06, b: 0.1, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.depthTexture.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    if (this.lineCount > 0) {
      rpass.setPipeline(this.linePipeline);
      rpass.setBindGroup(0, this.lineBindGroup);
      rpass.setVertexBuffer(0, this.lineBuffer);
      rpass.draw(this.lineCount);
    }
    rpass.setPipeline(this.renderPipeline);
    rpass.setBindGroup(0, this.renderBindGroup);
    rpass.draw(this.particleCount);
    rpass.end();
    this.device.queue.submit([encoder.finish()]);

    const frameMs = performance.now() - t0;
    this.fpsAccum += frameMs;
    this.fpsFrames++;
    const now = performance.now();
    if (now - this.lastFpsT > 500) {
      this.lastStats.fps = (this.fpsFrames * 1000) / (now - this.lastFpsT);
      this.lastStats.frameMs = this.fpsAccum / this.fpsFrames;
      this.lastFpsT = now;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
    return { ...this.lastStats };
  }

  /** 显式异步回读当前统计（await 期间事件循环可推进 mapAsync；测试用） */
  async readStatsNow(): Promise<{ maxSpeed: number; meanSpeed: number }> {
    const buffer = this.device.createBuffer({
      size: 8,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.partialBuffer, 0, buffer, 0, 8);
    this.device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const view = new Float32Array(buffer.getMappedRange().slice(0));
    const result = { maxSpeed: view[0], meanSpeed: view[1] / Math.max(1, this.particleCount) };
    buffer.unmap();
    buffer.destroy();
    return result;
  }

  private readStats(buffer: GPUBuffer): void {
    buffer.mapAsync(GPUMapMode.READ).then(() => {
      const view = new Float32Array(buffer.getMappedRange().slice(0));
      buffer.unmap();
      this.lastStats.maxSpeed = view[0];
      this.lastStats.meanSpeed = view[1] / Math.max(1, this.particleCount);
    }).catch(() => {
      // 缓冲繁忙（切换规模等）时跳过本次回读
    });
  }

  destroy(): void {
    this.particleBuffer?.destroy();
    this.partialBuffer?.destroy();
    this.simUniformBuffer?.destroy();
    this.camUniformBuffer?.destroy();
    this.lineBuffer?.destroy();
    this.lineCamBuffer?.destroy();
    this.stagingBuffers.forEach((b) => b.destroy());
    this.depthTexture?.destroy();
  }
}
