/**
 * WebGPU renderer for the downwash scene: particles (compute + point sprites),
 * solid geometry, ground heat map, and debris/approach lines.
 *
 * Everything degrades: if WebGPU is unavailable or the adapter is null the
 * caller gets a renderer with `ready === false` and draws a 2-D fallback.
 */
import { COMPUTE_WGSL, RENDER_WGSL, MESH_WGSL, LINE_WGSL, HEATMAP_WGSL } from './gpu/shaders';
import { buildDebrisLines, approachLine, FLOATS_PER_VERTEX, sceneExtent, type MeshData } from './scene';
import type { FieldEnv } from '../physics/field';
import type { OrbitCamera } from './math3d';
import { orbitMatrices } from './math3d';
import type { DebrisTrajectory, HazardZone, PadSpec, SiteSpec } from '../data/types';
import { compassToUnit, gustFactor } from '../physics/rotorwash';

export const MAX_PARTICLES = 262144;
export const SOURCE_SLOTS = 8;

export interface SceneInputs {
  site: SiteSpec;
  pad: PadSpec;
  env: FieldEnv;
  zones: HazardZone[];
  debris: DebrisTrajectory[];
  approachFromDeg: number;
  corridorLength: number;
  /** whether the pad surface is being used as the sim floor */
  hoverHeight: number;
  camera: OrbitCamera;
  particleCount: number;
  playing: boolean;
}

export interface RenderStats {
  fps: number;
  particles: number;
  gpuMs: number;
}

const SOURCE_BYTES = SOURCE_SLOTS * 32;
const PARAMS_BYTES = 80;
const CAM_BYTES = 160; // mat4 + 4 vec4
const HEAT_BYTES = 112; // mat4 + 3 vec4

export class DownwashRenderer {
  ready = false;
  reason = '';
  device: GPUDevice | null = null;
  private ctx: GPUCanvasContext | null = null;
  private format: GPUTextureFormat = 'bgra8unorm';
  private canvas: HTMLCanvasElement;

  private particleBuf: GPUBuffer | null = null;
  private paramsBuf: GPUBuffer | null = null;
  private sourceBuf: GPUBuffer | null = null;
  private camBuf: GPUBuffer | null = null;
  private heatBuf: GPUBuffer | null = null;
  private meshBuf: GPUBuffer | null = null;
  private meshIdx: GPUBuffer | null = null;
  private lineBuf: GPUBuffer | null = null;
  private debBuf: GPUBuffer | null = null;
  private appBuf: GPUBuffer | null = null;

  private computePipeline: GPUComputePipeline | null = null;
  private particlePipeline: GPURenderPipeline | null = null;
  private meshPipeline: GPURenderPipeline | null = null;
  private linePipeline: GPURenderPipeline | null = null;
  private heatPipeline: GPURenderPipeline | null = null;

  private computeBG: GPUBindGroup | null = null;
  private particleBG: GPUBindGroup | null = null;
  private meshBG: GPUBindGroup | null = null;
  private lineBG: GPUBindGroup | null = null;
  private heatBG: GPUBindGroup | null = null;
  private heatDraws: Array<{ x: number; y: number; z: number; hx: number; hy: number; alpha: number }> = [];

