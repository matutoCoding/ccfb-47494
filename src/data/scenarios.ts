import type { BuildingSpec, HelicopterSpec, LooseObjectSpec, PadSpec, PedestrianZone, SiteSpec } from './types';

/** Aircraft fleet — diameters and masses from public type data sheets. */
export const HELICOPTERS: HelicopterSpec[] = [
  {
    id: 'aw139',
    name: 'AW139',
    manufacturer: 'Leonardo',
    rotorDiameter: 13.8,
    mtom: 6800,
    blades: 5,
    note: '中型双发，医院转运主力',
    color: '#f2a33c',
  },
  {
    id: 'h145',
    name: 'H145 / EC145',
    manufacturer: 'Airbus',
    rotorDiameter: 11.0,
    mtom: 3800,
    blades: 4,
    note: '轻型双发，短程医疗',
    color: '#5fb3f3',
  },
  {
    id: 'aw169',
    name: 'AW169',
    manufacturer: 'Leonardo',
    rotorDiameter: 12.1,
    mtom: 4800,
    blades: 5,
    note: '中型，海上/城市混合',
    color: '#7fd1a6',
  },
  {
    id: 's92',
    name: 'Sikorsky S-92',
    manufacturer: 'Sikorsky',
    rotorDiameter: 17.2,
    mtom: 12565,
    blades: 4,
    note: '重型，海上石油',
    color: '#c8a2e8',
  },
  {
    id: 'aw101',
    name: 'AW101',
    manufacturer: 'Leonardo',
    rotorDiameter: 18.6,
    mtom: 15600,
    blades: 5,
    note: '重型，搜救/军用',
    color: '#e88f8f',
  },
  {
    id: 'bell412',
    name: 'Bell 412',
    manufacturer: 'Bell',
    rotorDiameter: 14.0,
    mtom: 5398,
    blades: 4,
    note: '通用中型，训练常见',
    color: '#e8d28f',
  },
];

function box(
  id: string,
  name: string,
  x: number,
  y: number,
  w: number,
  d: number,
  h: number,
  carry = false,
): BuildingSpec {
  return { id, name, center: { x, y }, width: w, depth: d, height: h, carrier: carry };
}

function zone(id: string, name: string, x: number, y: number, r: number, occ: number): PedestrianZone {
  return { id, name, center: { x, y }, radius: r, occupancy: occ, flowPerHour: Math.round(occ * 7.5) };
}

function loose(
  id: string,
  name: string,
  kind: LooseObjectSpec['kind'],
  x: number,
  y: number,
  mass: number,
  area: number,
  friction: number,
  tethered = false,
): LooseObjectSpec {
  return { id, name, kind, position: { x, y }, mass, area, dragCoefficient: 1, friction, tethered };
}

/* ------------------------------------------------------------------ */
/* 1. 市立医院门诊楼顶停机坪（rooftop, 潮湿多雨, 空调外机阵列）           */
/* ------------------------------------------------------------------ */
const hospitalBuildings: BuildingSpec[] = [
  box('hq-main', '门诊主楼', 0, 0, 34, 26, 54, true),
  box('hq-east', '住院部东塔', 30, -4, 18, 20, 46),
  box('hq-west', '后勤楼', -30, 2, 16, 18, 18),
  box('hq-north', '急诊连廊', 6, 24, 24, 10, 12),
];

const hospitalPads: PadSpec[] = [
  {
    id: 'hq-roof',
    name: '门诊主楼楼顶 TLOF',
    kind: 'rooftop',
    center: { x: 0, y: 0 },
    size: 20,
    shape: 'circle',
    elevation: 54,
    buildingId: 'hq-main',
    nominatedApproachDeg: 350,
    note: '楼顶周边为空调外机阵列与检修通道，西北侧紧邻住院部塔楼',
  },
];

const hospitalSite: SiteSpec = {
  id: 'site-hospital',
  name: '市立医院门诊主楼',
  location: '城市中心，建筑密度高，常有侧风',
  buildings: hospitalBuildings,
  pedestrianZones: [
    zone('pz-emerg', '急诊出入口人行道', 10, 30, 8, 40),
    zone('pz-west', '西侧员工通道', -22, 14, 7, 12),
    zone('pz-east', '东侧访客广场', 22, 12, 9, 25),
    zone('pz-south', '南侧自行车棚', -6, -20, 6, 8),
  ],
  looseObjects: [
    loose('lo-ac-cover-a', '空调外机罩 A', 'cover', 11.5, 3.2, 9, 1.9, 0.3),
    loose('lo-ac-cover-b', '空调外机罩 B', 'cover', 12.8, -2.4, 9, 1.9, 0.3),
    loose('lo-cone', '锥形筒', 'cone', -7.5, 6.5, 4.5, 0.25, 0.5),
    loose('lo-bin', '分类垃圾桶', 'bin', -10.5, -6, 26, 0.8, 0.55),
    loose('lo-tarp', '临时防雨布', 'tarp', 8.5, -8.2, 12, 4.2, 0.38),
  ],
  ambientWindSpeed: 5.4,
  ambientWindFromDeg: 300,
  turbulence: 0.14,
  note: '楼顶作业面狭窄，直升机进入时西侧通道有人在走动',
};

