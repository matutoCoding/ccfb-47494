// 仿真视图控制器：WebGPU 粒子 + 2D 叠加（热力图/行人区/松散物轨迹）
// 仿真页与危险区页共用

import { GpuSimulation, type CameraState, type GpuStats } from '../gpu/GpuSimulation';
import { buildSceneLines } from '../gpu/sceneGeometry';
import { buildFlowParams } from '../physics/downwash';
import { sampleWindGrid, assessPedestrianZone } from '../physics/windGrid';
import type { WindGrid } from '../core/types';
import { createLooseRuntime, stepLooseObject, LOOSE_OBJECT_CATALOG } from '../physics/looseObject';
import type { LooseObjectRuntime } from '../core/types';
import { PEDESTRIAN_HEIGHT } from '../physics/constants';
import { store } from '../core/store';

export class SimViewController {
  gpu: GpuSimulation;
  private overlay: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private running = false;
  camera: CameraState;
  private heatmap: WindGrid | null = null;
  private heatmapTimer = 0;
  private looseRuntimes: LooseObjectRuntime[] = [];
  private looseTimer = 0;
  onStats: ((s: GpuStats, extra: { heat: WindGrid | null; loose: LooseObjectRuntime[] }) => void) | null = null;
  showHeatmap = true;
  showZones = true;
  showObjects = true;
  private gridDirty = true;

  constructor(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement) {
    this.gpu = new GpuSimulation(canvas);
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d')!;
    this.camera = {
      mode: 'plan',
      center: [0, 0, 0],
      extent: 50,
      azimuthDeg: 45,
      elevationDeg: 35,
    };
  }

  async init(): Promise<void> {
    await this.gpu.init();
  }

