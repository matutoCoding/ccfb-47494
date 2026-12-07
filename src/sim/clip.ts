/** Sutherland–Hodgman polygon clipping against a rectangle (plan metres). */
import type { Vec2 } from '../data/types';

export function clipToRect(poly: Vec2[], cx: number, cy: number, halfW: number, halfD: number): Vec2[] {
  const x0 = cx - halfW;
  const x1 = cx + halfW;
  const y0 = cy - halfD;
  const y1 = cy + halfD;
  let out = poly.slice();
  out = clipEdge(out, (p) => p.x >= x0, (a, b) => {
    const t = (x0 - a.x) / (b.x - a.x);
    return { x: x0, y: a.y + (b.y - a.y) * t };
  });
  out = clipEdge(out, (p) => p.x <= x1, (a, b) => {
    const t = (x1 - a.x) / (b.x - a.x);
    return { x: x1, y: a.y + (b.y - a.y) * t };
  });
  out = clipEdge(out, (p) => p.y >= y0, (a, b) => {
    const t = (y0 - a.y) / (b.y - a.y);
    return { x: a.x + (b.x - a.x) * t, y: y0 };
  });
  out = clipEdge(out, (p) => p.y <= y1, (a, b) => {
    const t = (y1 - a.y) / (b.y - a.y);
    return { x: a.x + (b.x - a.x) * t, y: y1 };
  });
  return out;
}

function clipEdge(
  poly: Vec2[],
  inside: (p: Vec2) => boolean,
  intersect: (a: Vec2, b: Vec2) => Vec2,
): Vec2[] {
  if (poly.length < 3) return [];
  const out: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const curIn = inside(cur);
    const prevIn = inside(prev);
    if (curIn) {
      if (!prevIn) out.push(intersect(prev, cur));
      out.push(cur);
    } else if (prevIn) {
      out.push(intersect(prev, cur));
    }
  }
  return out;
}

/** AABB of a polygon. */
export function polyBounds(poly: Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}
