// 仿真页控制器:GPU 粒子 + 场景渲染 + 实时地面风速
import type { Helipad, HelicopterType, SimulationConfig, WindThresholds } from '../types';
import { OrbitCamera, mat4RotY, mat4RotZ, mat4Translate, compose, deg } from './math';
import { ParticleSystem, type GpuBox } from './particleSystem';
import { SceneRenderer } from './sceneRenderer';
import {
  buildHelicopterMeshes,
  buildPadScene,
  buildRotorBlades,
  approachPathPoints,
} from './scene';
import { circleLine, gridLines, polyline, rectLine } from './geometry';
import {
  buildWindGrid,
  diskInducedVelocity,
  makeFieldInput,
  sampleGrid,
  type WindGrid,
} from '../physics/downwash';

export interface SimHandles {
  onStats?: (s: SimStats) => void;
}

export interface SimStats {
  fps: number;
  particleCount: number;
  maxGroundWind: number;
  probeWind: number;
  vi: number;
}

export class SimulationView {
  private renderer: SceneRenderer;
  private particles: ParticleSystem;
  private camera = new OrbitCamera();
  private detachCamera: () => void;
  private raf = 0;
  private last = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private fps = 0;
  private rotorAngle = 0;
  private grid: WindGrid | null = null;
  private gridTimer = 0;
  private cfg: SimulationConfig;
  private heli: HelicopterType;
  private pad: Helipad;
  private thresholds: WindThresholds;
  private padTop = 0;
  private showHeatmap = true;
  private showDebris = true;
  private debrisLines: Float32Array[] = [];
  private handles: SimHandles;
  private running = true;
  private lineSets: { pts: Float32Array; color: [number, number, number, number] }[] = [];
  private zoneLines: Float32Array[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    device: GPUDevice,
    cfg: SimulationConfig,
    heli: HelicopterType,
    pad: Helipad,
    thresholds: WindThresholds,
    handles: SimHandles = {},
  ) {
    this.cfg = cfg;
    this.heli = heli;
    this.pad = pad;
    this.thresholds = thresholds;
    this.handles = handles;

    this.renderer = new SceneRenderer(device, canvas);
    this.particles = new ParticleSystem(device, cfg.particleCount);
    this.detachCamera = this.camera.attach(canvas);
    this.rebuildScene();
    this.recomputeGrid();

    this.last = performance.now();
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.frame(t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private rebuildScene() {
    const built = buildPadScene(this.pad);
    this.padTop = built.padTop;
    for (const s of built.solids) this.renderer.uploadMesh(s.name, s.geo);
    this.solids = built.solids;

    // 直升机
    const heliSolids = buildHelicopterMeshes(this.heli);
    for (const s of heliSolids) this.renderer.uploadMesh(s.name, s.geo);
    this.heliSolids = heliSolids;
    this.renderer.uploadMesh('rotorBlades', buildRotorBlades(this.heli));

    // 静态线集
    const half = Math.max(this.heli.rotorDiameter * 2.2, this.pad.radius * 2.4);
    this.lineSets = [
      { pts: gridLines(half, 5, this.padTop + 0.06), color: [0.35, 0.42, 0.5, 0.55] },
    ];
    this.zoneLines = this.pad.pedestrianZones.map((z) =>
      rectLine(z.x, z.y, z.halfX, z.halfY, this.padTop + 0.12),
    );

    // 建筑碰撞盒(送入粒子系统)
    const boxes: GpuBox[] = this.pad.buildings.map((b) => {
      const base = this.pad.surface === 'rooftop' ? this.padTop : 0;
      const h = Math.abs(b.height);
      const cz = b.height < 0 ? base + b.height + h / 2 : base + h / 2;
      return {
        minX: b.x - b.halfX, maxX: b.x + b.halfX,
        minY: b.y - b.halfY, maxY: b.y + b.halfY,
        minZ: cz - h / 2, maxZ: cz + h / 2,
      };
    });
    this.particles.updateBoxes(boxes);

    this.camera.target = [0, 0, this.padTop + this.cfg.hoverHeight * 0.4];
    this.camera.distance = Math.max(70, this.heli.rotorDiameter * 6);
  }

  private solids: { name: string; color: [number, number, number, number] }[] = [];
  private heliSolids: { name: string; color: [number, number, number, number] }[] = [];

  /** 物理风速网格(每秒重算 2 次,避免每帧 CPU 开销) */
  private recomputeGrid() {
    const input = makeFieldInput(this.cfg, this.heli);
    const half = Math.max(input.R * 4, this.pad.radius * 2.2);
    this.grid = buildWindGrid(input, half, 56, this.thresholds.headHeight, this.cfg.gustFactor);
  }

  updateConfig(cfg: SimulationConfig, heli: HelicopterType, pad: Helipad) {
    const countChanged = cfg.particleCount !== this.cfg.particleCount;
    const padChanged = pad.id !== this.pad.id;
    this.cfg = cfg;
    this.heli = heli;
    this.pad = pad;
    this.rebuildScene();
    if (countChanged) {
      // 粒子数量变化需要重建系统
      this.particles.destroy();
      this.particles = new ParticleSystem(this.renderer.device, cfg.particleCount);
      this.rebuildScene();
    }
    if (padChanged) this.recomputeGrid();
    this.recomputeGrid();
  }

  setHeatmapVisible(v: boolean) {
    this.showHeatmap = v;
  }

  setDebrisVisible(v: boolean) {
    this.showDebris = v;
  }

  setDebrisTraces(lines: Float32Array[]) {
    this.debrisLines = lines;
  }

  setRunning(v: boolean) {
    this.running = v;
  }

  private frame(t: number) {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    this.renderer.resize();

    // FPS
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAcc);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }

    const input = makeFieldInput(this.cfg, this.heli);
    const vi = diskInducedVelocity(input);

    // 周期性重算网格
    this.gridTimer += dt;
    if (this.gridTimer > 0.5) {
      this.gridTimer = 0;
      this.recomputeGrid();
    }

    const simDt = this.running ? dt : 0;
    this.particles.writeParams(input, vi, this.padTop, simDt, this.cfg.timeScale);
    this.rotorAngle += this.running ? dt * (this.heli.rotorRpm * (Math.PI * 2) / 60) * 0.15 : 0;

    this.renderer.writeCamera(this.camera);
    this.renderer.beginFrame([0.07, 0.09, 0.13, 1], (enc) => {
      const cp = enc.beginComputePass();
      if (this.running) this.particles.record(cp);
      cp.end();
    });

    // 静态实体
    for (const s of this.solids) this.renderer.drawMesh(s.name, s.color);

    // 热力图
    if (this.showHeatmap && this.grid) {
      this.renderer.drawHeatmap(
        this.grid.values, this.grid.n, this.grid.half, this.grid.cell,
        this.padTop, this.thresholds.safe, this.thresholds.caution, 0.55,
      );
    }

    // 网格线与行人区
    for (const l of this.lineSets) this.renderer.drawLines(l.pts, l.color);
    for (const z of this.zoneLines) this.renderer.drawLines(z, [1, 0.85, 0.3, 0.9]);

    // 危险/安全等值圈
    if (this.grid) {
      const safeR = this.radiusFor(this.thresholds.safe);
      const cautionR = this.radiusFor(this.thresholds.caution);
      if (safeR > 0) this.renderer.drawLines(circleLine(safeR, this.padTop + 0.15), [0.95, 0.85, 0.25, 1]);
      if (cautionR > 0) this.renderer.drawLines(circleLine(cautionR, this.padTop + 0.16), [1, 0.25, 0.2, 1]);
    }

    // 进近路径
    const pathPts = approachPathPoints(this.cfg, this.padTop);
    this.renderer.drawLines(polyline(pathPts), [0.3, 0.9, 0.5, 0.95]);

    // 松散物轨迹
    if (this.showDebris) {
      for (const d of this.debrisLines) this.renderer.drawLines(d, [1, 0.55, 0.2, 0.9]);
    }

    // 直升机(悬停点上方,机头朝进近方位)
    const hoverZ = this.padTop + this.cfg.hoverHeight;
    const heading = deg(this.cfg.approach.azimuthDeg);
    const heliModel = compose(mat4Translate(0, 0, hoverZ), mat4RotY(heading));
    for (const s of this.heliSolids) this.renderer.drawMesh(s.name, s.color, heliModel);
    // 旋翼
    const rotorModel = compose(mat4Translate(0, 0, hoverZ + this.heli.fuselageHeight * 0.52), mat4RotZ(this.rotorAngle));
    this.renderer.drawMesh('rotorBlades', [0.15, 0.15, 0.18, 0.85], rotorModel);

    // 粒子最后画(半透明)
    this.renderer.drawParticles(this.particles.currentBuffer(), this.particles.particleCount);

    this.renderer.endFrame();

    // 统计
    const probe = this.grid ? sampleGrid(this.grid, 0, 0) : 0;
    this.handles.onStats?.({
      fps: this.fps,
      particleCount: this.cfg.particleCount,
      maxGroundWind: this.grid?.max ?? 0,
      probeWind: probe,
      vi,
    });
  }

  private radiusFor(threshold: number): number {
    if (!this.grid) return 0;
    // 简化:8 射线均值
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      let r = 0;
      for (let d = this.grid.cell; d <= this.grid.half; d += this.grid.cell) {
        if (sampleGrid(this.grid, Math.cos(a) * d, Math.sin(a) * d) < threshold) {
          r = d;
          break;
        }
        r = d;
      }
      sum += r;
    }
    return sum / 8;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.detachCamera();
    this.particles.destroy();
    this.renderer.destroy();
  }
}
