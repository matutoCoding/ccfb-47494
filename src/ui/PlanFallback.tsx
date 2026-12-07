/**
 * Top-down 2-D plan view. Used as the WebGPU fallback (older machines, blocked
 * GPU, headless tests) and as the "plan" mode of the simulation page, where it
 * is genuinely more readable than a perspective view for distances and zones.
 */
import { useEffect, useRef } from 'react';
import type { HazardZone, PadSpec, SiteSpec, DebrisTrajectory } from '../data/types';
import { compassToUnit } from '../physics/rotorwash';
import { ZONE_STYLE, ZONE_ORDER } from '../physics/assess';
import { clipToRect } from '../sim/clip';

export interface PlanInputs {
  site: SiteSpec;
  pad: PadSpec;
  zones: HazardZone[];
  /** optional ground-plane zones for rooftop spill */
  groundZones?: HazardZone[];
  /** which plane the main zones belong to */
  plane?: 'deck' | 'ground';
  debris: DebrisTrajectory[];
  pedestrianSpeeds: Record<string, number>;
  approachFromDeg: number;
  showDebris: boolean;
  showZones: boolean;
}

export function PlanFallback(props: { inputs: PlanInputs; reason?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const box = wrap.current;
    if (!canvas || !box) return;
    let raf = 0;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = box.clientWidth;
      const h = box.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPlan(ctx, w, h, props.inputs);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [props.inputs]);

  return (
    <div className="fallback2d" ref={wrap}>
      <canvas ref={ref} style={{ width: '100%', height: '100%' }} />
      {props.reason && (
        <div className="hud tl" style={{ pointerEvents: 'none', maxWidth: 320 }}>
          <div className="gpu-badge" style={{ color: 'var(--amber)' }}>
            <span className="dot" style={{ background: 'var(--amber)' }} />
            2D 平面视图（WebGPU 不可用）
          </div>
          <div className="xs faint" style={{ marginTop: 4 }}>{reason}</div>
        </div>
      )}
    </div>
  );
}

