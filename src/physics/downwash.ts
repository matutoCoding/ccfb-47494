// 旋翼下洗流解析场模型(CPU 权威实现)
// 参考:
//  1. 动量理论(momentum theory): vi = sqrt(T/(2ρA)),远尾流 w∞ = 2vi
//  2. Cheeseman & Bennett (1955) 地面效应诱导速度修正: vi_ige = vi_o / sqrt(1 + (R/(4h))²)
//  3. 冲击射流壁面径向流(wall jet)经验剖面: Verhoff (1964) 形式 u/umax = 1.48 η^0.25 (1-erf(0.68η))
// 坐标系:停机坪中心为原点,z 向上,旋翼位于 (0,0,h)
import type { HelicopterType, Helipad, SimulationConfig, WindThresholds, HazardLevel, ZoneAssessment } from '../types';

export const AIR_DENSITY = 1.225; // kg/m³,ISA 海平面
const SQRT2 = Math.SQRT2;

/** erf 近似(Abramowitz-Stegun 7.1.26),与 WGSL erf_approx 同源,精度 1.5e-7 */
export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

export interface FieldInput {
  /** 旋翼半径 m */
  R: number;
  /** 悬停高度 m(桨毂到坪面) */
  h: number;
  /** 悬停重量 kg */
  weight: number;
  /** 环境风速 m/s */
  ambientWind: number;
  /** 环境风向(度,0=+y 顺时针) */
  ambientWindDirDeg: number;
}

export interface FieldOutput {
  /** 速度三分量 m/s */
  vx: number;
  vy: number;
  vz: number;
  /** 合速度 m/s */
  speed: number;
}

/** 悬停诱导速度(自由空气,out-of-ground-effect) */
export function inducedVelocityOGE(R: number, weight: number): number {
  const A = Math.PI * R * R;
  const T = weight * 9.80665;
  return Math.sqrt(T / (2 * AIR_DENSITY * A));
}

/**
 * 地面效应修正系数(Cheeseman-Bennett)
 * h 越大趋近 1;h 很小时显著降低诱导速度 -> 地面气垫
 */
export function igeFactor(R: number, h: number): number {
  const x = R / (4 * Math.max(h, 0.05));
  return 1 / Math.sqrt(1 + x * x);
}

/** 当前悬停状态的桨盘诱导速度 */
export function diskInducedVelocity(input: FieldInput): number {
  const vi0 = inducedVelocityOGE(input.R, input.weight);
  return vi0 * igeFactor(input.R, input.h);
}

/** 远尾流理论速度(自由空气 2vi,IGE 状态按修正后 vi 推算) */
export function farWakeVelocity(input: FieldInput): number {
  return 2 * diskInducedVelocity(input);
}

/**
 * 下洗速度场(不含阵风系数;阵风系数仅用于评估判据)
 * 结构:
 *  - 收缩下洗柱流(旋翼正下方):中心线下行,随距离混合衰减、半径扩张
 *  - 地面壁面射流:冲击后转为径向外流,Verhoff 垂直剖面
 *  - 环境风线性叠加
 */
