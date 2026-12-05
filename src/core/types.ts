// 核心数据模型 —— 所有持久化对象与仿真配置的类型定义

/** 机型（单旋翼建模；共轴/双旋翼按等效单旋翼录入） */
export interface Aircraft {
  id: string;
  name: string;
  /** 旋翼直径 m */
  rotorDiameter: number;
  /** 最大起飞重量 kg */
  mtow: number;
  /** 旋翼转速 rpm（仅用于展示与噪音估算，不参与下洗） */
  rotorRpm?: number;
  /** 尾桨/双旋翼备注 */
  note?: string;
  createdAt: number;
}

/** 停机坪 */
export interface Helipad {
  id: string;
  name: string;
  /** rooftop 楼顶停机坪 | ground 地面停机坪 */
  type: 'rooftop' | 'ground';
  /** 中心世界坐标 m（z 为屋面/地面标高） */
  x: number;
  y: number;
  z: number;
  /** TLOF 接地/离地区半径 m（圆形）或方形半边长 */
  radius: number;
  /** 屋面矩形半边长 m（仅楼顶，控制下洗溢出边界）；地面场给 0 表示无限地面 */
  roofHalfX: number;
  roofHalfY: number;
  /** 无障碍扇形区朝向（方位角，度，正北=0 顺时针） */
  approachBearing: number;
  note?: string;
  createdAt: number;
}

/** 周边建筑 */
export interface Building {
  id: string;
  name: string;
  x: number;
  y: number;
  /** 基底标高 m */
  z: number;
  /** 半边长 m */
  halfX: number;
  halfY: number;
  /** 建筑高度 m（顶面 = z + height） */
  height: number;
}

/** 行人区（圆形） */
export interface PedestrianZone {
  id: string;
  name: string;
  x: number;
  y: number;
  /** 行人区半径 m */
  radius: number;
  /** 所在标高 m（地面 0 或屋面） */
  z: number;
}

/** 松散物体目录条目（空调外机罩、垃圾桶、标牌等） */
export interface LooseObjectCatalogItem {
  type: string;
  label: string;
  /** 质量 kg */
  mass: number;
  /** 迎风面积 m² */
  area: number;
  /** 阻力系数 */
  cd: number;
  /** 升力系数（薄板/罩壳类取较大值） */
  cl: number;
  /** 特征尺寸 m（用于翻转判据与绘制） */
  size: number;
}

/** 场景中放置的松散物体实例 */
export interface LooseObject {
  id: string;
  catalogType: string;
  x: number;
  y: number;
  z: number;
}

/** 进近路线 */
export interface ApproachRoute {
  id: string;
  name: string;
  /** 进近方位角 度（正北 0，顺时针） */
  bearingDeg: number;
  /** 起点距坪心水平距离 m */
  startDistance: number;
  /** 下滑角 度 */
  glideAngleDeg: number;
  /** 终点悬停离地高度 m */
  hoverHeight: number;
}

/** 仿真配置 */
export interface SimConfig {
  aircraftId: string;
  helipadId: string;
  /** 悬停离地高度 m（AGL） */
  hoverHeight: number;
  /** 粒子数量 */
  particleCount: number;
  /** 环境风 m/s（高度 10m 处） */
  ambientWindSpeed: number;
  /** 环境风方位角 度 */
  ambientWindBearing: number;
  /** 湍流强度 0..1 */
  turbulence: number;
  /** 进近路线 id（空串表示定点悬停） */
  routeId: string;
  /** 松散物体仿真开关 */
  looseObjectsEnabled: boolean;
}

/** 单个松散物体的运动轨迹点 */
export interface TrajectoryPoint {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface LooseObjectRuntime {
  obj: LooseObject;
  catalog: LooseObjectCatalogItem;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  airborne: boolean;
  trajectory: TrajectoryPoint[];
  maxSpeed: number;
  maxHeight: number;
}

/** 风网格采样结果（行人高度平面） */
export interface WindGrid {
  /** 网格中心世界坐标 */
  originX: number;
  originY: number;
  z: number;
  cell: number;
  nx: number;
  ny: number;
  /** 长度 nx*ny 的风速 m/s（行优先，y 从北到南） */
  speeds: Float32Array;
  vectors: Float32Array; // x,y 交错
  maxSpeed: number;
  maxCellIndex: number;
}

/** 进近方向对比结果 */
export interface ApproachMetric {
  route: ApproachRoute;
  /** 路线上行人区最大风速 m/s */
  pedMaxWind: number;
  /** 全路线地面最大风速 m/s */
  groundMaxWind: number;
  /** 超限（红色）行人区采样点数 */
  exceedCount: number;
  /** 综合风险评分 0..100（越低越安全） */
  riskScore: number;
}

/** 安全评估报告 */
export interface AssessmentReport {
  id: string;
  title: string;
  createdAt: number;
  aircraft: Aircraft;
  helipad: Helipad;
  config: SimConfig;
  hoverInducedVelocity: number;
  groundMaxWind: number;
  groundMaxWindRadius: number;
  pedestrianThreshold: number;
  pedestrianResults: Array<{ zone: PedestrianZone; maxWind: number; exceeded: boolean }>;
  looseObjectResults: Array<{
    obj: LooseObject;
    catalog: LooseObjectCatalogItem;
    lifted: boolean;
    maxSpeed: number;
    maxHeight: number;
    displacement: number;
  }>;
  approachMetrics: ApproachMetric[];
  recommendedSafetyRadius: number;
  findings: string[];
}

export type StoreName =
  | 'aircraft'
  | 'helipads'
  | 'buildings'
  | 'pedestrianZones'
  | 'looseObjects'
  | 'routes'
  | 'reports'
  | 'settings';
