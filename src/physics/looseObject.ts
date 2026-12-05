// 松散物体（空调外机罩等）在壁面射流中的吹起/滑移/抛掷动力学
// 六自由度刚体简化为质点 + 翻转启动判据，固定步长积分

import { AIR_DENSITY, GRAVITY, MAX_TRAJECTORY_POINTS, SIM_DT } from './constants';
import type {
  LooseObject,
  LooseObjectCatalogItem,
  LooseObjectRuntime,
  TrajectoryPoint,
} from '../core/types';
import { windAt, type FlowParams } from './downwash';

/** 静止摩擦系数（混凝土屋面常见值） */
const MU_STATIC = 0.55;
/** 滑动/滚动综合阻力系数 */
const MU_DYNAMIC = 0.35;
/** 空气时间占比阈值：受力面积按 Cd 全部计 */

export function createLooseRuntime(
  obj: LooseObject,
  catalog: LooseObjectCatalogItem,
): LooseObjectRuntime {
  return {
    obj,
    catalog,
    x: obj.x,
    y: obj.y,
    z: obj.z,
    vx: 0,
    vy: 0,
    vz: 0,
    airborne: false,
    trajectory: [{ t: 0, x: obj.x, y: obj.y, z: obj.z, vx: 0, vy: 0, vz: 0 }],
    maxSpeed: 0,
    maxHeight: obj.z,
  };
}

/**
 * 单个松散物体一步积分
 * 吹起判据：升力 > 重力，或 阻力矩 > 抗倾覆力矩（u>sqrt(2μg/(ρCdA/m)...)）
 */
export function stepLooseObject(
  rt: LooseObjectRuntime,
  p: FlowParams,
  t: number,
  dt = SIM_DT,
): void {
  const c = rt.catalog;
  const [wx, wy, wz] = windAt(p, rt.x, rt.y, rt.z + c.size * 0.5, t);
  const relx = wx - rt.vx;
  const rely = wy - rt.vy;
  const relz = wz - rt.vz;
  const relH = Math.hypot(relx, rely) || 1e-6;
  const q = 0.5 * AIR_DENSITY; // 动压系数（乘速度平方）

  const fDragH = q * c.cd * c.area * relH * relH; // 水平阻力
  const fLift = q * c.cl * c.area * relH * relH; // 升力（薄板上表面）
  const weight = c.mass * GRAVITY;

  if (!rt.airborne) {
    // ---- 地面接触阶段 ----
    const fx = (relx / relH) * fDragH;
    const fy = (rely / relH) * fDragH;
    const fHoriz = Math.hypot(fx, fy);
    const frictionMax = MU_STATIC * weight;

    // 吹起判据 1：直接升离
    const liftOff = fLift > weight * 0.95;
    // 吹起判据 2：倾覆（拖曳力作用点高度≈0.5 尺寸，重力恢复力臂≈0.5 尺寸）
    const overturn = fDragH * c.size * 0.5 > weight * c.size * 0.5 * 0.9;
    // 判据 3：水平拖曳超过静摩擦
    const sliding = fHoriz > frictionMax;

    if (liftOff || overturn) {
      rt.airborne = true;
      rt.vz += Math.max(0, (fLift - weight) / c.mass) * dt + 0.5; // 倾覆给予初始向上速度
    } else if (sliding) {
      const net = fHoriz - MU_DYNAMIC * weight;
      const a = Math.max(0, net) / c.mass;
      rt.vx += (fx / fHoriz) * a * dt;
      rt.vy += (fy / fHoriz) * a * dt;
    } else {
      rt.vx *= 0.8;
      rt.vy *= 0.8;
    }
  }

  if (rt.airborne) {
    // ---- 空中阶段：阻力 + 升力 + 重力 ----
    const fdx = q * c.cd * c.area * relH * relx;
    const fdy = q * c.cd * c.area * relH * rely;
    const fdz = q * c.cd * c.area * Math.abs(relz) * relz;
    rt.vx += (fdx / c.mass) * dt;
    rt.vy += (fdy / c.mass) * dt;
    rt.vz += ((fLift * 0.5 + fdz) / c.mass - GRAVITY) * dt;
  }

  // 半隐式欧拉积分
  rt.x += rt.vx * dt;
  rt.y += rt.vy * dt;
  rt.z += rt.vz * dt;

  // 落地
  if (rt.airborne && rt.z <= rt.obj.z) {
    rt.z = rt.obj.z;
    if (rt.vz < -1.2) {
      // 硬碰撞弹跳（恢复系数 0.3）
      rt.vz = -rt.vz * 0.3;
      rt.vx *= 0.6;
      rt.vy *= 0.6;
    } else {
      rt.airborne = false;
      rt.vz = 0;
    }
  }

  const speed = Math.hypot(rt.vx, rt.vy, rt.vz);
  rt.maxSpeed = Math.max(rt.maxSpeed, speed);
  rt.maxHeight = Math.max(rt.maxHeight, rt.z);

  const point: TrajectoryPoint = {
    t,
    x: rt.x,
    y: rt.y,
    z: rt.z,
    vx: rt.vx,
    vy: rt.vy,
    vz: rt.vz,
  };
  rt.trajectory.push(point);
  if (rt.trajectory.length > MAX_TRAJECTORY_POINTS) {
    rt.trajectory.splice(1, rt.trajectory.length - MAX_TRAJECTORY_POINTS);
  }
}

/** 物体离地判据（报告用，静态阈值估算）：临界吹起风速 */
export function criticalLiftWind(c: LooseObjectCatalogItem): number {
  const weight = c.mass * GRAVITY;
  // 升力判据 u = sqrt(2mg / (ρ Cl A))
  const byLift = Math.sqrt((2 * weight) / (AIR_DENSITY * c.cl * c.area));
  // 倾覆/滑动判据 u = sqrt(2 μ m g / (ρ Cd A))
  const byDrag = Math.sqrt((2 * MU_STATIC * weight) / (AIR_DENSITY * c.cd * c.area));
  return Math.min(byLift, byDrag);
}

/** 默认松散物体目录（空调外机罩即题述场景） */
export const LOOSE_OBJECT_CATALOG: LooseObjectCatalogItem[] = [
  { type: 'ac-cover', label: '空调外机罩（薄金属板）', mass: 3.5, area: 0.55, cd: 1.2, cl: 1.1, size: 0.9 },
  { type: 'trash-bin', label: '塑料垃圾桶 240L', mass: 11, area: 0.42, cd: 1.15, cl: 0.25, size: 1.05 },
  { type: 'sign-board', label: '临时指示标牌', mass: 2.2, area: 0.36, cd: 1.3, cl: 0.9, size: 0.75 },
  { type: 'plywood', label: '胶合板 1.2×2.4m', mass: 14, area: 2.88, cd: 1.2, cl: 1.0, size: 2.4 },
  { type: 'toolbox', label: '工具箱', mass: 8, area: 0.18, cd: 1.0, cl: 0.15, size: 0.5 },
  { type: 'cone', label: '橡胶路锥', mass: 2.5, area: 0.09, cd: 1.1, cl: 0.2, size: 0.7 },
];
