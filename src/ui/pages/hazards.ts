// 页面 5:危险区评估(行人区标红 + 悬停高度曲线 + 进近方向对比)
import type { ApproachComparisonRow, HazardLevel } from '../../types';
import { store } from '../../state/store';
import { badge, btn, clear, field, h, slider, toast } from '../dom';
import { barChart, lineChart } from '../charts';
import {
  buildWindGrid,
  classifyHazard,
  defaultHoverHeights,
  hoverHeightCurve,
  makeFieldInput,
  sampleApproach,
  thresholdRadius,
} from '../../physics/downwash';
import { runAssessment } from '../../physics/assessment';

const LEVEL_TEXT: Record<HazardLevel, string> = { safe: '安全', caution: '警告', danger: '危险' };
const LEVEL_COLOR: Record<HazardLevel, string> = { safe: '#46c46c', caution: '#e8b53a', danger: '#e0524d' };

export function renderHazards(root: HTMLElement) {
  clear(root);
  const s = store.state;
  const heli = store.selectedHeli();
  const pad = store.selectedPad();
  const cfg = s.config;
  const t = s.thresholds;
  const input = makeFieldInput(cfg, heli);

  root.append(h('div', { class: 'page-head' },
    h('h2', {}, '危险区与风速评估'),
    h('p', {}, `评估机型 ${heli.name} · 停机坪 ${pad.name} · 人体采样高度 ${t.headHeight}m · 已乘阵风系数 ${cfg.gustFactor}`),
  ));

  // 顶部:阈值设置
  const thresholdCard = h('div', { class: 'card' },
    h('h3', {}, '风速判据阈值(行人舒适性 / 失稳)'),
    h('div', { class: 'form-grid' },
      field(`安全阈值 m/s(当前 ${t.safe})`, slider(t.safe, 4, 12, 0.5, (v) => store.updateThresholds({ safe: v }))),
      field(`危险阈值 m/s(当前 ${t.caution})`, slider(t.caution, 12, 25, 0.5, (v) => store.updateThresholds({ caution: v }))),
      field('人体采样高度 m', slider(t.headHeight, 1, 2.2, 0.1, (v) => store.updateThresholds({ headHeight: v }))),
    ),
  );

  // 网格
  const half = Math.max(input.R * 4, pad.radius * 2.2);
  const grid = buildWindGrid(input, half, 64, t.headHeight, cfg.gustFactor);
  const safeR = thresholdRadius(grid, t.safe);
  const cautionR = thresholdRadius(grid, t.caution);

  const gridCard = h('div', { class: 'card' },
    h('h3', {}, '地面风速网格(人体高度,顶视热力图)'),
    drawHeatCanvas(grid, t),
    h('div', { class: 'kpi-row' },
      kpi('最大风速', `${grid.max.toFixed(2)} m/s`, grid.max >= t.caution ? 'danger' : grid.max >= t.safe ? 'caution' : 'safe'),
      kpi(`${t.safe}m/s 管控半径`, `${safeR.toFixed(1)} m`, 'neutral'),
      kpi(`${t.caution}m/s 危险半径`, `${cautionR.toFixed(1)} m`, 'danger'),
      kpi('网格范围', `±${half}m / ${grid.n}²`, 'neutral'),
    ),
  );

  // 行人区
  const zoneCard = h('div', { class: 'card' }, h('h3', {}, '行人活动区风速(超限标红)'));
  const zoneTable = h('table', { class: 'data-table' },
    h('thead', {}, h('tr', {}, h('th', {}, '区域'), h('th', {}, '平均风速'), h('th', {}, '最大风速'), h('th', {}, '等级'), h('th', {}, '容量'))),
    h('tbody', {},
      ...pad.pedestrianZones.map((z) => {
        const steps = 6;
        let sum = 0, max = 0, count = 0;
        for (let ix = 0; ix < steps; ix++) for (let iy = 0; iy < steps; iy++) {
          const x = z.x - z.halfX + (2 * z.halfX * ix) / (steps - 1);
          const y = z.y - z.halfY + (2 * z.halfY * iy) / (steps - 1);
          const w = gridCell(grid, x, y);
          sum += w; max = Math.max(max, w); count++;
        }
        const mean = sum / count;
        const level = classifyHazard(max, t);
        return h('tr', { class: level === 'safe' ? '' : `row-${level}` },
          h('td', {}, z.name),
          h('td', {}, `${mean.toFixed(2)} m/s`),
          h('td', {}, h('strong', {}, `${max.toFixed(2)} m/s`)),
          h('td', {}, badge(LEVEL_TEXT[level], level)),
          h('td', {}, `${z.capacity} 人`),
        );
      }),
    ),
  );
  zoneCard.append(zoneTable);

  // 悬停高度曲线(用户最关注)
  const heights = defaultHoverHeights(input.R);
  const curve = hoverHeightCurve(input, t.headHeight, cfg.gustFactor, heights);
  const currentPoint = { x: cfg.hoverHeight, y: grid.max };
  const curveCard = h('div', { class: 'card' },
    h('h3', {}, '地面最大风速 随 悬停高度 变化'),
    lineChart(
      [
        { label: '地面最大风速', color: '#5cc8ff', points: curve.map((c) => ({ x: c.height, y: c.maxWind })) },
        { label: '当前悬停点', color: '#ffb04d', points: [currentPoint] },
      ],
      {
        xLabel: '悬停高度 h (m)',
        yLabel: '人体高度最大风速 (m/s)',
        markers: [
          { y: t.safe, color: '#e8b53a', label: `安全 ${t.safe}` },
          { y: t.caution, color: '#e0524d', label: `危险 ${t.caution}` },
        ],
      },
    ),
    h('p', { class: 'chart-note' },
      `物理规律:低悬停(h<0.8R)地面效应使冲击速度折减;悬停升高时下洗柱流混合衰减、地面风速总体下降,曲线在 h≈R 附近呈拐点。当前 h/R=${(cfg.hoverHeight / input.R).toFixed(2)}`,
    ),
  );

  // 进近方向对比
  const azimuths = [0, 45, 90, 135, 180, 225, 270, 315];
  const rows: ApproachComparisonRow[] = azimuths.map((az) => {
    const samples = sampleApproach(az, cfg.approach.glideSlopeDeg, cfg.approach.startDistance, cfg.approach.startHeight, input, t.headHeight, cfg.gustFactor);
    let maxHeadWind = 0, at = 0;
    for (const sp of samples) if (sp.headWind > maxHeadWind) { maxHeadWind = sp.headWind; at = sp.distance; }
    return {
      azimuthDeg: az,
      maxHeadWind,
      maxWindDistance: at,
      level: classifyHazard(maxHeadWind, t),
      zonesExceeded: 0,
      minBuildingClearance: -1,
    };
  });
  const best = rows.reduce((a, b) => (a.maxHeadWind <= b.maxHeadWind ? a : b));
  const approachCard = h('div', { class: 'card' },
    h('h3', {}, '八个进近方向对比(路径下方人体高度峰值风速)'),
    barChart(
      rows.map((r) => ({
        label: `${r.azimuthDeg}°`,
        value: r.maxHeadWind,
        color: LEVEL_COLOR[r.level],
      })),
      {
        yLabel: '路径峰值风速 (m/s)',
        markers: [
          { y: t.safe, color: '#e8b53a', label: `安全 ${t.safe}` },
          { y: t.caution, color: '#e0524d', label: `危险 ${t.caution}` },
        ],
      },
    ),
    h('p', { class: 'chart-note' },
      `推荐进近方位:${best.azimuthDeg}°(峰值 ${best.maxHeadWind.toFixed(2)} m/s,${LEVEL_TEXT[best.level]})。红色方向会使行人区进入危险风速带。`,
    ),
  );

  root.append(
    thresholdCard,
    h('div', { class: 'grid-2' }, gridCard, zoneCard),
    curveCard,
    approachCard,
    h('div', { class: 'toolbar' },
      btn('生成完整评估并保存到报告库', () => {
        const { result } = runAssessment(cfg, heli, pad, t);
        void store.saveAssessment(result);
        toast('评估完成,已保存至「报告」页');
      }, 'primary'),
    ),
  );
}