  /** 应用当前 store 配置（参数/对象变化时调用）；reseed 强制重建粒子 */
  applyConfig(reseed = false): void {
    const s = store.state;
    const ac = s.currentAircraft!;
    const pad = s.currentHelipad!;
    const cfg = s.config;
    if (reseed) this.gpu.forceReseed(cfg.particleCount);
    else this.gpu.setParticleCount(cfg.particleCount);
    const fp = buildFlowParams(
      ac, pad, cfg.hoverHeight,
      cfg.ambientWindSpeed, cfg.ambientWindBearing, cfg.turbulence,
    );
    const extent = Math.max(4 * ac.rotorDiameter, 60);
    this.camera.extent = extent;
    this.camera.center = [pad.x, pad.y, pad.z];
    this.gpu.updateUniforms(fp, s.buildings.slice(0, 12), extent);

    const lines = buildSceneLines(
      pad, s.buildings, s.pedestrianZones, s.looseObjects,
      {
        showRotor: true, showPad: true, showBuildings: true,
        showZones: true, showObjects: true,
        rotorZ: pad.z + cfg.hoverHeight, rotorR: ac.rotorDiameter / 2,
      },
    );
    this.gpu.updateLines(lines);

    // 松散物运行时（按 id 对齐，保留已有运动状态）
    if (cfg.looseObjectsEnabled) {
      const catalogMap = new Map(LOOSE_OBJECT_CATALOG.map((c) => [c.type, c]));
      const kept = new Map(this.looseRuntimes.map((rt) => [rt.obj.id, rt]));
      this.looseRuntimes = s.looseObjects
        .filter((o) => catalogMap.has(o.catalogType))
        .map((o) => kept.get(o.id) ?? createLooseRuntime(o, catalogMap.get(o.catalogType)!));
    } else {
      this.looseRuntimes = [];
    }
    this.gridDirty = true;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const loop = (): void => {
      if (!this.running) return;
      const stats = this.gpu.frame(this.camera, 1);
      this.stepLoose();
      this.updateHeatmap();
      this.drawOverlay();
      this.onStats?.(stats, { heat: this.heatmap, loose: this.looseRuntimes });
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  setCamera(patch: Partial<CameraState>): void {
    Object.assign(this.camera, patch);
  }

  private currentFlow() {
    const s = store.state;
    return buildFlowParams(
      s.currentAircraft!, s.currentHelipad!, s.config.hoverHeight,
      s.config.ambientWindSpeed, s.config.ambientWindBearing, s.config.turbulence,
    );
  }

  private stepLoose(): void {
    if (this.looseRuntimes.length === 0) return;
    this.looseTimer++;
    if (this.looseTimer % 2 !== 0) return; // 30Hz 物理步进足够
    const fp = this.currentFlow();
    const t = this.looseTimer / 30;
    for (const rt of this.looseRuntimes) stepLooseObject(rt, fp, t);
  }

  /** 风网格 0.5Hz 重采样（CPU 解析模型，供热力图与行人区判定） */
  private updateHeatmap(): void {
    this.heatmapTimer++;
    if (!this.gridDirty && this.heatmapTimer % 30 !== 0) return;
    this.heatmapTimer = 0;
    this.gridDirty = false;
    const s = store.state;
    const fp = this.currentFlow();
    this.heatmap = sampleWindGrid(
      fp,
      { extentR: 4, cell: Math.max(1.5, fp.R * 0.25), probeHeight: PEDESTRIAN_HEIGHT },
      s.buildings,
    );
  }

  /** 立即重算（悬停高度等参数变化时） */
  invalidateGrid(): void {
    this.gridDirty = true;
  }

  /** 世界坐标（米）→ 叠加画布像素（与 GPU 俯视正射相机同参数） */
  private worldToScreen(x: number, y: number): [number, number] {
    const w = this.overlay.clientWidth;
    const h = this.overlay.clientHeight;
    const aspect = w / h;
    const ex = this.camera.extent * Math.max(1, aspect);
    const ey = this.camera.extent;
    const px = ((x - this.camera.center[0] + ex) / (2 * ex)) * w;
    const py = (1 - (y - this.camera.center[1] + ey) / (2 * ey)) * h;
    return [px, py];
  }

  private heatColor(t: number): string {
    // 与 GPU 粒子色带一致：蓝→青→绿→黄→红
    const stops: Array<[number, [number, number, number]]> = [
      [0, [26, 89, 242]], [0.25, [26, 217, 230]], [0.5, [89, 217, 77]],
      [0.75, [250, 204, 51]], [1, [242, 56, 46]],
    ];
    const x = Math.min(1, Math.max(0, t));
    for (let i = 1; i < stops.length; i++) {
      if (x <= stops[i][0]) {
        const [t0, c0] = stops[i - 1];
        const [t1, c1] = stops[i];
        const k = (x - t0) / (t1 - t0);
        const c = c0.map((v, j) => Math.round(v + (c1[j] - v) * k));
        return `rgb(${c[0]},${c[1]},${c[2]})`;
      }
    }
    return 'rgb(242,56,46)';
  }

  private drawOverlay(): void {
    const ctx = this.ctx;
    const dpr = devicePixelRatio;
    const w = this.overlay.clientWidth;
    const h = this.overlay.clientHeight;
    if (this.overlay.width !== w * dpr || this.overlay.height !== h * dpr) {
      this.overlay.width = w * dpr;
      this.overlay.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    ctx.clearRect(0, 0, w, h);
    if (this.camera.mode !== 'plan') return; // 3D 模式下仅显示 GPU 内容

    const s = store.state;

    // 热力图
    if (this.showHeatmap && this.heatmap) {
      const g = this.heatmap;
      const cellPx = (g.cell / (2 * this.camera.extent * Math.max(1, w / h))) * w;
      for (let j = 0; j < g.ny; j++) {
        for (let i = 0; i < g.nx; i++) {
          const sp = g.speeds[j * g.nx + i];
          if (sp < 1) continue;
          const wx = g.originX + (i + 0.5) * g.cell;
          const wy = g.originY + (j + 0.5) * g.cell;
          const [px, py] = this.worldToScreen(wx, wy);
          ctx.fillStyle = this.heatColor(sp / 22);
          ctx.globalAlpha = 0.34;
          ctx.fillRect(px - cellPx / 2, py - cellPx / 2, cellPx + 0.6, cellPx + 0.6);
        }
      }
      ctx.globalAlpha = 1;
    }

    // 行人区（超限标红）
    if (this.showZones) {
      const fp = this.currentFlow();
      for (const zone of s.pedestrianZones) {
        const r = assessPedestrianZone(fp, zone, s.pedestrianLimit ?? 15, s.buildings);
        const [cx, cy] = this.worldToScreen(zone.x, zone.y);
        const radiusPx = (zone.radius / (2 * this.camera.extent)) * h;
        ctx.beginPath();
        ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
        ctx.fillStyle = r.exceeded ? 'rgba(242,56,46,0.28)' : 'rgba(250,204,51,0.16)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = r.exceeded ? '#f2382e' : '#facc33';
        ctx.stroke();
        ctx.fillStyle = r.exceeded ? '#ff6b62' : '#ffe08a';
        ctx.font = '11px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(`${zone.name} ${r.maxWind.toFixed(1)}m/s`, cx, cy - radiusPx - 4);
      }
    }

    // 松散物位置 + 轨迹
    if (this.showObjects) {
      for (const rt of this.looseRuntimes) {
        const traj = rt.trajectory;
        if (traj.length > 1) {
          ctx.beginPath();
          for (let k = 0; k < traj.length; k++) {
            const [px, py] = this.worldToScreen(traj[k].x, traj[k].y);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = rt.airborne ? 'rgba(255,120,90,0.85)' : 'rgba(255,170,120,0.45)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        const [px, py] = this.worldToScreen(rt.x, rt.y);
        ctx.beginPath();
        ctx.arc(px, py, rt.airborne ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = rt.airborne ? '#ff5a44' : '#ffb27a';
        ctx.fill();
      }
    }

    // 指北针与比例尺
    ctx.fillStyle = 'rgba(220,230,255,0.9)';
    ctx.font = '12px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('N', w - 22, 26);
    ctx.strokeStyle = 'rgba(220,230,255,0.8)';
    ctx.beginPath();
    ctx.moveTo(w - 22, 44);
    ctx.lineTo(w - 22, 30);
    ctx.moveTo(w - 26, 36);
    ctx.lineTo(w - 22, 30);
    ctx.lineTo(w - 18, 36);
    ctx.stroke();
    const scaleM = Math.round(this.camera.extent / 5 / 5) * 5 || 5;
    const scalePx = (scaleM / (2 * this.camera.extent)) * h;
    ctx.beginPath();
    ctx.moveTo(16, h - 18);
    ctx.lineTo(16 + scalePx, h - 18);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillText(`${scaleM} m`, 16, h - 24);
  }

  destroy(): void {
    this.stop();
    this.gpu.destroy();
  }
}
