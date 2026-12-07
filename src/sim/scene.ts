/**
 * CPU-side geometry: buildings, deck, ground, hazard decals, debris trails.
 * Produces flat interleaved vertex buffers (pos3, normal3, colour3, emissive).
 */
import type { HazardZone, PadSpec, SiteSpec, Vec2, DebrisTrajectory } from '../data/types';
import type { OrbitCamera } from './math3d';
import { clipToRect } from './clip';

export const FLOATS_PER_VERTEX = 10;

export interface MeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  indexCount: number;
}

/** Colour palette shared with the UI (CSS custom properties mirror these). */
export const PALETTE = {
  ground: [0.72, 0.75, 0.78],
  deck: [0.24, 0.27, 0.31],
  deckRing: [0.96, 0.84, 0.35],
  building: [0.47, 0.52, 0.58],
  buildingTop: [0.56, 0.61, 0.66],
  carrier: [0.38, 0.43, 0.49],
  pedestrianOk: [0.31, 0.72, 0.55],
  pedestrianWarn: [0.95, 0.72, 0.25],
  pedestrianFail: [0.93, 0.31, 0.35],
  loose: [0.55, 0.44, 0.72],
  looseLaunched: [0.98, 0.42, 0.32],
  approach: [0.35, 0.78, 0.95],
  corridor: [0.30, 0.55, 0.85],
};

type V = number[];

class MeshBuilder {
  verts: V = [];
  indices: number[] = [];
  private base = 0;

  push(
    p: Vec2 | [number, number, number],
    n: [number, number, number],
    c: [number, number, number],
    emissive = 1.0,
  ): number {
    if (Array.isArray(p)) {
      this.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], emissive);
    } else {
      this.verts.push(p.x, p.y, 0, n[0], n[1], n[2], c[0], c[1], c[2], emissive);
    }
    return this.base++;
  }

  quad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    normal: [number, number, number],
    color: [number, number, number],
    emissive = 1.0,
  ) {
    const i0 = this.push(a, normal, color, emissive);
    const i1 = this.push(b, normal, color, emissive);
    const i2 = this.push(c, normal, color, emissive);
    const i3 = this.push(d, normal, color, emissive);
    this.indices.push(i0, i1, i2, i0, i2, i3);
  }

  /** Box without the bottom face (never seen). z0..z1 absolute. */
  box(cx: number, cy: number, w: number, d: number, z0: number, z1: number, color: [number, number, number]) {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const y0 = cy - d / 2;
    const y1 = cy + d / 2;
    // top
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color);
    // north (+y)
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], color);
    // south (-y)
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [0, -1, 0], color);
    // east (+x)
    this.quad([x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [1, 0, 0], color);
    // west (-x)
    this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], color);
  }

  disc(cx: number, cy: number, z: number, r: number, segs: number, color: [number, number, number], emissive = 1.0, down = false) {
    const n: [number, number, number] = [0, 0, down ? -1 : 1];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const p0: [number, number, number] = [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, z];
      const p1: [number, number, number] = [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z];
      this.quad([cx, cy, z], p0, p1, p1, n, color, emissive);
    }
  }

  ring(cx: number, cy: number, z: number, r0: number, r1: number, segs: number, color: [number, number, number], emissive = 1.0, down = false) {
    const n: [number, number, number] = [0, 0, down ? -1 : 1];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const i0 = [cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0, z] as [number, number, number];
      const i1 = [cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0, z] as [number, number, number];
      const o0 = [cx + Math.cos(a0) * r1, cy + Math.sin(a0) * r1, z] as [number, number, number];
      const o1 = [cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1, z] as [number, number, number];
      this.quad(i0, o0, o1, i1, n, color, emissive);
    }
  }

  /** Flat polygon fill from an arbitrary plan polygon at height z. */
  poly(points: Vec2[], z: number, color: [number, number, number], emissive: number, down = false) {
    const n: [number, number, number] = [0, 0, down ? -1 : 1];
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      this.quad([cx, cy, z], [a.x, a.y, z], [b.x, b.y, z], [b.x, b.y, z], n, color, emissive);
    }
  }

  /** Constant-width band along a closed plan polygon (a clean zone outline). */
  polyBand(points: Vec2[], z: number, width: number, color: [number, number, number], emissive = 1.0) {
    const n: [number, number, number] = [0, 0, 1];
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b2 = points[(i + 1) % points.length];
      const mx = (a.x + b2.x) / 2;
      const my = (a.y + b2.y) / 2;
      const dx = a.x - b2.x;
      const dy = a.y - b2.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      const sgn = Math.sign((a.x - cx) * nx + (a.y - cy) * ny) || 1;
      const ox = nx * width * sgn;
      const oy = ny * width * sgn;
      const i0: [number, number, number] = [a.x - ox / 2, a.y - oy / 2, z];
      const i1: [number, number, number] = [b2.x - ox / 2, b2.y - oy / 2, z];
      const o1: [number, number, number] = [b2.x + ox / 2, b2.y + oy / 2, z];
      const o0: [number, number, number] = [a.x + ox / 2, a.y + oy / 2, z];
      this.quad(i0, i1, o1, o0, n, color, emissive);
      void mx;
      void my;
    }
  }

  finish(): MeshData {
    return {
      vertices: new Float32Array(this.verts),
      indices: new Uint32Array(this.indices),
      indexCount: this.indices.length,
    };
  }
}

