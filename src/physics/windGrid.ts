// 行人高度风网格采样、行人区超限判定、进近方向对比与安全距离计算

import { PEDESTRIAN_HEIGHT } from './constants';
import { scanGroundMaxWind, windAt, type FlowParams } from './downwash';
import type {
  ApproachMetric,
  ApproachRoute,
  Building,
  PedestrianZone,
  WindGrid,
} from '../core/types';

export interface GridOptions {
  /** 网格覆盖半径（倍旋翼半径） */
  extentR: number;
  /** 格网边长 m */
  cell: number;
  probeHeight: number;
}

/** 采样行人高度平面的风速网格（叠加 2D 热力图用） */
export function sampleWindGrid(
  p: FlowParams,
  opts: GridOptions,
  buildings: Building[] = [],
  t = 0,
): WindGrid {
  const extent = opts.extentR * p.R;
  const nx = Math.max(8, Math.ceil((2 * extent) / opts.cell));
  const ny = nx;
  const cell = (2 * extent) / nx;
  const speeds = new Float32Array(nx * ny);
  const vectors = new Float32Array(nx * ny * 2);
  let maxSpeed = 0;
  let maxCellIndex = 0;

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = p.rotorX - extent + (i + 0.5) * cell;
      const y = p.rotorY - extent + (j + 0.5) * cell;
      const idx = j * nx + i;
      // 建筑内部无风（绕流简化为零，工程评估偏保守由建筑外网格承担）
      if (insideBuilding(x, y, p.surfaceZ + opts.probeHeight, buildings)) {
        continue;
      }
      const [vx, vy] = windAt(p, x, y, p.surfaceZ + opts.probeHeight, t);
      const s = Math.hypot(vx, vy);
      speeds[idx] = s;
      vectors[idx * 2] = vx;
      vectors[idx * 2 + 1] = vy;
      if (s > maxSpeed) {
        maxSpeed = s;
        maxCellIndex = idx;
      }
    }
  }
  return {
    originX: p.rotorX - extent,
    originY: p.rotorY - extent,
    z: p.surfaceZ + opts.probeHeight,
    cell,
    nx,
    ny,
    speeds,
    vectors,
    maxSpeed,
    maxCellIndex,
  };
}

function insideBuilding(x: number, y: number, z: number, buildings: Building[]): boolean {
  for (const b of buildings) {
    if (
      Math.abs(x - b.x) <= b.halfX &&
      Math.abs(y - b.y) <= b.halfY &&
      z >= b.z &&
      z <= b.z + b.height
    ) {
      return true;
    }
  }
  return false;
}

/** 行人区评估：区域内多点采样取最大风速 */
export function assessPedestrianZone(
  p: FlowParams,
  zone: PedestrianZone,
  threshold: number,
  buildings: Building[] = [],
): { maxWind: number; exceeded: boolean; samples: number } {
  const step = Math.max(1, zone.radius * 0.5);
  let maxWind = 0;
  let samples = 0;
  for (let dx = -zone.radius; dx <= zone.radius + 1e-6; dx += step) {
    for (let dy = -zone.radius; dy <= zone.radius + 1e-6; dy += step) {
      if (dx * dx + dy * dy > zone.radius * zone.radius) continue;
      const x = zone.x + dx;
      const y = zone.y + dy;
      if (insideBuilding(x, y, zone.z + PEDESTRIAN_HEIGHT, buildings)) continue;
      const [vx, vy] = windAt(p, x, y, zone.z + PEDESTRIAN_HEIGHT, 0);
      maxWind = Math.max(maxWind, Math.hypot(vx, vy));
      samples++;
    }
  }
  return { maxWind, exceeded: maxWind > threshold, samples };
}

/**
 * 进近路线评估：沿进近-下滑路径取若干悬停位置，
 * 统计行人区与地面最大风速（飞行员视角：进近全段最坏情况）
 */
export function assessRoute(
  route: ApproachRoute,
  buildParams: (h: number) => FlowParams,
  zones: PedestrianZone[],
  threshold: number,
  buildings: Building[],
  stations = 8,
): ApproachMetric {
  let pedMaxWind = 0;
  let groundMaxWind = 0;
  let exceedCount = 0;

  for (let k = 0; k <= stations; k++) {
    const u = k / stations;
    // 从远端下滑到悬停点（近似：高度线性，水平距离线性）
    const h = route.hoverHeight + u * (route.startDistance * Math.tan(
      (route.glideAngleDeg * Math.PI) / 180,
    ));
    const fp = buildParams(h);
    // 沿进近方位平移旋翼位置（简化：流场参数构造时已按坪心，这里用高度变化主导）
    const scan = scanGroundMaxWind(fp, PEDESTRIAN_HEIGHT);
    groundMaxWind = Math.max(groundMaxWind, scan.maxSpeed);
    for (const zone of zones) {
      const r = assessPedestrianZone(fp, zone, threshold, buildings);
      pedMaxWind = Math.max(pedMaxWind, r.maxWind);
      if (r.exceeded) exceedCount++;
    }
  }

  const riskScore = Math.min(
    100,
    Math.round(
      (groundMaxWind / 25) * 45 +
      (pedMaxWind / threshold) * 40 +
      (exceedCount / Math.max(1, zones.length * (stations + 1))) * 15,
    ),
  );

  return { route, pedMaxWind, groundMaxWind, exceedCount, riskScore };
}

/**
 * 推荐安全距离：风速低于阈值的最小半径
 * 在 8 个方位分别求，取最保守值（环境风/建筑导致各向不同）
 */
export function recommendedSafetyRadius(
  p: FlowParams,
  threshold: number,
  buildings: Building[] = [],
): { radius: number; perBearing: number[] } {
  const perBearing: number[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI;
    let rSafe = 6 * p.R;
    for (let r = 0.2 * p.R; r <= 6 * p.R; r += 0.1 * p.R) {
      const x = p.rotorX + r * Math.cos(a);
      const y = p.rotorY + r * Math.sin(a);
      if (insideBuilding(x, y, p.surfaceZ + PEDESTRIAN_HEIGHT, buildings)) continue;
      const [vx, vy] = windAt(p, x, y, p.surfaceZ + PEDESTRIAN_HEIGHT, 0);
      if (Math.hypot(vx, vy) <= threshold) {
        rSafe = r;
        break;
      }
    }
    perBearing.push(rSafe);
  }
  return { radius: Math.max(...perBearing), perBearing };
}

/** 蒲福风级映射（报告文本用） */
export function beaufort(speed: number): { level: number; label: string } {
  const table: Array<[number, string]> = [
    [0.3, '0 级 无风'], [1.6, '1 级 软风'], [3.4, '2 级 轻风'], [5.5, '3 级 微风'],
    [8.0, '4 级 和风'], [10.8, '5 级 清风'], [13.9, '6 级 强风'], [17.2, '7 级 疾风'],
    [20.8, '8 级 大风'], [24.5, '9 级 烈风'], [28.5, '10 级 狂风'], [32.7, '11 级 暴风'],
  ];
  for (const [limit, label] of table) {
    if (speed <= limit) return { level: table.indexOf([limit, label]), label };
  }
  return { level: 12, label: '12 级 飓风' };
}

/** 停机坪相对网格辅助：把世界坐标转成网格索引 */
export function worldToGrid(grid: WindGrid, x: number, y: number): { i: number; j: number } {
  return {
    i: Math.floor((x - grid.originX) / grid.cell),
    j: Math.floor((y - grid.originY) / grid.cell),
  };
}
