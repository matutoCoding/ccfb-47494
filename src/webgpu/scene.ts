// 场景视觉拼装:把领域实体转成可绘制几何
import type { Helipad, HelicopterType, SimulationConfig } from '../types';
import { boxGeometry, discGeometry, ringGeometry, type Geometry } from './geometry';

export interface SceneBuildResult {
  /** 不透明网格: name -> geo,附带颜色与高度语义 */
  solids: { name: string; geo: Geometry; color: [number, number, number, number] }[];
  /** 坪面高度 */
  padTop: number;
}

export function buildPadScene(pad: Helipad): SceneBuildResult {
  const padTop = pad.surface === 'rooftop' ? pad.buildingHeight : 0;
  const solids: SceneBuildResult['solids'] = [];

  if (pad.surface === 'rooftop') {
    // 主楼体(从地面到楼顶),宽 2.4 倍坪半径
    const w = pad.radius * 2.6;
    solids.push({
      name: 'mainBuilding',
      geo: boxGeometry(w, w, pad.buildingHeight, [0, 0, pad.buildingHeight / 2]),
      color: [0.55, 0.58, 0.64, 1],
    });
    // 女儿墙(4 条矮墙)
    const ph = pad.parapetHeight;
    const r = pad.radius;
    const t = 0.4;
    solids.push({ name: 'parapetN', geo: boxGeometry(r * 2 + t, t, ph, [0, r, padTop + ph / 2]), color: [0.7, 0.72, 0.76, 1] });
    solids.push({ name: 'parapetS', geo: boxGeometry(r * 2 + t, t, ph, [0, -r, padTop + ph / 2]), color: [0.7, 0.72, 0.76, 1] });
    solids.push({ name: 'parapetE', geo: boxGeometry(t, r * 2 + t, ph, [r, 0, padTop + ph / 2]), color: [0.7, 0.72, 0.76, 1] });
    solids.push({ name: 'parapetW', geo: boxGeometry(t, r * 2 + t, ph, [-r, 0, padTop + ph / 2]), color: [0.7, 0.72, 0.76, 1] });
  } else {
    // 地面坪:硬化场地圆盘略高于地面
    solids.push({
      name: 'groundSlab',
      geo: discGeometry(pad.radius * 1.25, 0.02, 72),
      color: [0.42, 0.44, 0.47, 1],
    });
  }

  // 坪面与标志圈
  solids.push({ name: 'padDisc', geo: discGeometry(pad.radius, padTop + 0.05, 72), color: [0.32, 0.34, 0.38, 1] });
  solids.push({ name: 'padRing', geo: ringGeometry(pad.radius * 0.92, padTop + 0.09, 96, 0.22), color: [0.95, 0.95, 0.9, 1] });
  solids.push({ name: 'padRingInner', geo: ringGeometry(pad.radius * 0.45, padTop + 0.095, 96, 0.12), color: [0.95, 0.95, 0.9, 0.95] });

  // 周边建筑
  pad.buildings.forEach((b) => {
    const base = pad.surface === 'rooftop' ? padTop : 0;
    // 负高度表示低于坪面的相邻楼(楼顶坪场景)
    const h = Math.abs(b.height);
    const centerZ = b.height < 0 ? base + b.height + h / 2 : base + h / 2;
    solids.push({
      name: `building_${b.id}`,
      geo: boxGeometry(b.halfX * 2, b.halfY * 2, h, [b.x, b.y, centerZ]),
      color: b.height < 0 ? [0.48, 0.52, 0.6, 1] : [0.62, 0.58, 0.52, 1],
    });
  });

  return { solids, padTop };
}

/** 直升机机体(低多边形 primitives) */
export function buildHelicopterMeshes(heli: HelicopterType) {
  const L = heli.fuselageLength;
  const W = heli.fuselageWidth;
  const H = heli.fuselageHeight;
  const solids: { name: string; geo: Geometry; color: [number, number, number, number] }[] = [];
  // 机身(沿 y 轴)
  solids.push({ name: 'fuselage', geo: boxGeometry(W, L * 0.62, H, [0, -L * 0.06, 0]), color: [0.9, 0.92, 0.95, 1] });
  // 机头
  solids.push({ name: 'nose', geo: boxGeometry(W * 0.8, L * 0.18, H * 0.85, [0, L * 0.34, -H * 0.05]), color: [0.85, 0.2, 0.18, 1] });
  // 尾梁
  solids.push({ name: 'tailBoom', geo: boxGeometry(W * 0.28, L * 0.42, H * 0.32, [0, -L * 0.5, H * 0.18]), color: [0.9, 0.92, 0.95, 1] });
  // 垂尾
  solids.push({ name: 'fin', geo: boxGeometry(W * 0.16, L * 0.05, H * 0.9, [0, -L * 0.68, H * 0.55]), color: [0.85, 0.2, 0.18, 1] });
  // 滑橇
  solids.push({ name: 'skidL', geo: boxGeometry(0.12, L * 0.5, 0.1, [-W * 0.7, -L * 0.05, -H * 0.62]), color: [0.2, 0.2, 0.22, 1] });
  solids.push({ name: 'skidR', geo: boxGeometry(0.12, L * 0.5, 0.1, [W * 0.7, -L * 0.05, -H * 0.62]), color: [0.2, 0.2, 0.22, 1] });
  // 旋翼桨毂
  solids.push({ name: 'hub', geo: discGeometry(0.35, 0.05, 20), color: [0.25, 0.25, 0.28, 1] });
  return solids;
}

/** 旋翼叶片几何(动画旋转用,单独一个 mesh) */
export function buildRotorBlades(heli: HelicopterType): Geometry {
  const R = heli.rotorDiameter / 2;
  const chord = 0.32;
  // 十字两片桨叶(4 叶时视觉上仍是圆盘感,靠旋转)
  return boxGeometry(R * 2, chord, 0.05, [0, 0, 0]);
}

/** 进近路径折线点(世界坐标) */
export function approachPathPoints(cfg: SimulationConfig, padTop: number): { x: number; y: number; z: number }[] {
  const a = (cfg.approach.azimuthDeg * Math.PI) / 180;
  const pts: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const dist = cfg.approach.startDistance * (1 - t);
    const z = padTop + cfg.hoverHeight + (cfg.approach.startHeight - cfg.hoverHeight) * t;
    pts.push({ x: Math.sin(a) * dist, y: Math.cos(a) * dist, z });
  }
  return pts;
}
