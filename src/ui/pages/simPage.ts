// 下洗仿真页：WebGPU 粒子实时流场 + 悬停高度/环境风/粒子数控制 + 高度敏感性曲线

import { h, clear, labeledField, numInput, selectInput, toast } from '../dom';
import { store } from '../../core/store';
import { SimViewController } from '../SimViewController';
import { buildFlowParams, heightSensitivityCurve, inducedVelocityOGE, groundEffectFactor } from '../../physics/downwash';
import { PEDESTRIAN_HEIGHT } from '../../physics/constants';
import { scanGroundMaxWind } from '../../physics/downwash';
import type { GpuStats } from '../../gpu/GpuSimulation';

const PARTICLE_OPTIONS = [50000, 100000, 150000, 200000, 250000];

export function renderSimPage(root: HTMLElement, controller: SimViewController | null): SimViewController | null {
  clear(root);
  const s = store.state;
  const acMaybe = s.currentAircraft;
  const padMaybe = s.currentHelipad;
  if (!acMaybe || !padMaybe) {
    root.append(h('div', { class: 'empty-hint' }, '请先在机型/停机坪页完成选用'));
    return controller;
  }
  const ac = acMaybe;
  const pad = padMaybe;

  const viewport = h('div', { class: 'viewport' });
  const canvas = h('canvas', { class: 'gpu-canvas' }) as HTMLCanvasElement;
  const overlay = h('canvas', { class: 'overlay' }) as HTMLCanvasElement;
  viewport.append(canvas, overlay);

  const hud = h('div', { class: 'hud' },
    h('div', { class: 'chip' }, '粒子 ', h('b', { id: 'hud-particles' }, String(s.config.particleCount))),
    h('div', { class: 'chip' }, 'GPU最大风速 ', h('b', { id: 'hud-maxwind' }, '—')),
    h('div', { class: 'chip' }, '平均 ', h('b', { id: 'hud-meanwind' }, '—')),
    h('div', { class: 'chip' }, 'FPS ', h('b', { id: 'hud-fps' }, '—')),
    h('div', { class: 'chip' }, '帧耗时 ', h('b', { id: 'hud-ms' }, '—')),
  );
  const viewCtrls = h('div', { class: 'view-controls' },
    h('button', { class: 'active', 'data-cam': 'plan', onClick: () => switchCam('plan') }, '俯视'),
    h('button', { 'data-cam': 'orbit', onClick: () => switchCam('orbit') }, '3D 斜视'),
    h('button', { id: 'btn-heat', class: 'active', onClick: () => toggleHeat() }, '热力图'),
  );
  const legend = h('div', { class: 'legend' },
    h('div', {}, '粒子/风场速度 m/s'),
    h('div', { class: 'bar' }),
    h('div', { class: 'scale-labels' }, h('span', {}, '0'), h('span', {}, '22+')),
  );
  viewport.append(hud, viewCtrls, legend);

  // ===== 侧边控制栏 =====
  const side = h('div', { class: 'sidebar scroll-y' });
  const R = ac.rotorDiameter / 2;

  const flowBox = h('div', { class: 'stat-grid' });
  const curveBox = h('div', { class: 'chart-wrap' });

  function refreshFlowStats(): void {
    const cfg = store.state.config;
    const fp = buildFlowParams(ac, pad, cfg.hoverHeight, cfg.ambientWindSpeed, cfg.ambientWindBearing, cfg.turbulence);
    const scan = scanGroundMaxWind(fp, PEDESTRIAN_HEIGHT);
    clear(flowBox);
    flowBox.append(
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'OGE 诱导速度 vi'),
        h('div', { class: 'v' }, `${fp.viOge.toFixed(2)} `, h('span', { class: 'unit' }, 'm/s'))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'GE 修正后 vi(h)'),
        h('div', { class: 'v ok' }, `${fp.viH.toFixed(2)} `, h('span', { class: 'unit' }, 'm/s'))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, '地面最大风速'),
        h('div', { class: 'v ' + (scan.maxSpeed > store.state.pedestrianLimit ? 'danger' : 'warn') },
          `${scan.maxSpeed.toFixed(1)} `, h('span', { class: 'unit' }, 'm/s'))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, '峰值半径'),
        h('div', { class: 'v' }, `${scan.radius.toFixed(1)} `, h('span', { class: 'unit' }, 'm'))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, '悬停高度 h/R'),
        h('div', { class: 'v' }, `${(cfg.hoverHeight / R).toFixed(2)}`)),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'GE 因子'),
        h('div', { class: 'v' }, groundEffectFactor(cfg.hoverHeight, R).toFixed(3))),
    );
    drawCurve();
  }

  function drawCurve(): void {
    clear(curveBox);
    const heights = [0.15, 0.25, 0.4, 0.6, 0.8, 1, 1.25, 1.5, 2, 2.5, 3].map((x) => x * R);
    const curve = heightSensitivityCurve(ac, pad, heights, PEDESTRIAN_HEIGHT);
    const cv = h('canvas', {}) as HTMLCanvasElement;
    curveBox.append(h('div', { style: 'font-size:12px;color:var(--muted);margin-bottom:4px' },
      '地面最大风速随悬停高度变化（核心标定曲线）'), cv);
    requestAnimationFrame(() => {
      const dpr = devicePixelRatio;
      cv.width = cv.clientWidth * dpr;
      cv.height = 220 * dpr;
      const ctx = cv.getContext('2d')!;
      ctx.scale(dpr, dpr);
      const w = cv.clientWidth, hgt = 220, padL = 42, padB = 28, padT = 12, padR = 10;
      const pw = w - padL - padR, ph = hgt - padT - padB;
      const maxW = Math.max(...curve.map((c) => c.maxWind)) * 1.1;
      ctx.strokeStyle = '#2a3658'; ctx.lineWidth = 1;
      ctx.fillStyle = '#8fa0c8'; ctx.font = '10px system-ui';
      for (let k = 0; k <= 4; k++) {
        const y = padT + (ph * k) / 4;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.fillText((maxW * (1 - k / 4)).toFixed(0), 6, y + 3);
      }
      // 阈值线
      const ty = padT + ph * (1 - store.state.pedestrianLimit / maxW);
      ctx.strokeStyle = '#f2382e'; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(padL, ty); ctx.lineTo(w - padR, ty); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff7b73';
      ctx.fillText(`行人阈值 ${store.state.pedestrianLimit}`, w - padR - 90, ty - 4);
      // 曲线
      ctx.strokeStyle = '#36d6c3'; ctx.lineWidth = 2;
      ctx.beginPath();
      curve.forEach((c, i) => {
        const x = padL + (pw * i) / (curve.length - 1);
        const y = padT + ph * (1 - c.maxWind / maxW);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      // 当前悬停高度标记
      const cur = store.state.config.hoverHeight / R;
      const idx = curve.findIndex((c) => c.h / R >= cur);
      if (idx > 0) {
        const x = padL + (pw * idx) / (curve.length - 1);
        ctx.fillStyle = '#facc33';
        ctx.beginPath(); ctx.arc(x, padT + ph * (1 - curve[idx].maxWind / maxW), 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#8fa0c8';
      ctx.fillText('0.15R', padL, hgt - 8);
      ctx.fillText('悬停高度 (倍旋翼半径 R) →', padL + pw / 2 - 50, hgt - 8);
      ctx.fillText('3R', w - padR - 16, hgt - 8);
    });
  }

  side.append(
    h('div', { class: 'section-title' }, `机型：${ac.name}`),
    h('div', { class: 'muted', style: 'font-size:12px;margin-bottom:10px' },
      `D=${ac.rotorDiameter}m · R=${R}m · MTOW=${ac.mtow}kg · vi(OGE)=${inducedVelocityOGE(ac.mtow, ac.rotorDiameter).toFixed(2)}m/s`),

    h('div', { class: 'section-title' }, '悬停与进近'),
    sliderField('悬停高度 h (m)', s.config.hoverHeight, 0.5, 1.5 * R, 0.1, (v) => {
      store.updateConfig({ hoverHeight: v });
      controller?.applyConfig(false);
      controller?.invalidateGrid();
      refreshFlowStats();
    }),
    labeledField('进近路线（路线评估见危险区页）', selectInput(
      [{ value: '', label: '定点悬停（无路线）' },
      ...s.routes.map((r) => ({ value: r.id, label: r.name }))],
      s.config.routeId,
      (v) => store.updateConfig({ routeId: v }),
    )),

    h('div', { class: 'section-title' }, '环境风与湍流'),
    sliderField('环境风速 (m/s)', s.config.ambientWindSpeed, 0, 15, 0.5, (v) => {
      store.updateConfig({ ambientWindSpeed: v }); controller?.applyConfig(false); controller?.invalidateGrid();
    }),
    labeledField('风向 (°，来流方位)', numInput(s.config.ambientWindBearing, 5, 0, 355, (v) => {
      store.updateConfig({ ambientWindBearing: v }); controller?.applyConfig(false); controller?.invalidateGrid();
    })),
    sliderField('湍流强度', s.config.turbulence, 0, 1, 0.05, (v) => {
      store.updateConfig({ turbulence: v }); controller?.applyConfig(false);
    }),

    h('div', { class: 'section-title' }, '粒子规模（WebGPU 计算）'),
    labeledField('粒子数量', selectInput(
      PARTICLE_OPTIONS.map((n) => ({ value: String(n), label: `${(n / 10000).toFixed(0)} 万粒子` })),
      String(s.config.particleCount),
      (v) => {
        store.updateConfig({ particleCount: Number(v) });
        controller?.applyConfig(true);
        toast(`已切换至 ${v} 粒子`, 'ok');
      },
    )),
    h('div', { class: 'btn-row' },
      h('button', {
        class: 'btn small secondary',
        onClick: () => { controller?.applyConfig(true); toast('粒子已重新播种', 'ok'); },
      }, '重新播种'),
      h('button', {
        class: 'btn small ' + (s.config.looseObjectsEnabled ? 'ok' : ''),
        onClick: () => {
          store.updateConfig({ looseObjectsEnabled: !s.config.looseObjectsEnabled });
          controller?.applyConfig(true);
        },
      }, s.config.looseObjectsEnabled ? '松散物：开' : '松散物：关'),
    ),

    h('div', { class: 'section-title' }, '实时流场指标'),
    flowBox,
    curveBox,
  );

  function switchCam(mode: 'plan' | 'orbit'): void {
    controller?.setCamera({ mode });
    viewCtrls.querySelectorAll('button[data-cam]').forEach((b) =>
      b.classList.toggle('active', (b as HTMLElement).dataset.cam === mode));
  }
  function toggleHeat(): void {
    if (!controller) return;
    controller.showHeatmap = !controller.showHeatmap;
    viewCtrls.querySelector('#btn-heat')?.classList.toggle('active', controller.showHeatmap);
  }

  root.append(side, viewport);

  // ===== 控制器生命周期 =====
  let ctl = controller;
  if (!ctl) {
    ctl = new SimViewController(canvas, overlay);
  } else {
    // 复用旧控制器时替换画布引用（其 GPU canvas 不可换，需重建）
    ctl.destroy();
    ctl = new SimViewController(canvas, overlay);
  }
  ctl.showHeatmap = true;
  ctl.init().then(() => {
    ctl!.applyConfig(true);
    ctl!.onStats = (stats: GpuStats) => {
      const el = (id: string) => viewport.querySelector(`#${id}`) as HTMLElement | null;
      el('hud-particles')!.textContent = String(store.state.config.particleCount);
      el('hud-maxwind')!.textContent = `${stats.maxSpeed.toFixed(1)} m/s`;
      el('hud-meanwind')!.textContent = `${stats.meanSpeed.toFixed(1)} m/s`;
      el('hud-fps')!.textContent = stats.fps.toFixed(0);
      el('hud-ms')!.textContent = `${stats.frameMs.toFixed(1)} ms`;
    };
    ctl!.start();
    refreshFlowStats();
  }).catch((err) => {
    viewport.append(h('div', {
      style: 'position:absolute;inset:0;display:grid;place-items:center;color:#ff7b73;padding:40px;text-align:center',
    }, `WebGPU 初始化失败：${err.message}。请使用 Chrome/Edge 113+ 并启用硬件加速。`));
  });

  return ctl;
}

function sliderField(label: string, value: number, min: number, max: number, step: number, fn: (v: number) => void): HTMLDivElement {
  const val = h('b', { class: 'mono' }, value.toFixed(step < 1 ? 2 : 0));
  const input = h('input', { type: 'range', min, max, step, value }) as HTMLInputElement;
  input.addEventListener('input', () => {
    const v = Number(input.value);
    val.textContent = v.toFixed(step < 1 ? 2 : 0);
    fn(v);
  });
  return h('div', { class: 'field' },
    h('label', {}, label, ' ', val),
    input,
  );
}