export interface SceneBuildArgs {
  site: SiteSpec;
  pad: PadSpec;
  zones: HazardZone[];
  pedestrianSpeeds: Record<string, number>;
  limitedHazardZones?: boolean;
}

/** Static geometry for the scene, rebuilt when the site/pad/assessment changes. */
export function buildSiteMesh(args: SceneBuildArgs): MeshData {
  const b = new MeshBuilder();
  const { site, pad } = args;
  const groundZ = 0;
  const extent = sceneExtent(site);

  // ground slab
  b.quad(
    [-extent, -extent, groundZ],
    [extent, -extent, groundZ],
    [extent, extent, groundZ],
    [-extent, extent, groundZ],
    [0, 0, 1],
    PALETTE.ground as [number, number, number],
    1.0,
  );

  // grid lines drawn as thin quads every 10 m (cheap and scale-independent)
  const gridCol: [number, number, number] = [0.62, 0.66, 0.7];
  const step = 10;
  const lineW = 0.12;
  for (let g = -extent; g <= extent; g += step) {
    b.quad([g - lineW, -extent, groundZ + 0.02], [g + lineW, -extent, groundZ + 0.02], [g + lineW, extent, groundZ + 0.02], [g - lineW, extent, groundZ + 0.02], [0, 0, 1], gridCol, 0.42);
    b.quad([-extent, g - lineW, groundZ + 0.02], [extent, g - lineW, groundZ + 0.02], [extent, g + lineW, groundZ + 0.02], [-extent, g + lineW, groundZ + 0.02], [0, 0, 1], gridCol, 0.42);
  }

  // buildings
  for (const bld of site.buildings) {
    const isCarrier = pad.buildingId === bld.id;
    const col = isCarrier ? PALETTE.carrier : PALETTE.building;
    b.box(bld.center.x, bld.center.y, bld.width, bld.depth, 0, bld.height, col as [number, number, number]);
    // a slightly inset roof cap so the silhouette reads
    b.quad(
      [bld.center.x - bld.width / 2 + 0.4, bld.center.y - bld.depth / 2 + 0.4, bld.height + 0.02],
      [bld.center.x + bld.width / 2 - 0.4, bld.center.y - bld.depth / 2 + 0.4, bld.height + 0.02],
      [bld.center.x + bld.width / 2 - 0.4, bld.center.y + bld.depth / 2 - 0.4, bld.height + 0.02],
      [bld.center.x - bld.width / 2 + 0.4, bld.center.y + bld.depth / 2 - 0.4, bld.height + 0.02],
      [0, 0, 1],
      (isCarrier ? PALETTE.carrier : PALETTE.buildingTop) as [number, number, number],
    );
  }

  // pad surface at deck elevation
  const z = pad.elevation + 0.06;
  if (pad.shape === 'circle') {
    b.disc(pad.center.x, pad.center.y, z, pad.size / 2, 64, PALETTE.deck as [number, number, number], 1.0);
    b.ring(pad.center.x, pad.center.y, z + 0.01, pad.size / 2 - 0.5, pad.size / 2 - 0.15, 64, PALETTE.deckRing as [number, number, number], 1.0);
    // touchdown circle
    b.ring(pad.center.x, pad.center.y, z + 0.012, 2.6, 3.0, 48, [0.96, 0.94, 0.9], 1.0);
    b.ring(pad.center.x, pad.center.y, z + 0.013, 1.0, 1.25, 32, [0.96, 0.94, 0.9], 1.0);
  } else {
    const h = pad.size / 2;
    b.quad([pad.center.x - h, pad.center.y - h, z], [pad.center.x + h, pad.center.y - h, z], [pad.center.x + h, pad.center.y + h, z], [pad.center.x - h, pad.center.y + h, z], [0, 0, 1], PALETTE.deck as [number, number, number], 1.0);
    b.quad([pad.center.x - h + 0.5, pad.center.y - h + 0.5, z + 0.01], [pad.center.x + h - 0.5, pad.center.y - h + 0.5, z + 0.01], [pad.center.x + h - 0.5, pad.center.y + h - 0.5, z + 0.01], [pad.center.x - h + 0.5, pad.center.y + h - 0.5, z + 0.01], [0, 0, 1], PALETTE.deckRing as [number, number, number]);
  }

  // Hazard zones: a faint fill plus a readable contour at the threshold radius.
  // On a rooftop the ring must not hang off the building, so it is clipped to
  // the roof plate (the deck protection zone is bounded by the deck footprint;
  // the spill below is assessed separately).
  const carrier = site.buildings.find((b) => b.id === pad.buildingId);
  for (const zone of args.zones) {
    const color = zoneColor(zone.key);
    const zz = z + 0.02 + (zone.key === 'hazard' ? 0 : zone.key === 'caution' ? 0.004 : 0.008);
    let poly = zone.polygon;
    if (pad.kind === 'rooftop' && carrier) {
      poly = clipToRect(poly, carrier.center.x, carrier.center.y, carrier.width / 2, carrier.depth / 2);
    }
    if (poly.length < 3) continue;
    b.poly(poly, zz, color, 0.10);
    b.polyBand(poly, zz, zone.key === 'hazard' ? 0.55 : 0.35, color, 0.95);
  }

  // pedestrian zones as low cylinders
  for (const pz of site.pedestrianZones) {
    const speed = args.pedestrianSpeeds[pz.id] ?? 0;
    const color = speed >= 26 ? PALETTE.pedestrianFail : speed >= 15 ? PALETTE.pedestrianWarn : PALETTE.pedestrianOk;
    b.ring(pz.center.x, pz.center.y, 0.08, pz.radius - 0.25, pz.radius, 28, color as [number, number, number], 1.0);
    b.disc(pz.center.x, pz.center.y, 0.06, pz.radius - 0.4, 20, color as [number, number, number], 0.12);
  }

  // loose objects as small boxes
  for (const o of site.looseObjects) {
    const s = 0.6 + Math.min(1.4, Math.sqrt(o.area) * 0.6);
    b.box(o.position.x, o.position.y, s, s, pad.elevation + 0.06, pad.elevation + 0.06 + Math.max(0.5, o.mass / 18), PALETTE.loose as [number, number, number]);
  }

  return b.finish();
}