export function drawPlan(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  i: PlanInputs,
  opts: { zoom?: number; tight?: boolean } = {},
) {
  const { site, pad } = i;
  let ext = 52;
  for (const b of site.buildings) ext = Math.max(ext, Math.abs(b.center.x) + b.width / 2 + 6, Math.abs(b.center.y) + b.depth / 2 + 6);
  for (const z of site.pedestrianZones) ext = Math.max(ext, Math.abs(z.center.x) + z.radius + 6, Math.abs(z.center.y) + z.radius + 6);
  for (const z of i.zones) ext = Math.max(ext, z.radius + 6);
  ext = Math.min(200, Math.max(ext * 1.06, 30));
  const zoom = opts.zoom ?? 1;
  const scale = (Math.min(w, h) / (2 * ext)) * zoom;

  ctx.clearRect(0, 0, w, h);
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0d1017');
  bg.addColorStop(1, '#111722');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // world -> screen: y is north, so flip y for canvas
  const X = (x: number) => w / 2 + x * scale;
  const Y = (y: number) => h / 2 - y * scale;

  // grid
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  const grid = 10;
  for (let g = -Math.floor(ext); g <= Math.floor(ext); g += grid) {
    ctx.beginPath();
    ctx.moveTo(X(g), 0);
    ctx.lineTo(X(g), h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, Y(g));
    ctx.lineTo(w, Y(g));
    ctx.stroke();
  }
  // axis labels
  ctx.fillStyle = 'rgba(150,165,188,0.5)';
  ctx.font = '10px "JetBrains Mono", monospace';
  for (let g = -Math.floor(ext / 20) * 20; g <= ext; g += 20) {
    ctx.fillText(`${g}m`, X(g) + 3, h - 6);
  }

  // ground-plane spill zones (dashed, drawn beneath the deck zones)
  if (i.showZones && i.groundZones?.length) {
    for (const key of [...ZONE_ORDER].reverse()) {
      const zone = i.groundZones.find((z) => z.key === key);
      if (!zone) continue;
      const style = ZONE_STYLE[key];
      ctx.beginPath();
      zone.polygon.forEach((p, idx) => {
        const sx = X(p.x);
        const sy = Y(p.y);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.strokeStyle = style.color + '70';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // hazard zones (clipped to the roof plate for rooftop pads)
  if (i.showZones) {
    const carrier = site.buildings.find((bld) => bld.id === pad.buildingId);
    for (const key of [...ZONE_ORDER].reverse()) {
      const zone = i.zones.find((z) => z.key === key);
      if (!zone) continue;
      const style = ZONE_STYLE[key];
      const poly = pad.kind === 'rooftop' && carrier
        ? clipToRect(zone.polygon, carrier.center.x, carrier.center.y, carrier.width / 2, carrier.depth / 2)
        : zone.polygon;
      if (poly.length < 3) continue;
      ctx.beginPath();
      poly.forEach((p, idx) => {
        const sx = X(p.x);
        const sy = Y(p.y);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = style.color + (key === 'comfort' ? '16' : key === 'caution' ? '1c' : '22');
      ctx.fill();
      ctx.strokeStyle = style.color + 'b3';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  // buildings
  for (const b of site.buildings) {
    const isCarrier = pad.buildingId === b.id;
    const x = X(b.center.x - b.width / 2);
    const y = Y(b.center.y + b.depth / 2);
    ctx.fillStyle = isCarrier ? 'rgba(64,76,92,0.92)' : 'rgba(52,61,75,0.85)';
    ctx.fillRect(x, y, b.width * scale, b.depth * scale);
    ctx.strokeStyle = isCarrier ? 'rgba(130,150,175,0.7)' : 'rgba(90,105,128,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, b.width * scale, b.depth * scale);
    ctx.fillStyle = 'rgba(180,196,215,0.75)';
    ctx.font = '10px "Inter", sans-serif';
    ctx.fillText(b.name, x + 4, y + 12);
    ctx.fillStyle = 'rgba(150,165,188,0.55)';
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.fillText(`${b.height.toFixed(0)}m`, x + 4, y + 24);
  }

  // pad
  const cx = X(pad.center.x);
  const cy = Y(pad.center.y);
  const pr = (pad.size / 2) * scale;
  ctx.beginPath();
  ctx.arc(cx, cy, pr, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(30,35,43,0.92)';
  ctx.fill();
  ctx.strokeStyle = '#f5c542';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, pr * 0.32, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(245,244,235,0.85)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, pr * 0.12, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(245,244,235,0.85)';
  ctx.stroke();
  // H indicator
  ctx.fillStyle = 'rgba(245,245,240,0.9)';
  ctx.font = `600 ${Math.max(12, Math.min(30, pr * 0.45))}px "Inter", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', cx, cy + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // pedestrian zones
  for (const z of site.pedestrianZones) {
    const speed = i.pedestrianSpeeds[z.id] ?? 0;
    const col = speed >= 26 ? '#ef4444' : speed >= 20 ? '#f08a3c' : speed >= 15 ? '#f5c542' : '#34c98a';
    ctx.beginPath();
    ctx.arc(X(z.center.x), Y(z.center.y), z.radius * scale, 0, Math.PI * 2);
    ctx.fillStyle = col + '22';
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = col;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(`${speed.toFixed(1)}m/s`, X(z.center.x) + 4, Y(z.center.y) - z.radius * scale - 4);
    ctx.fillStyle = 'rgba(190,202,218,0.8)';
    ctx.font = '10px "Inter", sans-serif';
    ctx.fillText(z.name, X(z.center.x) + 4, Y(z.center.y) - z.radius * scale - 16);
  }

  // approach arrow
  const dir = compassToUnit(i.approachFromDeg + 180);
  const len = 4.5 * pad.size;
  const ax = pad.center.x + dir.x * len;
  const ay = pad.center.y + dir.y * len;
  const nx = -dir.y;
  const ny = dir.x;
  const hw = 1.6 * scale;
  ctx.beginPath();
  ctx.moveTo(X(pad.center.x + dir.x * pad.size * 0.7), Y(pad.center.y + dir.y * pad.size * 0.7));
  ctx.lineTo(X(ax) + nx * hw, Y(ay) + -ny * hw);
  ctx.lineTo(X(ax), Y(ay));
  ctx.lineTo(X(ax) - nx * hw, Y(ay) + ny * hw);
  ctx.closePath();
  ctx.fillStyle = 'rgba(94,176,242,0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(94,176,242,0.8)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(X(pad.center.x), Y(pad.center.y));
  ctx.lineTo(X(ax), Y(ay));
  ctx.stroke();
  ctx.fillStyle = 'rgba(150,205,250,0.9)';
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillText(`${Math.round(i.approachFromDeg)}°`, X(ax) + 6, Y(ay) - 4);

  // debris paths
  if (i.showDebris) {
    for (const d of i.debris) {
      if (!d.launched || d.points.length < 2) continue;
      ctx.beginPath();
      d.points.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(X(p.x), Y(p.y));
        else ctx.lineTo(X(p.x), Y(p.y));
      });
      ctx.strokeStyle = 'rgba(255,150,70,0.9)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      const last = d.points[d.points.length - 1];
      ctx.beginPath();
      ctx.arc(X(last.x), Y(last.y), 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ff9646';
      ctx.fill();
      ctx.fillStyle = 'rgba(255,180,120,0.95)';
      ctx.font = '9.5px "Inter", sans-serif';
      ctx.fillText(d.name, X(last.x) + 5, Y(last.y) + 3);
    }
  }

  // loose objects
  for (const o of site.looseObjects) {
    ctx.beginPath();
    ctx.rect(X(o.position.x) - 3, Y(o.position.y) - 3, 6, 6);
    ctx.fillStyle = 'rgba(150,125,200,0.9)';
    ctx.fill();
  }

  // plane badge
  if (i.plane) {
    ctx.fillStyle = 'rgba(200,212,228,0.75)';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(i.plane === 'deck' ? `工作面 ${i.pad.elevation} m` : '地平面 0 m', 16, 22);
    if (i.groundZones?.length) {
      ctx.fillStyle = 'rgba(160,172,190,0.6)';
      ctx.fillText('虚线 = 地面溢出区', 16, 36);
    }
  }

  // scale bar + north arrow
  const barM = 20;
  const bx = 16;
  const by = h - 20;
  const bw = barM * scale;
  ctx.strokeStyle = 'rgba(200,210,225,0.6)';
  ctx.fillStyle = 'rgba(200,210,225,0.75)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + bw, by);
  ctx.moveTo(bx, by - 4);
  ctx.lineTo(bx, by + 4);
  ctx.moveTo(bx + bw, by - 4);
  ctx.lineTo(bx + bw, by + 4);
  ctx.stroke();
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillText(`${barM} m`, bx + bw + 6, by + 4);
  // north
  const nxp = w - 26;
  const nyp = 30;
  ctx.beginPath();
  ctx.moveTo(nxp, nyp - 10);
  ctx.lineTo(nxp - 5, nyp + 8);
  ctx.lineTo(nxp, nyp + 3);
  ctx.lineTo(nxp + 5, nyp + 8);
  ctx.closePath();
  ctx.fillStyle = 'rgba(230,238,248,0.8)';
  ctx.fill();
  ctx.fillText('N', nxp - 4, nyp + 20);
}