export function downwashField(p: { x: number; y: number; z: number }, input: FieldInput): FieldOutput {
  const { R, h } = input;
  const vi = diskInducedVelocity(input);
  const wInf = 2 * vi;

  const dx = p.x;
  const dy = p.y;
  const r = Math.hypot(dx, dy);
  const z = Math.max(p.z, 0);

  let vx = 0;
  let vy = 0;
  let vz = 0;

  // ---------- 1. 下洗柱流(旋翼到地面之间) ----------
  if (z <= h + R * 0.25) {
    const s = h - z; // 桨盘向下距离
    if (s > 0) {
      // 尾流收缩:桨盘半径 R -> 远尾流 ~0.78R,之后湍流混合缓慢扩张
      const contraction = 0.78 + 0.22 * Math.exp(-s / (0.5 * R));
      const spread = 0.12 * s; // 混合层扩张
      const b = R * contraction + spread;
      // 中心线速度:桨盘 vi 加速到 2vi,随后湍流混合衰减
      const centerline = wInf * (1 - 0.5 * Math.exp(-s / (0.3 * R))) * Math.exp(-0.035 * s / R);
      // 高斯径向剖面(集中于尾流边界内,避免柱流横向扩散到壁面射流区)
      const gauss = Math.exp(-((r * r) / (b * b)) * 1.55);
      const vzJet = -centerline * gauss;
      vz += vzJet;
      // 卷吸:柱流边缘的轻微径向内流
      if (r > 1e-4) {
        const entrain = 0.08 * Math.abs(centerline) * (r / b) * Math.exp(-(r * r) / (b * b));
        vx -= entrain * (dx / r);
        vy -= entrain * (dy / r);
      }
    }
  }

  // ---------- 2. 地面壁面射流(径向外流) ----------
  // 冲击点速度(轴线到地面),IGE 下 vi 已被 Cheeseman 因子折减
  const vImpact = wInf * 0.85;
  // 高度稀释:悬停越高,射流扩散越充分,地面风速越低(全高度连续生效)
  const kh = 1 / (1 + 0.22 * Math.pow(h / R, 1.2));
  // 径向峰值随距离衰减(壁面射流动量守恒经验律,实测指数 0.7~1.0)
  const r0 = 0.35 * R;
  const kr = r > r0 ? Math.pow(r0 / r, 0.85) : Math.sin(((r / r0) * Math.PI) / 2);
  const umax = vImpact * kh * kr;

  // 壁面射流厚度增长
  const delta = 0.12 * R + 0.1 * Math.max(r, 0);
  if (z < delta * 1.6 && r > 1e-3 && umax > 0.05) {
    const eta = z / delta;
    // Verhoff 壁面射流自相似剖面(峰值在 η≈0.23)
    const profile = 1.48 * Math.pow(eta, 0.25) * (1 - erf(0.68 * eta));
    const uRad = umax * profile;
    vx += uRad * (dx / r);
    vy += uRad * (dy / r);
    // 近地面垂直分量:驻点下泄集中在 r<0.55R,外缘轻微抬升
    const stag = Math.exp(-(r * r) / ((0.55 * R) * (0.55 * R)));
    vz += -0.25 * umax * stag * Math.exp(-eta * 0.5);
    if (r < r0 * 2.5) {
      vz += 0.12 * umax * (1 - stag) * Math.exp(-eta);
    }
  }

  // ---------- 3. 环境风 ----------
  if (input.ambientWind > 0) {
    const dir = (input.ambientWindDirDeg * Math.PI) / 180;
    // 风向定义为来流方向
    vx += -input.ambientWind * Math.sin(dir);
    vy += -input.ambientWind * Math.cos(dir);
  }

  const speed = Math.hypot(vx, vy, vz);
  return { vx, vy, vz, speed };
}

/** 人体高度处合风速(评估默认 1.7m) */
export function headHeightWind(x: number, y: number, input: FieldInput, headHeight: number, gust: number): number {
  const f = downwashField({ x, y, z: headHeight }, input);
  return f.speed * gust;
}

export function classifyHazard(wind: number, t: WindThresholds): HazardLevel {
  if (wind >= t.caution) return 'danger';
  if (wind >= t.safe) return 'caution';
  return 'safe';
}

/** 由仿真配置构造场输入 */
export function makeFieldInput(cfg: SimulationConfig, heli: HelicopterType): FieldInput {
  return {
    R: heli.rotorDiameter / 2,
    h: cfg.hoverHeight,
    weight: heli.hoverWeight,
    ambientWind: cfg.ambientWind,
    ambientWindDirDeg: cfg.ambientWindDirDeg,
  };
}

// ---------- 地面风速网格 ----------

export interface WindGrid {
  /** 半边长 m */
  half: number;
  /** 每维格点数 */
  n: number;
  /** n*n 行优先,中心在 (0,0) */
  values: Float32Array;
  max: number;
  maxI: number;
  maxJ: number;
  cell: number;
}

