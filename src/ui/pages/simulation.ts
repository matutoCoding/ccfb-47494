// 页面 4:下洗仿真(WebGPU 粒子 + 实时地面风速 + 松散物轨迹)
import type { SimulationConfig } from '../../types';
import { store } from '../../state/store';
import { badge, btn, clear, field, h, select, slider, toast } from '../dom';
import { SimulationView } from '../../webgpu/simulationView';
import { makeFieldInput, simulateDebris } from '../../physics/downwash';
import { polyline } from '../../webgpu/geometry';

export function renderSimulation(root: HTMLElement, gpuDevice: GPUDevice | null) {
  clear(root);
  let sim: SimulationView | null = null;
  let debrisTimer = 0;
  let running = true;
  let heatOn = true;
  let debrisOn = true;

  root.append(h('div', { class: 'page-head' },
    h('h2', {}, '旋翼下洗实时仿真'),
    h('p', {}, 'GPU 计算着色器驱动粒子流场,地面壁面射流与下洗柱流均在 WGSL 中求解;鼠标拖拽旋转、滚轮缩放'),
  ));

  if (!gpuDevice) {
    root.append(h('div', { class: 'card error-card' },
      h('h3', {}, '当前浏览器不支持 WebGPU'),
      h('p', {}, '请使用 Chrome/Edge 113+ 或其他支持 WebGPU 的浏览器,并确认硬件加速已开启。其他页面仍可正常使用。'),
    ));
    return;
  }

  const canvas = h('canvas', { class: 'sim-canvas' }) as HTMLCanvasElement;
  const statsBar = h('div', { class: 'stats-bar' });
  const controls = h('div', { class: 'card sim-controls' });

  function refreshStats(stats: { fps: number; particleCount: number; maxGroundWind: number; probeWind: number; vi: number }) {
    const t = store.state.thresholds;
    const level = stats.maxGroundWind >= t.caution ? 'danger' : stats.maxGroundWind >= t.safe ? 'caution' : 'safe';
    statsBar.replaceChildren(
      h('div', { class: 'stat' }, h('label', {}, '帧率'), h('strong', {}, `${stats.fps} fps`)),
      h('div', { class: 'stat' }, h('label', {}, '粒子数'), h('strong', {}, stats.particleCount.toLocaleString())),
      h('div', { class: 'stat' }, h('label', {}, '桨盘诱导 vi'), h('strong', {}, `${stats.vi.toFixed(2)} m/s`)),
      h('div', { class: 'stat' }, h('label', {}, '坪心人体高度风速'), h('strong', {}, `${stats.probeWind.toFixed(2)} m/s`)),
      h('div', { class: 'stat' }, h('label', {}, '地面最大风速'), h('strong', { class: `wind-${level}` }, `${stats.maxGroundWind.toFixed(2)} m/s`),
        badge(level === 'danger' ? '危险' : level === 'caution' ? '警告' : '安全', level)),
    );
  }

  function rebuild() {
    sim?.destroy();
    const cfg = structuredClone(store.state.config) as SimulationConfig;
    sim = new SimulationView(
      canvas, gpuDevice!, cfg, store.selectedHeli(), store.selectedPad(), store.state.thresholds,
      { onStats: refreshStats },
    );
    scheduleDebris();
  }

  function scheduleDebris() {
    clearTimeout(debrisTimer);
    debrisTimer = window.setTimeout(() => {
      const pad = store.selectedPad();
      const input = makeFieldInput(store.state.config, store.selectedHeli());
      const lines = pad.looseObjects.map((o) => {
        const trace = simulateDebris(o, input, { gust: store.state.config.gustFactor });
        return polyline(trace.points.map((p) => ({ x: p.x, y: p.y, z: p.z + (pad.surface === 'rooftop' ? pad.buildingHeight : 0) })));
      });
      sim?.setDebrisTraces(lines);
    }, 250);
  }

  // ---- 控制面板 ----
  function renderControls() {
    const cfg = store.state.config;
    const heli = store.selectedHeli();
    const pad = store.selectedPad();
    clear(controls);

    controls.append(
      h('h3', {}, '仿真参数'),
      field('机型', select(store.state.helicopters.map((x) => ({ value: x.id, label: x.name })),
        heli.id, (id) => { store.update({ selectedHeliId: id }); store.updateConfig({ helicopterId: id }); rebuild(); })),
      field('停机坪', select(store.state.helipads.map((x) => ({ value: x.id, label: x.name })),
        pad.id, (id) => { store.update({ selectedPadId: id }); store.updateConfig({ helipadId: id }); rebuild(); })),
      h('div', { class: 'ctrl-group' },
        h('label', { class: 'field-label' }, `悬停高度(桨毂-坪面):${cfg.hoverHeight} m`),
        slider(cfg.hoverHeight, 2, Math.max(30, heli.rotorDiameter * 3), 0.5, (v) => {
          store.updateConfig({ hoverHeight: v });
          sim?.updateConfig(store.state.config, store.selectedHeli(), store.selectedPad());
          renderControls();
        }),
        h('small', { class: 'field-hint' }, `旋翼半径 R=${(heli.rotorDiameter / 2).toFixed(1)}m,当前 h/R=${(cfg.hoverHeight / (heli.rotorDiameter / 2)).toFixed(2)}`),
      ),
      h('div', { class: 'ctrl-group' },
        h('label', { class: 'field-label' }, `粒子数量:${cfg.particleCount.toLocaleString()}`),
        slider(cfg.particleCount, 20_000, 200_000, 20_000, (v) => {
          store.updateConfig({ particleCount: v });
          sim?.updateConfig(store.state.config, store.selectedHeli(), store.selectedPad());
          renderControls();
        }),
      ),
      h('div', { class: 'form-grid' },
        field('环境风速 m/s', slider(cfg.ambientWind, 0, 15, 0.5, (v) => {
          store.updateConfig({ ambientWind: v });
          sim?.updateConfig(store.state.config, store.selectedHeli(), store.selectedPad());
        })),
        field('环境风向 °', slider(cfg.ambientWindDirDeg, 0, 359, 5, (v) => {
          store.updateConfig({ ambientWindDirDeg: v });
          sim?.updateConfig(store.state.config, store.selectedHeli(), store.selectedPad());
        })),
        field('阵风系数', slider(cfg.gustFactor, 1, 1.8, 0.05, (v) => {
          store.updateConfig({ gustFactor: v });
          sim?.updateConfig(store.state.config, store.selectedHeli(), store.selectedPad());
          scheduleDebris();
        })),
        field('时间倍率', slider(cfg.timeScale, 0.25, 2, 0.25, (v) => store.updateConfig({ timeScale: v }))),
      ),
      h('div', { class: 'ctrl-group' },
        h('label', { class: 'field-label' }, `进近方位角:${cfg.approach.azimuthDeg}°`),
        slider(cfg.approach.azimuthDeg, 0, 355, 5, (v) => {
          store.updateApproach({ azimuthDeg: v });
          sim?.updateConfig(store.state.config, store.selectedHeli(), store.selectedPad());
          renderControls();
        }),
        h('div', { class: 'form-grid' },
          field('下滑角 °', slider(cfg.approach.glideSlopeDeg, 3, 15, 0.5, (v) => store.updateApproach({ glideSlopeDeg: v }))),
          field('起始距离 m', slider(cfg.approach.startDistance, 60, 250, 10, (v) => store.updateApproach({ startDistance: v }))),
          field('起始高度 m', slider(cfg.approach.startHeight, 15, 80, 1, (v) => store.updateApproach({ startHeight: v }))),
        ),
      ),
      h('div', { class: 'btn-row' },
        btn(running ? '暂停仿真' : '继续仿真', () => {
          toggleRunning();
          renderControls();
        }),
        btn('热力图开关', () => {
          const v = !heatOn;
          heatOn = v;
          sim?.setHeatmapVisible(v);
        }),
        btn('松散物轨迹', () => {
          debrisOn = !debrisOn;
          sim?.setDebrisVisible(debrisOn);
          toast(debrisOn ? '显示吹起轨迹' : '隐藏轨迹');
        }),
        btn('重新计算松散物', () => scheduleDebris(), 'primary'),
      ),
    );
  }

  function toggleRunning() {
    running = !running;
    sim?.setRunning(running);
  }

  const layout = h('div', { class: 'sim-layout' },
    h('div', { class: 'sim-view' }, statsBar, canvas),
    controls,
  );
  root.append(layout);
  renderControls();
  rebuild();
}
