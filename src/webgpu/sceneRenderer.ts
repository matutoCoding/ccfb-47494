// 场景渲染器:不透明网格 / 线段 / 热力图 / 粒子,每帧单次提交(compute+render 共用 encoder)
import sceneWgsl from './shaders/scene.wgsl?raw';
import lineWgsl from './shaders/lines.wgsl?raw';
import heatWgsl from './shaders/heatmap.wgsl?raw';
import particleWgsl from './shaders/particleRender.wgsl?raw';
import { OrbitCamera } from './math';
import type { Geometry } from './geometry';

const CAMERA_SIZE = 80; // mat4(64) + eye(12) + pad(4)
// 粒子相机:Camera(mat4 64 + eye16 + right16 + up16) = 112
const PARTICLE_CAMERA_SIZE = 112;
// SceneUniforms: camera(80) + color(16) + model(64) + 4f32(16) = 176
const SCENE_UNIFORM_SIZE = 176;
// HeatUniforms: camera(80) + 7 f32/u32 + pad = 112
const HEAT_UNIFORM_SIZE = 112;

interface Mesh {
  vertex: GPUBuffer;
  index: GPUBuffer;
  count: number;
}

interface FrameCtx {
  encoder: GPUCommandEncoder;
  pass: GPURenderPassEncoder;
}

export class SceneRenderer {
  device: GPUDevice;
  context: GPUCanvasContext;
  format: GPUTextureFormat;
  private cameraBuf: GPUBuffer;
  private particleCamBuf: GPUBuffer;
  private sceneBuf: GPUBuffer;
  private scenePipeline: GPURenderPipeline;
  private linePipeline: GPURenderPipeline;
  private heatPipeline: GPURenderPipeline;
  private particlePipeline: GPURenderPipeline;
  private particleBindLayout: GPUBindGroupLayout;
  private heatBindLayout: GPUBindGroupLayout;
  private heatBuf: GPUBuffer;
  private heatStorage: GPUBuffer | null = null;
  private heatBind: GPUBindGroup | null = null;
  private depth: GPUTexture;
  private canvas: HTMLCanvasElement;
  private frame: FrameCtx | null = null;
  private particleBinds = new WeakMap<GPUBuffer, GPUBindGroup>();
  private lineBufferCache = new WeakMap<Float32Array, GPUBuffer>();
  meshes = new Map<string, Mesh>();

