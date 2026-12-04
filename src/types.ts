// 全局领域模型:机型 / 停机坪 / 仿真 / 评估 / 报告

/** 旋翼机型 */
export interface HelicopterType {
  id: string;
  name: string;
  manufacturer: string;
  /** 主旋翼直径 m */
  rotorDiameter: number;
  /** 最大起飞重量 kg */
  mtow: number;
  /** 悬停重量(评估用,默认取 MTOW 的 0.9) kg */
  hoverWeight: number;
  /** 主旋翼桨叶片数 */
  bladeCount: number;
  /** 旋翼转速 rpm(仅用于视觉) */
  rotorRpm: number;
  /** 机身尺寸 m */
  fuselageLength: number;
  fuselageWidth: number;
  fuselageHeight: number;
  /** 尾桨直径 m */
  tailRotorDiameter: number;
  notes: string;
  builtin?: boolean;
}

export type PadSurface = 'rooftop' | 'ground';

/** 轴对齐建筑块(局部坐标,相对停机坪中心,单位 m) */
export interface BuildingBlock {
  id: string;
  name: string;
  /** 中心 x 偏移 */
  x: number;
  /** 中心 y 偏移(进近方位 0° 为 +y 方向) */
  y: number;
  /** 建筑相对停机坪地面的高度(地面坪:地面起;楼顶坪:楼顶起) */
  height: number;
  /** 半宽(x) */
  halfX: number;
  /** 半宽(y) */
  halfY: number;
}

/** 行人活动区 */
export interface PedestrianZone {
  id: string;
  name: string;
  x: number;
  y: number;
  halfX: number;
  halfY: number;
  /** 同时停留人数(仅报告用) */
  capacity: number;
}

/** 松散物(空调外机罩、施工物料等) */
export interface LooseObject {
  id: string;
  name: string;
  x: number;
  y: number;
  /** 质量 kg */
  mass: number;
  /** 迎风面积 m² */
  area: number;
  /** 阻力系数 */
  cd: number;
  /** 起吹临界风速 m/s */
  liftThreshold: number;
}

/** 停机坪 */
export interface Helipad {
  id: string;
  name: string;
  surface: PadSurface;
  /** 停机坪半径 m */
  radius: number;
  /** 楼顶坪:主楼建筑高度(地面到楼顶);地面坪为 0 */
  buildingHeight: number;
  /** 楼顶坪女儿墙高度 m */
  parapetHeight: number;
  elevation: number;
  buildings: BuildingBlock[];
  pedestrianZones: PedestrianZone[];
  looseObjects: LooseObject[];
  notes: string;
  builtin?: boolean;
}

/** 进近路径定义:沿方位角直线进近 */
export interface ApproachRoute {
  id: string;
  name: string;
  /** 进近方位角,度,0 = 北(+y),顺时针 */
  azimuthDeg: number;
  /** 进近下滑角,度 */
  glideSlopeDeg: number;
  /** 起始进近点水平距离 m */
  startDistance: number;
  /** 起始进近高度 m(相对坪面) */
  startHeight: number;
}

/** 仿真参数 */
export interface SimulationConfig {
  helicopterId: string;
  helipadId: string;
  /** 悬停高度 m(旋翼桨毂相对坪面) */
  hoverHeight: number;
  /** 环境风速 m/s */
  ambientWind: number;
  /** 环境风向,度 */
  ambientWindDirDeg: number;
  /** 阵风系数(评估用峰值放大) */
  gustFactor: number;
  /** 粒子数量 */
  particleCount: number;
  /** 模拟时间倍率 */
  timeScale: number;
  /** 是否显示速度矢量着色 */
  colorBySpeed: boolean;
  approach: ApproachRoute;
}

/** 单个方向的进近对比结果 */
export interface ApproachComparisonRow {
  azimuthDeg: number;
  /** 路径上人体高度最大风速 m/s */
  maxHeadWind: number;
  /** 路径上最大风速位置(距坪心水平距离) m */
  maxWindDistance: number;
  /** 危险/警告/安全 */
  level: HazardLevel;
  /** 受影响行人区数量 */
  zonesExceeded: number;
  /** 与建筑的最小净距 m */
  minBuildingClearance: number;
}

export type HazardLevel = 'safe' | 'caution' | 'danger';

/** 行人区评估结果 */
export interface ZoneAssessment {
  zoneId: string;
  zoneName: string;
  meanWind: number;
  maxWind: number;
  level: HazardLevel;
}

/** 松散物评估结果 */
export interface DebrisAssessment {
  objectId: string;
  objectName: string;
  liftWind: number;
  lifted: boolean;
  maxHeight: number;
  maxDistance: number;
}

/** 完整评估结果(报告页数据源) */
export interface AssessmentResult {
  id: string;
  createdAt: number;
  helicopterName: string;
  helipadName: string;
  config: SimulationConfig;
  /** 地面最大风速 m/s(人体高度网格) */
  maxGroundWind: number;
  /** 出现最大风速的位置 */
  maxWindRadius: number;
  /** 不同悬停高度曲线 */
  hoverCurve: { height: number; maxWind: number }[];
  /** 安全距离:各阈值半径 m */
  safeDistances: { threshold: number; radius: number }[];
  zones: ZoneAssessment[];
  debris: DebrisAssessment[];
  approachRows: ApproachComparisonRow[];
  /** 推荐的最小安全管控距离 m */
  recommendedControlDistance: number;
}

/** 风速阈值配置 */
export interface WindThresholds {
  safe: number;
  caution: number;
  /** 人体高度采样面 m */
  headHeight: number;
}

export const DEFAULT_THRESHOLDS: WindThresholds = {
  safe: 8,
  caution: 15,
  headHeight: 1.7,
};

/** 实体库(IndexedDB 持久化) */
export interface AppDatabase {
  helicopters: HelicopterType[];
  helipads: Helipad[];
  assessments: AssessmentResult[];
}
