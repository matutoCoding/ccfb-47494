// 场景参考线几何（地面圆/旋翼圆/屋面框/建筑线框）→ GPU line-list 顶点
// 每顶点 32 字节：pos vec4 + color vec4

import type { Building, Helipad, LooseObject, PedestrianZone } from '../core/types';

function pushLine(
  out: number[],
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  color: [number, number, number],
): void {
  out.push(x1, y1, z1, 1, ...color, 1);
  out.push(x2, y2, z2, 1, ...color, 1);
}

function pushCircle(
  out: number[],
  cx: number, cy: number, z: number,
  radius: number, segments: number,
  color: [number, number, number],
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    pushLine(
      out,
      cx + radius * Math.cos(a0), cy + radius * Math.sin(a0), z,
      cx + radius * Math.cos(a1), cy + radius * Math.sin(a1), z,
      color,
    );
  }
}

function pushRect(
  out: number[],
  cx: number, cy: number, z: number,
  hx: number, hy: number,
  color: [number, number, number],
): void {
  const c = [
    [cx - hx, cy - hy], [cx + hx, cy - hy],
    [cx + hx, cy + hy], [cx - hx, cy + hy],
  ] as const;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = c[i];
    const [x2, y2] = c[(i + 1) % 4];
    pushLine(out, x1, y1, z, x2, y2, z, color);
  }
}

export interface SceneLineOptions {
  showRotor: boolean;
  showPad: boolean;
  showBuildings: boolean;
  showZones: boolean;
  showObjects: boolean;
  rotorZ?: number;
  rotorR?: number;
}

export function buildSceneLines(
  pad: Helipad,
  buildings: Building[],
  zones: PedestrianZone[],
  objects: LooseObject[],
  opts: SceneLineOptions,
): Float32Array {
  const out: number[] = [];
  const padColor: [number, number, number] = [0.3, 0.85, 0.55];
  const rotorColor: [number, number, number] = [0.75, 0.85, 1.0];
  const bldColor: [number, number, number] = [0.85, 0.7, 0.4];
  const zoneColor: [number, number, number] = [0.95, 0.8, 0.25];
  const objColor: [number, number, number] = [1.0, 0.45, 0.4];

  if (opts.showPad) {
    // TLOF 圆 + 屋面边界 + 地面参考网格圆
    pushCircle(out, pad.x, pad.y, pad.z + 0.05, pad.radius, 48, padColor);
    if (pad.type === 'rooftop') {
      pushRect(out, pad.x, pad.y, pad.z + 0.03, pad.roofHalfX, pad.roofHalfY, [0.5, 0.75, 0.95]);
    }
    for (const mult of [1, 2, 3, 4]) {
      pushCircle(out, pad.x, pad.y, (pad.type === 'rooftop' ? 0 : pad.z) + 0.02,
        mult * pad.radius, 64, [0.35, 0.4, 0.5]);
    }
    // 进近方位十字
    const a = (pad.approachBearing * Math.PI) / 180;
    pushLine(
      out,
      pad.x - pad.radius * Math.sin(a), pad.y - pad.radius * Math.cos(a), pad.z + 0.06,
      pad.x + pad.radius * Math.sin(a), pad.y + pad.radius * Math.cos(a), pad.z + 0.06,
      [0.6, 0.9, 0.7],
    );
  }

  if (opts.showRotor && opts.rotorR && opts.rotorZ !== undefined) {
    pushCircle(out, pad.x, pad.y, opts.rotorZ, opts.rotorR, 64, rotorColor);
    // 旋翼盘十字
    pushLine(out, pad.x - opts.rotorR, pad.y, opts.rotorZ, pad.x + opts.rotorR, pad.y, opts.rotorZ, rotorColor);
    pushLine(out, pad.x, pad.y - opts.rotorR, opts.rotorZ, pad.x, pad.y + opts.rotorR, opts.rotorZ, rotorColor);
    // 中心垂线（悬停高度可视化）
    pushLine(out, pad.x, pad.y, pad.z, pad.x, pad.y, opts.rotorZ, [0.6, 0.65, 0.8]);
  }

  if (opts.showBuildings) {
    for (const b of buildings) {
      const z0 = b.z;
      const z1 = b.z + b.height;
      // 顶面与底面矩形
      pushRect(out, b.x, b.y, z1, b.halfX, b.halfY, bldColor);
      pushRect(out, b.x, b.y, z0, b.halfX, b.halfY, [0.55, 0.45, 0.3]);
      // 四条棱
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        pushLine(
          out,
          b.x + sx * b.halfX, b.y + sy * b.halfY, z0,
          b.x + sx * b.halfX, b.y + sy * b.halfY, z1,
          bldColor,
        );
      }
    }
  }

  if (opts.showZones) {
    for (const zone of zones) {
      pushCircle(out, zone.x, zone.y, zone.z + 0.08, zone.radius, 32, zoneColor);
      pushLine(out, zone.x - zone.radius, zone.y, zone.z + 0.08,
        zone.x + zone.radius, zone.y, zone.z + 0.08, zoneColor);
    }
  }

  if (opts.showObjects) {
    for (const o of objects) {
      pushRect(out, o.x, o.y, o.z + 0.1, 0.5, 0.5, objColor);
    }
  }

  return new Float32Array(out);
}