  constructor(device: GPUDevice, canvas: HTMLCanvasElement) {
    this.device = device;
    this.canvas = canvas;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('WebGPU canvas context unavailable');
    this.context = context;
    context.configure({ device, format: this.format, alphaMode: 'opaque' });

    this.cameraBuf = device.createBuffer({ size: CAMERA_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.particleCamBuf = device.createBuffer({ size: PARTICLE_CAMERA_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sceneBuf = device.createBuffer({ size: SCENE_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.heatBuf = device.createBuffer({ size: HEAT_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    const sceneModule = device.createShaderModule({ code: sceneWgsl });
    const lineModule = device.createShaderModule({ code: lineWgsl });
    const heatModule = device.createShaderModule({ code: heatWgsl });
    const particleModule = device.createShaderModule({ code: particleWgsl });

    this.depth = this.makeDepth();

    this.scenePipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module: sceneModule,
        buffers: [{ arrayStride: 24, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }],
      },
      fragment: { module: sceneModule, targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: this.depthState(),
    });

    this.linePipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module: lineModule,
        buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }],
      },
      fragment: { module: lineModule, targets: [{ format: this.format }] },
      primitive: { topology: 'line-list' },
      depthStencil: this.depthState(),
    });

    this.heatBindLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    this.heatPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.heatBindLayout] }),
      vertex: { module: heatModule, entryPoint: 'vs' },
      fragment: {
        module: heatModule,
        entryPoint: 'fs',
        targets: [{
          format: this.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: { ...this.depthState(), depthWriteEnabled: false },
    });

    this.particleBindLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    this.particlePipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.particleBindLayout] }),
      vertex: { module: particleModule, entryPoint: 'vs' },
      fragment: {
        module: particleModule,
        entryPoint: 'fs',
        targets: [{
          format: this.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: { ...this.depthState(), depthWriteEnabled: false },
    });
  }

  private depthState(): GPUDepthStencilState {
    return { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' };
  }

  private makeDepth(): GPUTexture {
    return this.device.createTexture({
      size: [this.canvas.width, this.canvas.height],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.depth.destroy();
      this.depth = this.makeDepth();
    }
  }

  uploadMesh(name: string, geo: Geometry) {
    const old = this.meshes.get(name);
    if (old) {
      old.vertex.destroy();
      old.index.destroy();
    }
    const vertex = this.device.createBuffer({ size: geo.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    const index = this.device.createBuffer({ size: geo.indices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(vertex, 0, geo.vertices);
    this.device.queue.writeBuffer(index, 0, geo.indices);
    this.meshes.set(name, { vertex, index, count: geo.indices.length });
  }

  private lineBuffer(points: Float32Array): GPUBuffer {
    let buf = this.lineBufferCache.get(points);
    if (!buf) {
      buf = this.device.createBuffer({ size: points.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      this.lineBufferCache.set(points, buf);
    }
    this.device.queue.writeBuffer(buf, 0, points);
    return buf;
  }

  writeCamera(camera: OrbitCamera) {
    const aspect = this.canvas.width / this.canvas.height;
    const vp = camera.viewProj(aspect);
    const eye = camera.eye();
    const data = new Float32Array(SCENE_UNIFORM_SIZE / 4);
    data.set(vp, 0);
    data[16] = eye[0];
    data[17] = eye[1];
    data[18] = eye[2];
    this.device.queue.writeBuffer(this.cameraBuf, 0, data.slice(0, 20));
    this.device.queue.writeBuffer(this.sceneBuf, 0, data);
    this.device.queue.writeBuffer(this.heatBuf, 0, data);

    // 粒子相机:mat4 + eye + right + up(112 字节,各 vec4 对齐)
    const p = new Float32Array(PARTICLE_CAMERA_SIZE / 4);
    p.set(vp, 0);
    const r = camera.right();
    const u = camera.up();
    p[16] = eye[0]; p[17] = eye[1]; p[18] = eye[2];
    p[20] = r[0]; p[21] = r[1]; p[22] = r[2];
    p[24] = u[0]; p[25] = u[1]; p[26] = u[2];
    this.device.queue.writeBuffer(this.particleCamBuf, 0, p);
  }

  private writeSceneColor(color: [number, number, number, number], model: Float32Array | null, padTop: number) {
    const d = new Float32Array((SCENE_UNIFORM_SIZE - CAMERA_SIZE) / 4);
    d[0] = color[0]; d[1] = color[1]; d[2] = color[2]; d[3] = color[3];
    if (model) d.set(model, 4);
    else {
      const ident = new Float32Array(16);
      ident[0] = ident[5] = ident[10] = ident[15] = 1;
      d.set(ident, 4);
    }
    d[20] = padTop;
    this.device.queue.writeBuffer(this.sceneBuf, CAMERA_SIZE, d);
  }

  /** 开启一帧:先跑 compute(粒子),再进入 render pass */
  beginFrame(clear: [number, number, number, number], computeFn: (enc: GPUCommandEncoder) => void) {
    const encoder = this.device.createCommandEncoder();
    computeFn(encoder);
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.depth.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    this.frame = { encoder, pass };
  }

  endFrame() {
    if (!this.frame) return;
    this.frame.pass.end();
    this.device.queue.submit([this.frame.encoder.finish()]);
    this.frame = null;
  }

  private requirePass() {
    if (!this.frame) throw new Error('call beginFrame first');
    return this.frame.pass;
  }

  /** 当前帧的 render pass(beginFrame 之后、endFrame 之前有效) */
  currentPass(): GPURenderPassEncoder {
    return this.requirePass();
  }

  drawMesh(name: string, color: [number, number, number, number], model: Float32Array | null = null) {
    const mesh = this.meshes.get(name);
    if (!mesh) return;
    const pass = this.requirePass();
    this.writeSceneColor(color, model, 0);
    const bg = this.device.createBindGroup({
      layout: this.scenePipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.sceneBuf } }],
    });
    pass.setPipeline(this.scenePipeline);
    pass.setBindGroup(0, bg);
    pass.setVertexBuffer(0, mesh.vertex);
    pass.setIndexBuffer(mesh.index, 'uint32');
    pass.drawIndexed(mesh.count);
  }

  drawLines(points: Float32Array, color: [number, number, number, number], model: Float32Array | null = null) {
    const pass = this.requirePass();
    const buf = this.lineBuffer(points);
    this.writeSceneColor(color, model, 0);
    const bg = this.device.createBindGroup({
      layout: this.linePipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.sceneBuf } }],
    });
    pass.setPipeline(this.linePipeline);
    pass.setBindGroup(0, bg);
    pass.setVertexBuffer(0, buf);
    pass.draw(points.length / 3);
  }

  drawHeatmap(winds: Float32Array, n: number, half: number, cell: number, padTop: number, safe: number, caution: number, alpha: number) {
    const pass = this.requirePass();
    if (!this.heatStorage || this.heatStorage.size < winds.byteLength) {
      this.heatStorage?.destroy();
      this.heatStorage = this.device.createBuffer({ size: winds.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      this.heatBind = this.device.createBindGroup({
        layout: this.heatBindLayout,
        entries: [
          { binding: 0, resource: { buffer: this.heatBuf } },
          { binding: 1, resource: { buffer: this.heatStorage } },
        ],
      });
    }
    this.device.queue.writeBuffer(this.heatStorage, 0, winds);
    const d = new Float32Array(8);
    d[0] = half; d[1] = cell; d[3] = padTop; d[4] = safe; d[5] = caution; d[6] = alpha;
    new Uint32Array(d.buffer)[2] = n;
    this.device.queue.writeBuffer(this.heatBuf, CAMERA_SIZE, d);
    pass.setPipeline(this.heatPipeline);
    pass.setBindGroup(0, this.heatBind!);
    pass.draw(6, n * n);
  }

  drawParticles(particleBuffer: GPUBuffer, count: number) {
    const pass = this.requirePass();
    let bind = this.particleBinds.get(particleBuffer);
    if (!bind) {
      bind = this.device.createBindGroup({
        layout: this.particleBindLayout,
        entries: [
          { binding: 0, resource: { buffer: this.particleCamBuf } },
          { binding: 1, resource: { buffer: particleBuffer } },
        ],
      });
      this.particleBinds.set(particleBuffer, bind);
    }
    pass.setPipeline(this.particlePipeline);
    pass.setBindGroup(0, bind);
    pass.draw(count * 4);
  }

  destroy() {
    this.meshes.forEach((m) => {
      m.vertex.destroy();
      m.index.destroy();
    });
    this.cameraBuf.destroy();
    this.particleCamBuf.destroy();
    this.sceneBuf.destroy();
    this.heatBuf.destroy();
    this.heatStorage?.destroy();
    this.depth.destroy();
  }
}
