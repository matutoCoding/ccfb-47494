// 物理常量与工程标定系数（集中管理，便于按实测数据复标）

/** 标准空气密度 kg/m³（ISA 海平面） */
export const AIR_DENSITY = 1.225;

/** 重力加速度 m/s² */
export const GRAVITY = 9.80665;

/** 壁面射流峰值系数 Cj：U0 = Cj * 2*vi * 发展因子 ...
 *  依据旋翼地面效应壁面射流实测（峰值出流约 2~2.4 倍悬停诱导速度），
 *  计入行人高度剖面折减后地面实测峰值约 15~25 m/s（中型医疗机） */
export const WALL_JET_CJ = 1.15;

/** 射流发展函数 d(x)=x/sqrt(x²+c²) 的 c（x=h/R），低高度时射流尚未形成。
 *  c=0.15：h/R=0.5 时 d≈0.96，符合低悬停即出现强出流的实测特征 */
export const JET_DEVELOP_C = 0.15;

/** Cheeseman-Bennett 地面效应诱导速度修正系数（标准式 1/2） */
export const GE_COEFF = 0.5;

/** 远场扩散衰减系数（h/R>1.0 后峰值缓降，实测峰值出现在 0.8~1.2R） */
export const SPREAD_COEFF = 0.35;
export const SPREAD_START = 1.0;

/** 壁面射流峰值位置系数：r_peak ≈ K_PEAK * h（下限 0.75R） */
export const R_PEAK_K = 1.75;
export const R_PEAK_MIN_R = 0.75;

/** 壁面射流厚度：δ = DELTA_RPEAK * r_peak * (0.5+0.5 r/r_peak)，下限 0.05R。
 *  实测壁面射流厚度在峰值半径处约 0.2~0.3R（保证行人高度 1.7m 仍处于射流主体） */
export const DELTA_RPEAK = 0.25;
export const DELTA_MIN_R = 0.05;

/** 尾迹收缩极限半径比（实测约 0.78R） */
export const WAKE_CONTRACT_R = 0.78;
export const WAKE_CONTRACT_LEN_R = 0.4;

/** 尾迹速度从 vi 发展到 2vi 的特征长度（倍 R） */
export const WAKE_ACCEL_LEN_R = 0.3;

/** 尾迹柱边缘平滑宽度（倍 R） */
export const WAKE_EDGE_SMOOTH_R = 0.08;

/** 柱外引射气流强度（倍 viOGE） */
export const ENTRAINMENT_K = 0.12;

/** 楼顶边缘溢出气流到达地面后的保留比例与衰减长度（倍 R） */
export const SPILL_KEEP = 0.5;
export const SPILL_DECAY_R = 2.0;

/** 行人高度 m（英国标准 EN 1991-1-4 / 风环境评价常用 1.5~2m） */
export const PEDESTRIAN_HEIGHT = 1.7;

/** 行人风舒适/危险阈值 m/s（默认 15 m/s ≈ 7 级风，行走严重受阻；可在界面调） */
export const DEFAULT_PEDESTRIAN_WIND_LIMIT = 15;

/** 仿真固定步长 s */
export const SIM_DT = 1 / 60;

/** 松散物体轨迹最大记录点数 */
export const MAX_TRAJECTORY_POINTS = 600;

/** 单次网格最大建筑数（WGSL 数组上限） */
export const MAX_BUILDINGS = 12;