/* ------------------------------------------------------------------ */
/* 2. 城东新区急救中心地面停机坪（ground, 在建工地毗邻）                 */
/* ------------------------------------------------------------------ */
const groundBuildings: BuildingSpec[] = [
  box('ge-helipad-house', '停机坪值班房', -26, 6, 8, 7, 4),
  box('ge-office', '急救中心业务楼', 34, -10, 22, 26, 32),
  box('ge-warehouse', '物资仓库', 30, 30, 18, 14, 8),
  box('ge-wall', '工地围挡（北）', -6, 30, 40, 1, 3),
];

const groundPads: PadSpec[] = [
  {
    id: 'ge-pad',
    name: '急救中心地面 FATO',
    kind: 'ground',
    center: { x: 0, y: 0 },
    size: 26,
    shape: 'circle',
    elevation: 0,
    nominatedApproachDeg: 340,
    note: '东侧紧邻在建工地，正北进近需绕过围挡与值班房',
  },
];

const groundSite: SiteSpec = {
  id: 'site-ground',
  name: '城东新区急救中心',
  location: '城郊结合部，东北侧为在建住宅工地，西风为主',
  buildings: groundBuildings,
  pedestrianZones: [
    zone('gz-office', '业务楼前广场', 18, -12, 9, 30),
    zone('gz-site-workers', '工地出入口（工人聚集）', 20, 26, 10, 45),
    zone('gz-bike', '自行车停放点', -18, -18, 7, 10),
    zone('gz-house', '值班房门口', -24, 2, 5, 6),
  ],
  looseObjects: [
    loose('go-hoarding', '围挡广告板（松脱）', 'cover', 4, 28, 15, 3.2, 0.32),
    loose('go-bucket', '工地灰桶', 'bin', 12, 20, 18, 0.55, 0.5),
    loose('go-cone', '路锥（三只一组）', 'cone', -14, 8, 3.2, 0.22, 0.45),
    loose('go-cart', '工具手推车', 'cart', -20, -8, 55, 1.4, 0.6),
  ],
  ambientWindSpeed: 4.6,
  ambientWindFromDeg: 250,
  turbulence: 0.18,
  note: '地面停机坪四周无遮挡，工地材料随意堆放',
};

/* ------------------------------------------------------------------ */
/* 3. 滨江医疗直升机基地（rooftop, 高塔楼, 强风）                        */
/* ------------------------------------------------------------------ */
const riverBuildings: BuildingSpec[] = [
  box('rv-tower', '医疗综合体主塔', 0, 0, 28, 24, 96, true),
  box('rv-annex', '裙房', 0, 0, 46, 34, 22),
  box('rv-east', '东侧连廊平台', 20, -14, 14, 10, 30),
  box('rv-river', '滨江观景平台', 0, -34, 30, 6, 6),
];

const riverPads: PadSpec[] = [
  {
    id: 'rv-roof',
    name: '主塔楼顶高架 FATO',
    kind: 'rooftop',
    center: { x: 0, y: 0 },
    size: 22,
    shape: 'circle',
    elevation: 96,
    buildingId: 'rv-tower',
    nominatedApproachDeg: 180,
    note: '96 m 高塔楼顶，江面来风强，甲板边缘有维护栏杆与杂物',
  },
];

const riverSite: SiteSpec = {
  id: 'site-river',
  name: '滨江医疗直升机基地',
  location: '沿江高层片区，主导风为南到西南风',
  buildings: riverBuildings,
  pedestrianZones: [
    zone('rz-platform', '滨江观景平台', 0, -34, 10, 35),
    zone('rz-entrance', '综合体西入口', -24, 10, 8, 28),
    zone('rz-east', '东侧连廊', 22, -14, 8, 12),
    zone('rz-parking', '地面临时停车场', 24, 16, 12, 30),
  ],
  looseObjects: [
    loose('ro-cover', '检修口盖板', 'cover', 9.5, 5.5, 22, 2.6, 0.4),
    loose('ro-cone', '甲板边缘锥标', 'cone', -9.2, 4.5, 3.5, 0.22, 0.52),
    loose('ro-tarp', '护栏防尘网', 'tarp', 10.2, -6.5, 9, 5.5, 0.3, true),
    loose('ro-bin', '垃圾桶', 'bin', -6, -9, 20, 0.7, 0.5),
  ],
  ambientWindSpeed: 8.2,
  ambientWindFromDeg: 200,
  turbulence: 0.2,
  note: '楼顶高、风速大，甲板物品必须评估系留',
};

export interface ScenarioBundle {
  site: SiteSpec;
  pads: PadSpec[];
  idlePadId: string;
  primaryPadId: string;
}

export const SCENARIOS: ScenarioBundle[] = [
  { site: hospitalSite, pads: hospitalPads, idlePadId: 'hq-roof', primaryPadId: 'hq-roof' },
  { site: groundSite, pads: groundPads, idlePadId: 'ge-pad', primaryPadId: 'ge-pad' },
  { site: riverSite, pads: riverPads, idlePadId: 'rv-roof', primaryPadId: 'rv-roof' },
];

export const ALL_PADS: PadSpec[] = SCENARIOS.flatMap((s) => s.pads);
export const ALL_SITES: SiteSpec[] = SCENARIOS.map((s) => s.site);

/** Find a site by pad. */
export function siteForPad(padId: string): SiteSpec {
  const s = SCENARIOS.find((x) => x.pads.some((p) => p.id === padId));
  return s ? s.site : hospitalSite;
}
