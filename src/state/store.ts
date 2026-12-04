// 全局应用状态(发布订阅),IndexedDB 持久化
import type { AppDatabase, AssessmentResult, Helipad, HelicopterType, SimulationConfig, WindThresholds } from '../types';
import { DEFAULT_THRESHOLDS } from '../types';
import { idbDelete, idbPut, loadDatabase, STORES } from '../db/indexeddb';
import { SEED_HELICOPTERS, SEED_HELIPADS } from '../data/seed';

export type PageId = 'helicopters' | 'helipads' | 'environment' | 'simulation' | 'hazards' | 'reports';

export interface AppState {
  helicopters: HelicopterType[];
  helipads: Helipad[];
  assessments: AssessmentResult[];
  selectedHeliId: string;
  selectedPadId: string;
  config: SimulationConfig;
  thresholds: WindThresholds;
  page: PageId;
  webgpuAvailable: boolean;
}

type Listener = (s: AppState) => void;

const defaultConfig = (heliId: string, padId: string): SimulationConfig => ({
  helicopterId: heliId,
  helipadId: padId,
  hoverHeight: 12,
  ambientWind: 2,
  ambientWindDirDeg: 270,
  gustFactor: 1.3,
  particleCount: 200_000,
  timeScale: 1,
  colorBySpeed: true,
  approach: {
    id: 'app_default',
    name: '主进近',
    azimuthDeg: 180,
    glideSlopeDeg: 8,
    startDistance: 120,
    startHeight: 35,
  },
});

class Store {
  state: AppState = {
    helicopters: [],
    helipads: [],
    assessments: [],
    selectedHeliId: SEED_HELICOPTERS[0].id,
    selectedPadId: SEED_HELIPADS[0].id,
    config: defaultConfig(SEED_HELICOPTERS[0].id, SEED_HELIPADS[0].id),
    thresholds: { ...DEFAULT_THRESHOLDS },
    page: 'simulation',
    webgpuAvailable: false,
  };

  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn(this.state));
  }

  /** 更新状态(浅合并) */
  update(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  updateConfig(patch: Partial<SimulationConfig>) {
    this.state = { ...this.state, config: { ...this.state.config, ...patch } };
    this.emit();
  }

  updateApproach(patch: Partial<SimulationConfig['approach']>) {
    this.state = {
      ...this.state,
      config: { ...this.state.config, approach: { ...this.state.config.approach, ...patch } },
    };
    this.emit();
  }

  updateThresholds(patch: Partial<WindThresholds>) {
    this.state = { ...this.state, thresholds: { ...this.state.thresholds, ...patch } };
    this.emit();
  }

  async init() {
    const db: AppDatabase = await loadDatabase();
    // 首次启动写入种子数据
    if (db.helicopters.length === 0) {
      for (const h of SEED_HELICOPTERS) await idbPut(STORES.helicopters, h);
      db.helicopters = SEED_HELICOPTERS;
    }
    if (db.helipads.length === 0) {
      for (const p of SEED_HELIPADS) await idbPut(STORES.helipads, p);
      db.helipads = SEED_HELIPADS;
    }
    this.state = {
      ...this.state,
      helicopters: db.helicopters,
      helipads: db.helipads,
      assessments: db.assessments,
      selectedHeliId: db.helicopters[0]?.id ?? this.state.selectedHeliId,
      selectedPadId: db.helipads[0]?.id ?? this.state.selectedPadId,
      config: { ...this.state.config, helicopterId: db.helicopters[0]?.id ?? '', helipadId: db.helipads[0]?.id ?? '' },
    };
    this.emit();
  }

  async saveHelicopter(h: HelicopterType) {
    await idbPut(STORES.helicopters, h);
    const list = this.state.helicopters.filter((x) => x.id !== h.id).concat(h);
    this.update({ helicopters: list });
  }

  async deleteHelicopter(id: string) {
    await idbDelete(STORES.helicopters, id);
    this.update({ helicopters: this.state.helicopters.filter((x) => x.id !== id) });
  }

  async saveHelipad(p: Helipad) {
    await idbPut(STORES.helipads, p);
    const list = this.state.helipads.filter((x) => x.id !== p.id).concat(p);
    this.update({ helipads: list });
  }

  async deleteHelipad(id: string) {
    await idbDelete(STORES.helipads, id);
    this.update({ helipads: this.state.helipads.filter((x) => x.id !== id) });
  }

  async saveAssessment(a: AssessmentResult) {
    await idbPut(STORES.assessments, a);
    this.update({ assessments: [a, ...this.state.assessments].slice(0, 50) });
  }

  async deleteAssessment(id: string) {
    await idbDelete(STORES.assessments, id);
    this.update({ assessments: this.state.assessments.filter((x) => x.id !== id) });
  }

  selectedHeli(): HelicopterType {
    return this.state.helicopters.find((h) => h.id === this.state.selectedHeliId) ?? this.state.helicopters[0];
  }

  selectedPad(): Helipad {
    return this.state.helipads.find((p) => p.id === this.state.selectedPadId) ?? this.state.helipads[0];
  }
}

export const store = new Store();
export { defaultConfig };