  private counts = { mesh: 0, indices: 0, debris: 0, approach: 0 };
  private heatN = 96;
  private depthTex: GPUTexture | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  async init(): Promise<boolean> {
    if (!navigator.gpu) {
      this.reason = '浏览器不支持 WebGPU（navigator.gpu 缺失）';
      return false;
    }
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) {
        this.reason = '未获取到 GPU 适配器（可能被驱动或策略禁用）';
        return false;
      }
      const device = await adapter.requestDevice();
      this.device = device;
      device.lost.then((info) => {
        this.ready = false;
        this.reason = `GPU 设备丢失：${info.reason} ${info.message}`;
      });
      const ctx = this.canvas.getContext('webgpu') as GPUCanvasContext | null;
      if (!ctx) {
        this.reason = 'canvas.getContext("webgpu") 返回空';
        return false;
      }
      this.ctx = ctx;
      this.format = navigator.gpu.getPreferredCanvasFormat();
      ctx.configure({
        device,
        format: this.format,
        alphaMode: 'opaque',
      });
      await this.createResources(device);
      this.resize();
      this.ready = true;
      return true;
    } catch (e) {
      this.reason = `WebGPU 初始化失败：${(e as Error).message}`;
      return false;
    }
  }

  private async createResources(device: GPUDevice) {
    const compMod = device.createShaderModule({ code: COMPUTE_WGSL, label: 'downwash-compute' });
    const rendMod = device.createShaderModule({ code: RENDER_WGSL, label: 'particle-render' });
    const meshMod = device.createShaderModule({ code: MESH_WGSL, label: 'mesh' });
    const lineMod = device.createShaderModule({ code: LINE_WGSL, label: 'lines' });
    const heatMod = device.createShaderModule({ code: HEATMAP_WGSL, label: 'heatmap' });
    for (const [m, name] of [
      [compMod, 'compute'],
      [rendMod, 'particle-render'],
      [meshMod, 'mesh'],
      [lineMod, 'lines'],
      [heatMod, 'heatmap'],
    ] as Array<[GPUShaderModule, string]>) {
      const info = await m.getCompilationInfo();
      const errs = info.messages.filter((x) => x.type === 'error');
      if (errs.length) {
        console.error(`[${name}] shader errors`, errs.map((e) => `${e.lineNum}:${e.message}`).join('\n'));
        this.reason = `着色器编译失败（${name}）：${errs[0].message}`;
        throw new Error(this.reason);
      }
    }

    this.particleBuf = device.createBuffer({
      size: MAX_PARTICLES * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      label: 'particles',
    });
    this.paramsBuf = device.createBuffer({
      size: PARAMS_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.sourceBuf = device.createBuffer({
      size: SOURCE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.camBuf = device.createBuffer({
      size: CAM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.heatBuf = device.createBuffer({
      size: HEAT_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.meshBuf = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      label: 'mesh-vertices',
    });
    this.meshIdx = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    this.lineBuf = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.debBuf = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.appBuf = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    this.computePipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module: compMod, entryPoint: 'main' },
    });
    this.particlePipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: rendMod, entryPoint: 'vs_main' },
      fragment: {
        module: rendMod,
        entryPoint: 'fs_main',
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: false,
        depthCompare: 'less-equal',
      },
    });
    this.meshPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: meshMod, entryPoint: 'vs_main', buffers: vertexLayouts() },
      fragment: {
        module: meshMod,
        entryPoint: 'fs_main',
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less',
      },
    });
    this.linePipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module: lineMod,
        entryPoint: 'vs_main',
        buffers: [
          {
            arrayStride: 28,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x4' },
            ],
          },
        ],
      },
      fragment: {
        module: lineMod,
        entryPoint: 'fs_main',
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            },
          },
        ],
      },
      primitive: { topology: 'line-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less' },
    });
    this.heatPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: heatMod, entryPoint: 'vs_main' },
      fragment: {
        module: heatMod,
        entryPoint: 'fs_main',
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
    });

    this.computeBG = device.createBindGroup({
      layout: this.computePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.particleBuf } },
        { binding: 1, resource: { buffer: this.paramsBuf } },
        { binding: 2, resource: { buffer: this.sourceBuf } },
      ],
    });
    this.particleBG = device.createBindGroup({
      layout: this.particlePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.camBuf } },
        { binding: 1, resource: { buffer: this.particleBuf } },
      ],
    });
    this.meshBG = device.createBindGroup({
      layout: this.meshPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.camBuf } }],
    });
    this.lineBG = device.createBindGroup({
      layout: this.linePipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.camBuf } }],
    });
    this.heatBG = device.createBindGroup({
      layout: this.heatPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuf } },
        { binding: 1, resource: { buffer: this.heatBuf } },
        { binding: 2, resource: { buffer: this.sourceBuf } },
      ],
    });
  }

  /** Recompute the heat-grid vertex count for the extent. */
  resize(): { width: number; height: number; dpr: number } {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, this.canvas.clientWidth);
    const h = Math.max(240, this.canvas.clientHeight);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (!this.depthTex || this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
      if (this.device) {
        this.depthTex?.destroy();
        this.depthTex = this.device.createTexture({
          size: [pw, ph],
          format: 'depth24plus',
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
      }
    }
    return { width: w, height: h, dpr };
  }

  private ensureSize(buf: GPUBuffer | null, bytes: number, usage: number, device: GPUDevice, old?: GPUBuffer | null): GPUBuffer {
    if (buf && buf.size >= bytes) return buf;
    const nb = device.createBuffer({ size: Math.max(256, bytes), usage });
    if (old) old.destroy();
    return nb;
  }

  uploadMesh(mesh: MeshData) {
    if (!this.device) return;
    const d = this.device;
    this.meshBuf = this.ensureSize(this.meshBuf, mesh.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, d, this.meshBuf);
    d.queue.writeBuffer(this.meshBuf, 0, mesh.vertices as unknown as ArrayBufferView<ArrayBuffer>, 0, mesh.vertices.length);
    this.counts.mesh = mesh.vertices.length / FLOATS_PER_VERTEX;
    if (mesh.indices.length % 2 === 1) {
      // pad to a multiple of 2 for a Uint32 index buffer alignment
    }
    this.meshIdx = this.ensureSize(this.meshIdx, mesh.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, d, this.meshIdx);
    d.queue.writeBuffer(this.meshIdx, 0, mesh.indices as unknown as ArrayBufferView<ArrayBuffer>, 0, mesh.indices.length);
    this.counts.indices = mesh.indices.length;
  }

  uploadDebris(debris: DebrisTrajectory[], padElevation: number) {
    if (!this.device) return;
    const data = buildDebrisLines(debris, padElevation);
    const d = this.device;
    this.debBuf = this.ensureSize(this.debBuf, data.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, d, this.debBuf);
    if (data.count) d.queue.writeBuffer(this.debBuf, 0, data.vertices as unknown as ArrayBufferView<ArrayBuffer>, 0, data.vertices.length);
    this.counts.debris = data.count;
  }

  uploadApproach(pad: PadSpec, fromDeg: number, length: number, offset: number) {
    if (!this.device) return;
    const data = approachLine(pad, fromDeg, length, offset);
    const d = this.device;
    this.appBuf = this.ensureSize(this.appBuf, data.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, d, this.appBuf);
    if (data.count) d.queue.writeBuffer(this.appBuf, 0, data.vertices as unknown as ArrayBufferView<ArrayBuffer>, 0, data.vertices.length);
    this.counts.approach = data.count;
  }

  /** Clear/reset the particle buffer (call when the field changes materially). */
  resetParticles(inputs: SceneInputs) {
    if (!this.device || !this.particleBuf) return;
    const n = Math.min(inputs.particleCount, MAX_PARTICLES);
    const data = new Float32Array(n * 8);
    const srcX = inputs.pad.center.x;
    const srcY = inputs.pad.center.y;
    const R = inputs.env.sources[0]?.radius ?? 5;
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * R * 0.95;
      data[i * 8] = srcX + Math.cos(ang) * rr;
      data[i * 8 + 1] = srcY + Math.sin(ang) * rr;
      data[i * 8 + 2] = inputs.pad.elevation + inputs.hoverHeight * (0.25 + 0.7 * Math.random());
      data[i * 8 + 3] = Math.random() * 3;
      data[i * 8 + 4] = 0;
      data[i * 8 + 5] = Math.random();
      data[i * 8 + 6] = 0;
      data[i * 8 + 7] = 2.4 + 2.2 * Math.random();
    }
    this.device.queue.writeBuffer(this.particleBuf, 0, data, 0, data.length);
  }

  private writeParams(inputs: SceneInputs, dt: number, time: number, simTime: number) {
    if (!this.device) return;
    const p = new ArrayBuffer(PARAMS_BYTES);
    const u32 = new Uint32Array(p);
    const f32 = new Float32Array(p);
    const env = inputs.env;
    const n = Math.min(inputs.particleCount, MAX_PARTICLES);
    const useCorr = env.sources.length > 1 ? 1 : 0;
    u32[0] = n;
    u32[1] = Math.min(env.sources.length, SOURCE_SLOTS);
    u32[2] = inputs.pad.shape === 'square' ? 1 : 0;
    u32[3] = useCorr;
    f32[4] = inputs.pad.center.x;
    f32[5] = inputs.pad.center.y;
    f32[6] = Math.max(inputs.pad.size * 0.75, (env.sources[0]?.radius ?? 5) * 2);
    f32[7] = inputs.pad.elevation;
    const gust = gustFactor(env.turbulence);
    const windTo = compassToUnit(env.ambientFromDeg + 180);
    f32[8] = env.ambientSpeed;
    f32[9] = windTo.x;
    f32[10] = windTo.y;
    f32[11] = env.ambientSpeed * 0.4;
    f32[12] = dt;
    f32[13] = simTime;
    f32[14] = gust;
    f32[15] = env.turbulence;
    f32[16] = inputs.pad.elevation;
    f32[17] = time;
    f32[18] = Math.max(sceneExtent(inputs.site), 70);
    f32[19] = 0;
    this.device.queue.writeBuffer(this.paramsBuf!, 0, p);

    // sources
    const sb = new Float32Array(SOURCE_SLOTS * 8);
    env.sources.slice(0, SOURCE_SLOTS).forEach((s, i) => {
      sb[i * 8] = s.x;
      sb[i * 8 + 1] = s.y;
      sb[i * 8 + 2] = s.baseZ;
      sb[i * 8 + 3] = s.hover;
      sb[i * 8 + 4] = s.radius;
      sb[i * 8 + 5] = s.vi2;
      sb[i * 8 + 6] = i === 0 ? 0 : 1;
      sb[i * 8 + 7] = 0;
    });
    this.device.queue.writeBuffer(this.sourceBuf!, 0, sb, 0, sb.length);
  }

  private writeCamera(c: OrbitCamera, aspect: number, pointScale: number) {
    if (!this.device) return;
    const { viewProj, eye, right, up } = orbitMatrices(c, aspect);
    const buf = new ArrayBuffer(CAM_BYTES);
    const f = new Float32Array(buf);
    f.set(viewProj, 0);
    f[16] = right.x;
    f[17] = right.y;
    f[18] = right.z;
    f[19] = 0;
    f[20] = up.x;
    f[21] = up.y;
    f[22] = up.z;
    f[23] = 0;
    f[24] = eye.x;
    f[25] = eye.y;
    f[26] = eye.z;
    f[27] = 0;
    f[28] = pointScale;
    f[29] = 0.02;
    f[30] = 0;
    f[31] = 0;
    this.device.queue.writeBuffer(this.camBuf!, 0, buf);
  }

  private writeHeat(camera: OrbitCamera, aspect: number, gust: number, ambient: number, draw: { x: number; y: number; z: number; hx: number; hy: number; alpha: number }) {
    if (!this.device) return;
    const { viewProj } = orbitMatrices(camera, aspect);
    const buf = new ArrayBuffer(HEAT_BYTES);
    const f = new Float32Array(buf);
    f.set(viewProj, 0);
    f[16] = draw.x;
    f[17] = draw.y;
    f[18] = draw.z;
    f[19] = 0;
    f[20] = draw.hx;
    f[21] = draw.hy;
    f[22] = draw.alpha;
    f[23] = gust;
    f[24] = this.heatN;
    f[25] = ambient;
    this.device.queue.writeBuffer(this.heatBuf!, 0, buf);
  }

  /** Plan the heat overlay planes for a scene (deck level + ground spill). */
  private planHeat(inputs: SceneInputs) {
    const pad = inputs.pad;
    const R = inputs.env.sources[0]?.radius ?? pad.size / 2;
    const extent = Math.min(sceneExtent(inputs.site) * 0.8, 130);
    const deckHalf = Math.min(Math.max(pad.size * 1.15, 3.4 * R), extent);
    const carrier = inputs.site.buildings.find((b) => b.id === pad.buildingId);
    const draws: Array<{ x: number; y: number; z: number; hx: number; hy: number; alpha: number }> = [];
    if (pad.kind === 'rooftop') {
      const hx = Math.min(deckHalf, (carrier?.width ?? pad.size * 1.4) / 2 + 1);
      const hy = Math.min(deckHalf, (carrier?.depth ?? pad.size * 1.4) / 2 + 1);
      draws.push({ x: pad.center.x, y: pad.center.y, z: pad.elevation + 0.035, hx, hy, alpha: 0.55 });
      // The ground below a rooftop pad is assessed numerically (pedestrian
      // zones + ground spill zones); drawing a second heat plane there reads
      // as a wall of colour from most camera angles, so it is omitted.
    } else {
      draws.push({ x: pad.center.x, y: pad.center.y, z: 0.04, hx: extent, hy: extent, alpha: 0.42 });
    }
    this.heatDraws = draws;
  }

  /** One frame: compute particles, then draw. */
  frame(inputs: SceneInputs, dtMs: number, elapsed: number): RenderStats {
    if (!this.ready || !this.device || !this.ctx) return { fps: 0, particles: 0, gpuMs: 0 };
    const size = this.resize();
    const aspect = size.width / Math.max(1, size.height);
    const simTime = elapsed;
    const clampDt = Math.min(0.05, dtMs / 1000);
    this.writeParams(inputs, clampDt, elapsed, simTime);
    this.writeCamera(inputs.camera, aspect, 0.22 + 0.10 * inputs.camera.distance / 100);
    this.planHeat(inputs);

    const enc = this.device.createCommandEncoder();
    const n = Math.min(inputs.particleCount, MAX_PARTICLES);
    if (inputs.playing && n > 0) {
      const cp = enc.beginComputePass();
      cp.setPipeline(this.computePipeline!);
      cp.setBindGroup(0, this.computeBG!);
      cp.dispatchWorkgroups(Math.ceil(n / 64));
      cp.end();
    }

    const pass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: this.ctx.getCurrentTexture().createView(),
          clearValue: { r: 0.055, g: 0.063, b: 0.079, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: this.depthTex!.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });

    if (this.heatDraws.length) {
      pass.setPipeline(this.heatPipeline!);
      pass.setBindGroup(0, this.heatBG!);
      for (const d of this.heatDraws) {
        this.writeHeat(inputs.camera, aspect, gustFactor(inputs.env.turbulence), inputs.env.ambientSpeed, d);
        pass.draw(this.heatN * this.heatN * 6);
      }
    }

    if (this.counts.mesh > 0) {
      pass.setPipeline(this.meshPipeline!);
      pass.setBindGroup(0, this.meshBG!);
      pass.setVertexBuffer(0, this.meshBuf!);
      pass.setIndexBuffer(this.meshIdx!, 'uint32');
      pass.drawIndexed(this.counts.indices);
    }
    if (this.counts.debris > 0) {
      pass.setPipeline(this.linePipeline!);
      pass.setBindGroup(0, this.lineBG!);
      pass.setVertexBuffer(0, this.debBuf!);
      pass.draw(this.counts.debris);
    }
    if (this.counts.approach > 0) {
      pass.setPipeline(this.linePipeline!);
      pass.setBindGroup(0, this.lineBG!);
      pass.setVertexBuffer(0, this.appBuf!);
      pass.draw(this.counts.approach);
    }
    if (n > 0) {
      pass.setPipeline(this.particlePipeline!);
      pass.setBindGroup(0, this.particleBG!);
      pass.draw(6, n);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return { fps: 0, particles: n, gpuMs: 0 };
  }

  destroy() {
    this.depthTex?.destroy();
    for (const b of [this.particleBuf, this.paramsBuf, this.sourceBuf, this.camBuf, this.heatBuf, this.meshBuf, this.meshIdx, this.lineBuf, this.debBuf, this.appBuf]) b?.destroy();
    this.device?.destroy();
    this.ready = false;
  }
}

function vertexLayouts(): GPUVertexBufferLayout[] {
  return [
    {
      arrayStride: FLOATS_PER_VERTEX * 4,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x3' },
        { shaderLocation: 3, offset: 36, format: 'float32' },
      ],
    },
  ];
}
