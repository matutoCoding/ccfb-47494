// 轻量 2D Canvas 图表:折线 / 柱状,无外部依赖
import { h } from './dom';

export function lineChart(
  series: { label: string; color: string; points: { x: number; y: number }[] }[],
  opts: { xLabel?: string; yLabel?: string; width?: number; height?: number; markers?: { y: number; color: string; label: string }[] } = {},
): HTMLElement {
  const width = opts.width ?? 560;
  const height = opts.height ?? 300;
  const canvas = h('canvas', { class: 'chart', width, height }) as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const padL = 52, padR = 16, padT = 20, padB = 40;
  const all = series.flatMap((s) => s.points);
  const maxX = Math.max(...all.map((p) => p.x)) * 1.05;
  const maxY = Math.max(...all.map((p) => p.y), ...(opts.markers?.map((m) => m.y) ?? [])) * 1.12;

  const X = (x: number) => padL + (x / maxX) * (width - padL - padR);
  const Y = (y: number) => height - padB - (y / maxY) * (height - padT - padB);

  ctx.fillStyle = '#10151d';
  ctx.fillRect(0, 0, width, height);
  // 网格
  ctx.strokeStyle = '#232c3a';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#8ea0b8';
  ctx.font = '11px system-ui';
  for (let i = 0; i <= 5; i++) {
    const yv = (maxY / 5) * i;
    const yy = Y(yv);
    ctx.beginPath();
    ctx.moveTo(padL, yy);
    ctx.lineTo(width - padR, yy);
    ctx.stroke();
    ctx.fillText(yv.toFixed(1), 8, yy + 4);
  }
  for (let i = 0; i <= 6; i++) {
    const xv = (maxX / 6) * i;
    const xx = X(xv);
    ctx.fillText(xv.toFixed(0), xx - 8, height - padB + 16);
  }
  // 阈值线
  for (const m of opts.markers ?? []) {
    ctx.strokeStyle = m.color;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, Y(m.y));
    ctx.lineTo(width - padR, Y(m.y));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = m.color;
    ctx.fillText(m.label, width - padR - 90, Y(m.y) - 4);
    ctx.fillStyle = '#8ea0b8';
  }
  // 数据
  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    s.points.forEach((p, i) => {
      const xx = X(p.x), yy = Y(p.y);
      if (i === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    });
    ctx.stroke();
    ctx.fillStyle = s.color;
    for (const p of s.points) {
      ctx.beginPath();
      ctx.arc(X(p.x), Y(p.y), 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 轴标签
  ctx.fillStyle = '#b8c5d8';
  ctx.font = '12px system-ui';
  if (opts.xLabel) ctx.fillText(opts.xLabel, width / 2 - 30, height - 6);
  if (opts.yLabel) {
    ctx.save();
    ctx.translate(14, height / 2 + 20);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(opts.yLabel, 0, 0);
    ctx.restore();
  }
  // 图例
  let lx = padL + 6;
  for (const s of series) {
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, 6, 12, 4);
    ctx.fillStyle = '#cfd9e8';
    ctx.fillText(s.label, lx + 16, 11);
    lx += ctx.measureText(s.label).width + 34;
  }
  return canvas;
}

export function barChart(
  rows: { label: string; value: number; color: string }[],
  opts: { yLabel?: string; width?: number; height?: number; markers?: { y: number; color: string; label: string }[] } = {},
): HTMLElement {
  const width = opts.width ?? 560;
  const height = opts.height ?? 280;
  const canvas = h('canvas', { class: 'chart', width, height }) as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const padL = 52, padR = 16, padT = 20, padB = 44;
  const maxY = Math.max(...rows.map((r) => r.value), ...(opts.markers?.map((m) => m.y) ?? [])) * 1.15;
  const Y = (y: number) => height - padB - (y / maxY) * (height - padT - padB);
  const band = (width - padL - padR) / rows.length;
  const bw = band * 0.62;

  ctx.fillStyle = '#10151d';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#232c3a';
  ctx.fillStyle = '#8ea0b8';
  ctx.font = '11px system-ui';
  for (let i = 0; i <= 5; i++) {
    const yv = (maxY / 5) * i;
    const yy = Y(yv);
    ctx.beginPath();
    ctx.moveTo(padL, yy);
    ctx.lineTo(width - padR, yy);
    ctx.stroke();
    ctx.fillText(yv.toFixed(1), 8, yy + 4);
  }
  for (const m of opts.markers ?? []) {
    ctx.strokeStyle = m.color;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, Y(m.y));
    ctx.lineTo(width - padR, Y(m.y));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = m.color;
    ctx.fillText(m.label, width - padR - 90, Y(m.y) - 4);
  }
  rows.forEach((r, i) => {
    const x = padL + i * band + (band - bw) / 2;
    const y = Y(r.value);
    ctx.fillStyle = r.color;
    ctx.fillRect(x, y, bw, height - padB - y);
    ctx.fillStyle = '#cfd9e8';
    ctx.font = '11px system-ui';
    ctx.fillText(r.label, x + bw / 2 - 14, height - padB + 16);
    ctx.fillStyle = '#fff';
    ctx.fillText(r.value.toFixed(1), x + bw / 2 - 8, y - 5);
  });
  if (opts.yLabel) {
    ctx.fillStyle = '#b8c5d8';
    ctx.save();
    ctx.translate(14, height / 2 + 24);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(opts.yLabel, 0, 0);
    ctx.restore();
  }
  return canvas;
}
