// GPU 层引用的最小类型（避免与 physics 层循环依赖）
import type { FlowParams } from '../physics/downwash';
import type { Building } from '../core/types';

export type FlowParamsLike = FlowParams;
export type { Building };
