// 内置测试场景：3 个停机坪、3 种机型、建筑/行人区/松散物/进近路线
// 首次启动写入 IndexedDB

import { db, uid } from './db';
import type {
  Aircraft,
  ApproachRoute,
  Building,
  Helipad,
  LooseObject,
  PedestrianZone,
} from './types';

export interface SeedBundle {
  aircraft: Aircraft[];
  helipads: Helipad[];
  buildings: Building[];
  pedestrianZones: PedestrianZone[];
  looseObjects: LooseObject[];
  routes: ApproachRoute[];
}

export function buildSeedData(): SeedBundle {
  const now = Date.now();
  const aircraft: Aircraft[] = [
    {
      id: 'ac-aw139',
      name: '莱昂纳多 AW139（中型双发）',
      rotorDiameter: 16.6,
      mtow: 6400,
      rotorRpm: 312,
      note: '医疗救援主力机型，五叶主旋翼',
      createdAt: now,
    },
    {
      id: 'ac-h135',
      name: '空客 H135/EC135（轻型双发）',
      rotorDiameter: 10.2,
      mtow: 2980,
      rotorRpm: 396,
      note: '涵道尾桨，城市医院常用',
      createdAt: now,
    },
    {
      id: 'ac-z9',
      name: '直-9 系列（4 吨级）',
      rotorDiameter: 11.94,
      mtow: 4100,
      rotorRpm: 347,
      note: '四叶旋翼，通用/救援构型',
      createdAt: now,
    },
  ];

  const helipads: Helipad[] = [
    {
      id: 'pad-hospital-roof',
      name: '市中心医院 门诊楼屋顶停机坪',
      type: 'rooftop',
      x: 0,
      y: 0,
      z: 45,
      radius: 11,
      roofHalfX: 22,
      roofHalfY: 16,
      approachBearing: 180,
      note: '题述场景：周边有行人通道与空调外机',
      createdAt: now,
    },
    {
      id: 'pad-ground-ems',
      name: '急救中心 地面停机坪',
      type: 'ground',
      x: 0,
      y: 0,
      z: 0,
      radius: 14,
      roofHalfX: 0,
      roofHalfY: 0,
      approachBearing: 90,
      note: '开阔地面，停车场相邻',
      createdAt: now,
    },
    {
      id: 'pad-clinic-roof',
      name: '社区医院 小院楼顶停机坪',
      type: 'rooftop',
      x: 0,
      y: 0,
      z: 21,
      radius: 8,
      roofHalfX: 12,
      roofHalfY: 10,
      approachBearing: 45,
      note: '屋面狭窄，下洗易溢出至街巷',
      createdAt: now,
    },
  ];

  // ===== 场景一：医院楼顶（屋面标高 45m） =====
  const buildings: Building[] = [
    // 屋面附属设备房与相邻建筑
    { id: uid('b'), name: '屋面电梯机房', x: -15, y: -9, z: 45, halfX: 4, halfY: 3.5, height: 4 },
    { id: uid('b'), name: '相邻住院楼（58m）', x: -34, y: 4, z: 0, halfX: 12, halfY: 14, height: 58 },
    { id: uid('b'), name: '门急诊裙楼（12m）', x: 26, y: -18, z: 0, halfX: 14, halfY: 10, height: 12 },
    // 地面坪场景建筑
    { id: uid('b'), name: '急救中心主楼', x: -30, y: 18, z: 0, halfX: 12, halfY: 9, height: 18 },
    { id: uid('b'), name: '停车管理亭', x: 22, y: 20, z: 0, halfX: 3, halfY: 2.5, height: 3.5 },
    // 小院场景
    { id: uid('b'), name: '社区医院楼体', x: -9, y: -8, z: 0, halfX: 6, halfY: 5, height: 24 },
    { id: uid('b'), name: '沿街商铺（7m）', x: 14, y: 6, z: 0, halfX: 6, halfY: 4, height: 7 },
  ];

  const pedestrianZones: PedestrianZone[] = [
    // 场景一：屋面行人通道 + 地面广场（溢出气流影响）
    { id: uid('pz'), name: '屋面人员集结点', x: 12, y: 8, radius: 3, z: 45 },
    { id: uid('pz'), name: '门诊前广场（地面）', x: 18, y: -26, radius: 8, z: 0 },
    { id: uid('pz'), name: '住院楼连廊入口', x: -20, y: 10, radius: 4, z: 45 },
    // 场景二
    { id: uid('pz'), name: '担架等候区', x: 10, y: 14, radius: 4, z: 0 },
    { id: uid('pz'), name: '停车场行人道', x: 18, y: -12, radius: 5, z: 0 },
    // 场景三
    { id: uid('pz'), name: '街巷行人区', x: 9, y: -12, radius: 4, z: 0 },
  ];

  const looseObjects: LooseObject[] = [
    // 题述：空调外机罩紧邻坪边
    { id: uid('lo'), catalogType: 'ac-cover', x: 9.5, y: -7, z: 45 },
    { id: uid('lo'), catalogType: 'ac-cover', x: 12.5, y: -6, z: 45 },
    { id: uid('lo'), catalogType: 'trash-bin', x: 14, y: 9, z: 45 },
    { id: uid('lo'), catalogType: 'sign-board', x: -8, y: 10, z: 45 },
    // 地面坪
    { id: uid('lo'), catalogType: 'cone', x: 12, y: -8, z: 0 },
    { id: uid('lo'), catalogType: 'plywood', x: -14, y: -14, z: 0 },
    { id: uid('lo'), catalogType: 'trash-bin', x: 16, y: 10, z: 0 },
    // 小院
    { id: uid('lo'), catalogType: 'ac-cover', x: 6.5, y: -4, z: 21 },
    { id: uid('lo'), catalogType: 'toolbox', x: -5, y: 5, z: 21 },
  ];

  const routes: ApproachRoute[] = [
    {
      id: 'route-south',
      name: '正南进近（无障碍扇形方向）',
      bearingDeg: 180,
      startDistance: 250,
      glideAngleDeg: 8,
      hoverHeight: 12,
    },
    {
      id: 'route-east',
      name: '正东进近（裙楼侧）',
      bearingDeg: 90,
      startDistance: 250,
      glideAngleDeg: 8,
      hoverHeight: 12,
    },
    {
      id: 'route-north',
      name: '正北进近（住院楼侧，不利方向）',
      bearingDeg: 0,
      startDistance: 250,
      glideAngleDeg: 10,
      hoverHeight: 12,
    },
    {
      id: 'route-nw',
      name: '西北进近（跨街区）',
      bearingDeg: 315,
      startDistance: 200,
      glideAngleDeg: 9,
      hoverHeight: 10,
    },
  ];

  return { aircraft, helipads, buildings, pedestrianZones, looseObjects, routes };
}

/** 仅在库为空时写入种子数据 */
export async function ensureSeedData(): Promise<boolean> {
  const existing = await db.getAll<Aircraft>('aircraft');
  if (existing.length > 0) return false;
  const seed = buildSeedData();
  await db.bulkPut('aircraft', seed.aircraft);
  await db.bulkPut('helipads', seed.helipads);
  await db.bulkPut('buildings', seed.buildings);
  await db.bulkPut('pedestrianZones', seed.pedestrianZones);
  await db.bulkPut('looseObjects', seed.looseObjects);
  await db.bulkPut('routes', seed.routes);
  return true;
}
