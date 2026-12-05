// 旋翼下洗 / 地面效应 / 壁面射流解析模型 —— TypeScript 参考实现
// WGSL 着色器 (src/gpu/shaders.ts) 必须与本文件公式保持逐项一致，
// 由 tools/validate-physics.ts 做数值一致性校验。

import {
  AIR_DENSITY,
  ENTRAINMENT_K,
  GE_COEFF,
  JET_DEVELOP_C,
  R_PEAK_K,
  R_PEAK_MIN_R,
  SPILL_DECAY_R,
  SPILL_KEEP,
  SPREAD_COEFF,
  SPREAD_START,
  WAKE_ACCEL_LEN_R,
  WAKE_CONTRACT_LEN_R,
  WAKE_CONTRACT_R,
  WAKE_EDGE_SMOOTH_R,
  WALL_JET_CJ,
  DELTA_RPEAK,
  DELTA_MIN_R,
} from './constants';
import type { Aircraft, Helipad } from '../core/types';

/** 一次仿真中不变的流场参数 */
export interface FlowParams {
  R: number;
  viOge: number;
  viH: number;
  h: number;
  rotorX: number;
  rotorY: number;
  rotorZ: number;
  /** 屋面标高（楼顶坪）或地面 0 */
  surfaceZ: number;
  /** 0 表示无限地面（地面坪） */
  roofHalfX: number;
  roofHalfY: number;
  windSpeed: number;
  /** 风向（来流方位）弧度，北=0 顺时针 */
  windBearingRad: number;
  turbulence: number;
}

/** 悬停诱导速度（动量理论，OGE）：vi = sqrt(W / (2ρA)) */
export function inducedVelocityOGE(mtow: number, rotorDiameter: number): number {
  const R = rotorDiameter / 2;
  const area = Math.PI * R * R;
  return Math.sqrt((mtow * 9.80665) / (2 * AIR_DENSITY * area));
}

/**
 * Cheeseman-Bennett 地面效应：旋翼处诱导速度随离地高度的修正
 * vi(h)/vi(∞) = 1 / sqrt(1 + (R/(4h))²)
 * h→0 时 vi→0（推力由地面气垫承担），h>2R 时趋近 OGE
 */
export function groundEffectFactor(h: number, R: number): number {
  const x = R / Math.max(h, 0.05 * R);
  return 1 / Math.sqrt(1 + GE_COEFF * GE_COEFF * x * x);
}

/** 射流发展函数 d(x)=x/sqrt(x²+c²)，x=h/R */
export function jetDevelopFactor(h: number, R: number): number {
  const x = h / R;
  return x / Math.sqrt(x * x + JET_DEVELOP_C * JET_DEVELOP_C);
}

/** 远场扩散因子：h/R 超过 SPREAD_START 后峰值缓降 */
export function spreadFactor(h: number, R: number): number {
  const x = h / R;
  if (x <= SPREAD_START) return 1;
  return 1 / (1 + SPREAD_COEFF * (x - SPREAD_START));
}

/**
 * 地面壁面射流峰值速度 U0（行人高度处的可测最大风速量级）
 * U0 = Cj · 2·vi(h) · d(h/R) · spread(h/R)
 *  - 2vi：尾迹远场极限（动量理论）
 *  - d：极低高度射流尚未发展
 *  - spread：高高度动量扩散
 */
export function wallJetPeak(viH: number, h: number, R: number): number {
  return WALL_JET_CJ * 2 * viH * jetDevelopFactor(h, R) * spreadFactor(h, R);
}

/** 壁面射流峰值半径 */
export function peakRadius(h: number, R: number): number {
  return Math.max(R_PEAK_MIN_R * R, R_PEAK_K * h);
}

/** 壁面射流厚度 δ(r) */
export function jetDelta(r: number, rPeak: number, R: number): number {
  return Math.max(DELTA_MIN_R * R, DELTA_RPEAK * rPeak * (0.5 + 0.5 * (r / rPeak)));
}