export function buildWindGrid(input: FieldInput, half: number, n: number, headHeight: number, gust: number): WindGrid {
  const values = new Float32Array(n * n);
  const cell = (2 * half) / (n - 1);
  let max = 0;
  let maxI = 0;
  let maxJ = 0;
  for (let j = 0; j < n; j++) {
    const y = half - j * cell;
    for (let i = 0; i < n; i++) {
      const x = -half + i * cell;
      const w = headHeightWind(x, y, input, headHeight, gust);
      values[j * n + i] = w;
      if (w > max) {
        max = w;
        maxI = i;
        maxJ = j;
      }
    }
  }
  return { half, n, values, max, maxI, maxJ, cell };
}

/** 网格采样(双线性) */
export function sampleGrid(grid: WindGrid, x: number, y: number): number {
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

/** 阈值等值半径:沿 8 条射线找首次低于阈值的距离,取均值 */
export function thresholdRadius(grid: WindGrid, threshold: number): number {
  const rays = 16;
  let sum = 0;
  for (let k = 0; k < rays; k++) {
    const a = (k / rays) * Math.PI * 2;
    let crossed = 0;
    for (let d = grid.cell; d <= grid.half; d += grid.cell) {
      const w = sampleGrid(grid, Math.cos(a) * d, Math.sin(a) * d);
      if (w < threshold) {
        crossed = d;
        break;
      }
      crossed = d;
    }
    sum += crossed;
  }
  return sum / rays;
}

/**
 * 地面最大风速 vs 悬停高度曲线(用户最关注的合理性指标)
 */
export function hoverHeightCurve(input: FieldInput, headHeight: number, gust: number, heights: number[]): { height: number; maxWind: number }[] {
  return heights.map((height) => {
    const probe: FieldInput = { ...input, h: height };
    const grid = buildWindGrid(probe, input.R * 4, 48, headHeight, gust);
    return { height, maxWind: grid.max };
  });
}

/** 默认悬停高度扫描序列:0.5R ~ 3R */
export function defaultHoverHeights(R: number): number[] {
  const out: number[] = [];
  for (let k = 1; k <= 13; k++) out.push(+(0.5 * R + (k - 1) * ((2.5 * R) / 12)).toFixed(2));
  return out;
}

// ---------- 行人区评估 ----------

export function assessZones(
  pad: Helipad,
  input: FieldInput,
  t: WindThresholds,
  gust: number,
): ZoneAssessment[] {
  return pad.pedestrianZones.map((z) => {
    const steps = 6;
    let sum = 0;
    let max = 0;
    let count = 0;
    for (let ix = 0; ix < steps; ix++) {
      for (let iy = 0; iy < steps; iy++) {
        const x = z.x - z.halfX + (2 * z.halfX * ix) / (steps - 1);
        const y = z.y - z.halfY + (2 * z.halfY * iy) / (steps - 1);
        const w = headHeightWind(x, y, input, t.headHeight, gust);
        sum += w;
        max = Math.max(max, w);
        count++;
      }
    }
    const meanWind = sum / count;
    return {
      zoneId: z.id,
      zoneName: z.name,
      meanWind: +meanWind.toFixed(2),
      maxWind: +max.toFixed(2),
      level: classifyHazard(max, t),
    };
  });
}

// ---------- 松散物吹起轨迹(CPU 确定性积分) ----------

export interface DebrisTrace {
  objectId: string;
  points: { x: number; y: number; z: number; t: number }[];
  lifted: boolean;
  maxHeight: number;
  maxDistance: number;
}

/**
 * 松散物 6 自由度简化(质点):
 *  气动力 F = 0.5 ρ Cd A |Vrel| Vrel,超过临界风速起跳;
 *  重力 + 地面碰撞(恢复系数 0.35,摩擦 0.6)
 */
export function simulateDebris(
  object: { id: string; x: number; y: number; mass: number; area: number; cd: number; liftThreshold: number },
  input: FieldInput,
  opts: { durationSec?: number; dt?: number; gust: number } = { gust: 1 },
): DebrisTrace {
  const dt = opts.dt ?? 0.02;
  const duration = opts.durationSec ?? 12;
  const steps = Math.floor(duration / dt);
  let x = object.x;
  let y = object.y;
  let z = 0.05;
  let vx = 0;
  let vy = 0;
  let vz = 0;
  let lifted = false;
  let maxHeight = 0;
  let maxDistance = 0;
  const points: DebrisTrace['points'] = [{ x, y, z, t: 0 }];

  const k = (0.5 * AIR_DENSITY * object.cd * object.area) / object.mass;
  const g = 9.80665;

  for (let s = 1; s <= steps; s++) {
    const f = downwashField({ x, y, z: Math.max(z, 0.05) }, input);
    const windX = f.vx * opts.gust;
    const windY = f.vy * opts.gust;
    const windZ = f.vz * opts.gust;
    const localSpeed = Math.hypot(windX, windY, Math.max(windZ, 0));

    if (!lifted && localSpeed >= object.liftThreshold) lifted = true;

    const rx = windX - vx;
    const ry = windY - vy;
    const rz = windZ - vz;
    const rSpeed = Math.hypot(rx, ry, rz);

    const ax = k * rSpeed * rx;
    const ay = k * rSpeed * ry;
    const az = k * rSpeed * rz - g;

    vx += ax * dt;
    vy += ay * dt;
    vz += az * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;

    if (z <= 0.02) {
      z = 0.02;
      if (vz < 0) vz = -vz * 0.35;
      vx *= 0.6;
      vy *= 0.6;
    }
    maxHeight = Math.max(maxHeight, z);
    maxDistance = Math.max(maxDistance, Math.hypot(x - object.x, y - object.y));
    if (s % 3 === 0) points.push({ x, y, z, t: +(s * dt).toFixed(3) });
  }

  return {
    objectId: object.id,
    points,
    lifted,
    maxHeight: +maxHeight.toFixed(2),
    maxDistance: +maxDistance.toFixed(2),
  };
}

// ---------- 进近路径采样 ----------

export interface ApproachSample {
  x: number;
  y: number;
  z: number;
  distance: number;
  headWind: number;
}

/** 沿直线进近路径采样人体高度风速(直升机在路径点上时,其正下方附近地面的风) */
export function sampleApproach(
  azimuthDeg: number,
  _glideDeg: number,
  startDistance: number,
  startHeight: number,
  input: FieldInput,
  headHeight: number,
  gust: number,
  samples = 40,
): ApproachSample[] {
  const a = (azimuthDeg * Math.PI) / 180;
  const out: ApproachSample[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const dist = startDistance * (1 - t); // 从远到近
    // 直升机位置:直线下滑到悬停点 (0,0,h)
    const hx = Math.sin(a) * dist;
    const hy = Math.cos(a) * dist;
    const hz = input.h + (startHeight - input.h) * t;
    // 评估该位置下方地面人体高度风(用瞬时悬停场近似,移动项忽略)
    const localInput: FieldInput = { ...input, h: Math.max(hz, 0.2) };
    const gx = hx;
    const gy = hy;
    const w = headHeightWind(gx, gy, localInput, headHeight, gust);
    out.push({ x: gx, y: gy, z: headHeight, distance: +dist.toFixed(2), headWind: +w.toFixed(2) });
  }
  return out;
}

/** 与建筑块的最小净距(进近走廊上飞机到建筑) */
export function minBuildingClearance(
  azimuthDeg: number,
  _glideDeg: number,
  startDistance: number,
  startHeight: number,
  hoverH: number,
  buildings: Helipad['buildings'],
  pad: Helipad,
): number {
  const a = (azimuthDeg * Math.PI) / 180;
  let min = Infinity;
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const dist = startDistance * (1 - t);
    const hx = Math.sin(a) * dist;
    const hy = Math.cos(a) * dist;
    const hz = (pad.surface === 'rooftop' ? pad.buildingHeight : 0) + hoverH + (startHeight - hoverH) * t;
    for (const b of buildings) {
      const base = pad.surface === 'rooftop' ? pad.buildingHeight : 0;
      const top = base + b.height;
      const dx = Math.max(Math.abs(hx - b.x) - b.halfX, 0);
      const dy = Math.max(Math.abs(hy - b.y) - b.halfY, 0);
      const dz = Math.max(top - hz, 0);
      min = Math.min(min, Math.hypot(dx, dy, dz));
    }
  }
  return buildings.length === 0 ? Infinity : +min.toFixed(2);
}

export { SQRT2 };