export function zoneColor(key: string): [number, number, number] {
  if (key === 'hazard') return [0.92, 0.29, 0.31];
  if (key === 'caution') return [0.95, 0.55, 0.24];
  return [0.97, 0.79, 0.27];
}

export function sceneExtent(site: SiteSpec): number {
  let ext = 60;
  for (const bld of site.buildings) {
    ext = Math.max(ext, Math.abs(bld.center.x) + bld.width / 2 + 8, Math.abs(bld.center.y) + bld.depth / 2 + 8);
  }
  for (const pz of site.pedestrianZones) {
    ext = Math.max(ext, Math.abs(pz.center.x) + pz.radius + 8, Math.abs(pz.center.y) + pz.radius + 8);
  }
  return Math.min(220, ext);
}

/** Debris paths as line strips (separate buffer, line pipeline). */
export function buildDebrisLines(
  debris: DebrisTrajectory[],
  padElevation: number,
): { vertices: Float32Array; count: number } {
  const verts: number[] = [];
  for (const d of debris) {
    if (!d.launched || d.points.length < 2) continue;
    const color: [number, number, number] = [0.99, 0.55, 0.25];
    for (let i = 0; i < d.points.length - 1; i++) {
      const a = d.points[i];
      const b = d.points[i + 1];
      verts.push(a.x, a.y, Math.max(a.z, padElevation + 0.05), ...color, 1);
      verts.push(b.x, b.y, Math.max(b.z, padElevation + 0.05), ...color, 1);
    }
  }
  return { vertices: new Float32Array(verts), count: verts.length / 7 };
}

/** Approach corridor polyline (from direction to FATO centre). */
export function approachLine(
  pad: PadSpec,
  fromDeg: number,
  length: number,
  offset: number,
  steps = 32,
): { vertices: Float32Array; count: number } {
  const a = ((fromDeg + 180) * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = Math.cos(a);
  const nx = -dy;
  const ny = dx;
  const verts: number[] = [];
  const z = pad.elevation + 0.12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const along = length * (1 - t);
    verts.push(
      pad.center.x + dx * along + nx * offset,
      pad.center.y + dy * along + ny * offset,
      z,
      ...PALETTE.approach,
      1,
    );
    if (i > 0) {
      const px = pad.center.x + dx * length * (1 - (i - 1) / steps) + nx * offset;
      const py = pad.center.y + dy * length * (1 - (i - 1) / steps) + ny * offset;
      verts.push(px, py, z, ...PALETTE.approach, 1);
    }
  }
  return { vertices: new Float32Array(verts), count: verts.length / 7 };
}

/** Initial orbit camera framing the site. */
export function defaultCamera(site: SiteSpec, pad: PadSpec): OrbitCamera {
  const ext = sceneExtent(site);
  return {
    // aim at the working plane so the deck and its wash fill the frame, and
    // sit high enough to look down onto the zones
    target: { x: pad.center.x, y: pad.center.y, z: pad.elevation + 8 },
    yaw: -0.95,
    pitch: pad.kind === 'rooftop' ? 0.62 : 0.55,
    distance: Math.max(ext * 1.7, pad.elevation * 1.55, 42),
    fov: 0.78,
  };
}