/** 由机型+停机坪+悬停高度构造流场参数 */
export function buildFlowParams(
  ac: Aircraft,
  pad: Helipad,
  h: number,
  windSpeed: number,
  windBearingDeg: number,
  turbulence: number,
): FlowParams {
  const R = ac.rotorDiameter / 2;
  const viOge = inducedVelocityOGE(ac.mtow, ac.rotorDiameter);
  const viH = viOge * groundEffectFactor(h, R);
  const infinite = pad.type === 'ground';
  return {
    R,
    viOge,
    viH,
    h,
    rotorX: pad.x,
    rotorY: pad.y,
    rotorZ: pad.z + h,
    surfaceZ: pad.z,
    roofHalfX: infinite ? 0 : pad.roofHalfX,
    roofHalfY: infinite ? 0 : pad.roofHalfY,
    windSpeed,
    windBearingRad: (windBearingDeg * Math.PI) / 180,
    turbulence,
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** 确定性湍流脉动（TS 参考用；GPU 用 hash 噪声，统计特性一致即可） */
function gust(p: FlowParams, x: number, y: number, z: number, t: number): number {
  const s = 1 / Math.max(p.R, 1);
  return (
    Math.sin(x * 1.7 * s + t * 3.1) *
    Math.cos(y * 2.3 * s - t * 2.3) *
    Math.sin(z * 1.3 * s + t * 1.7)
  );
}

/**
 * 任意点的风速向量 [vx, vy, vz]（m/s，世界坐标系：x 东，y 北，z 上）
 * 组成：旋翼尾迹柱（下洗）+ 地面壁面射流（径向出流）+ 环境风 + 湍流
 */
export function windAt(
  p: FlowParams,
  x: number,
  y: number,
  z: number,
  t = 0,
): [number, number, number] {
  const dx = x - p.rotorX;
  const dy = y - p.rotorY;
  const r = Math.hypot(dx, dy);
  const R = p.R;

  // ---- 1. 旋翼下方收缩尾迹柱（下洗） ----
  let vx = 0;
  let vy = 0;
  let vz = 0;
  const below = p.rotorZ - z; // 旋翼盘下方距离（正）
  if (below > 0 && z > p.surfaceZ * 0 + p.surfaceZ - 0.01) {
    const s = Math.min(below, 2.5 * R);
    const rWake =
      R * (WAKE_CONTRACT_R + (1 - WAKE_CONTRACT_R) * Math.exp(-s / (WAKE_CONTRACT_LEN_R * R)));
    const wSpeed =
      2 * p.viH - p.viH * Math.exp(-s / (WAKE_ACCEL_LEN_R * R));
    // 柱内 1 → 边缘平滑 → 柱外引射
    const edge = rWake + WAKE_EDGE_SMOOTH_R * R;
    const coreFactor = 1 - smoothstep(rWake, edge, r);
    const entrainFactor =
      ENTRAINMENT_K * p.viOge * Math.exp(-Math.max(0, r - rWake) / (0.5 * R));
    // 近地面关闭下洗（壁面射流接管），用 δ 做平滑交换
    const rPeak = peakRadius(p.h, R);
    const delta = jetDelta(Math.max(r, 0.01), rPeak, R);
    const zeta = (z - p.surfaceZ) / delta;
    const colCut = 1 - Math.exp(-zeta * zeta);
    vz -= wSpeed * coreFactor * colCut;
    // 柱外空气被引射向内向下
    if (r > rWake && r > 1e-3) {
      const pull = entrainFactor * colCut;
      vx -= (dx / r) * pull;
      vy -= (dy / r) * pull;
      vz -= 0.35 * pull;
    }
  }

  // ---- 2. 地面壁面射流（径向 outwash） ----
  const U0 = wallJetPeak(p.viH, p.h, R);
  const rPeak = peakRadius(p.h, R);
  // 楼顶坪：屋面外的溢出气流落到地面，幅值保留 SPILL_KEEP 并指数衰减
  let localGround = p.surfaceZ;
  let amp = U0;
  if (p.roofHalfX > 0) {
    const ox = Math.max(0, Math.abs(dx) - p.roofHalfX);
    const oy = Math.max(0, Math.abs(dy) - p.roofHalfY);
    const beyond = Math.hypot(ox, oy);
    if (beyond > 0) {
      localGround = 0;
      amp = U0 * SPILL_KEEP * Math.exp(-beyond / (SPILL_DECAY_R * R));
    }
  }
  if (r > 1e-3 && z >= localGround - 0.01) {
    const delta = jetDelta(r, rPeak, R);
    const zeta = (z - localGround) / delta;
    const vertProfile = Math.exp(-(zeta * zeta));
    // 径向剖面：r<rPeak 线性增长（驻点区），峰后高斯衰减
    let radial: number;
    if (r <= rPeak) {
      radial = 0.35 + 0.65 * (r / rPeak);
    } else {
      const q = (r - rPeak) / rPeak;
      radial = Math.exp(-0.5 * q * q);
    }
    const u = amp * radial * vertProfile;
    vx += (dx / r) * u;
    vy += (dy / r) * u;
  }

  // ---- 3. 环境风（来流方位 → 速度向量） ----
  if (p.windSpeed > 0) {
    vx += -p.windSpeed * Math.sin(p.windBearingRad);
    vy += -p.windSpeed * Math.cos(p.windBearingRad);
  }

  // ---- 4. 湍流脉动 ----
  if (p.turbulence > 0) {
    const g = p.turbulence * p.viOge * 0.25;
    vx += g * gust(p, x, y, z, t);
    vy += g * gust(p, x + 11.3, y - 7.1, z + 3.7, t * 1.13);
    vz += g * 0.6 * gust(p, x - 5.9, y + 8.2, z + 13.1, t * 0.91);
  }

  return [vx, vy, vz];
}

/** 地面（行人高度）最大风速扫描，返回 {maxSpeed, radius} */
export function scanGroundMaxWind(
  p: FlowParams,
  probeHeight: number,
  maxR = 6,
): { maxSpeed: number; radius: number } {
  let maxSpeed = 0;
  let radius = 0;
  const step = p.R * 0.05;
  for (let r = 0.1 * p.R; r <= maxR * p.R; r += step) {
    // 取 8 个方位最大值（环境风下各向不同）
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 2 * Math.PI;
      const x = p.rotorX + r * Math.cos(a);
      const y = p.rotorY + r * Math.sin(a);
      const [vx, vy] = windAt(p, x, y, p.surfaceZ + probeHeight, 0);
      const s = Math.hypot(vx, vy);
      if (s > maxSpeed) {
        maxSpeed = s;
        radius = r;
      }
    }
  }
  return { maxSpeed, radius };
}

/** 高度敏感性曲线：不同悬停高度下的地面最大风速（用于校验物理合理性） */
export function heightSensitivityCurve(
  ac: Aircraft,
  pad: Helipad,
  heights: number[],
  probeHeight: number,
): Array<{ h: number; maxWind: number; radius: number; viH: number }> {
  return heights.map((h) => {
    const fp = buildFlowParams(ac, pad, h, 0, 0, 0);
    const scan = scanGroundMaxWind(fp, probeHeight);
    return { h, maxWind: scan.maxSpeed, radius: scan.radius, viH: fp.viH };
  });
}