function gridCell(grid: ReturnType<typeof buildWindGrid>, x: number, y: number): number {
  const fx = (x + grid.half) / grid.cell;
  const fy = (grid.half - y) / grid.cell;
  const i0 = Math.max(0, Math.min(grid.n - 2, Math.floor(fx)));
  const j0 = Math.max(0, Math.min(grid.n - 2, Math.floor(fy)));
  const tx = Math.max(0, Math.min(1, fx - i0));
  const ty = Math.max(0, Math.min(1, fy - j0));
  const v00 = grid.values[j0 * grid.n + i0];
  const v10 = grid.values[j0 * grid.n + i0 + 1];
  const v01 = grid.values[(j0 + 1) * grid.n + i0];
  const v11 = grid.values[(j0 + 1) * grid.n + i0 + 1];
  return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
}

function kpi(label: string, value: string, level: HazardLevel | 'neutral') {
  return h('div', { class: `kpi kpi-${level}` }, h('label', {}, label), h('strong', {}, value));
}

function drawHeatCanvas(grid: ReturnType<typeof buildWindGrid>, t: { safe: number; caution: number }): HTMLElement {
  const size = 420;
  const canvas = h('canvas', { class: 'heat-canvas', width: size, height: size }) as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(grid.n, grid.n);
  for (let j = 0; j < grid.n; j++) {
    for (let i = 0; i < grid.n; i++) {
      const w = grid.values[j * grid.n + i];
      const [r, g, b] = windColor(w, t);
      const o = (j * grid.n + i) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 220;
    }
  }
  // 先放到离屏再放大
  const off = document.createElement('canvas');
  off.width = grid.n; off.height = grid.n;
  off.getContext('2d')!.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = '#0d1219';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(off, 0, 0, size, size);
  return canvas;
}

function windColor(w: number, t: { safe: number; caution: number }): [number, number, number] {
  const x = Math.min(1, w / (t.caution * 1.4));
  const stops: [number, number, number][] = [
    [26, 64, 217], [26, 204, 217], [51, 204, 77], [242, 217, 51], [242, 46, 38],
  ];
  const pos = x * 4;
  const i = Math.min(3, Math.floor(pos));
  const f = pos - i;
  const a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
