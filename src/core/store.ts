// 全局应用状态（IndexedDB 数据缓存 + 当前仿真配置 + 订阅通知）

import { db } from './db';
import type {
  Aircraft,
  ApproachRoute,
  Building,
  Helipad,
  LooseObject,
  PedestrianZone,
  SimConfig,
  StoreName,
} from './types';
import { DEFAULT_PEDESTRIAN_WIND_LIMIT } from '../physics/constants';

export interface AppState {
  aircraft: Aircraft[];
  helipads: Helipad[];
  buildings: Building[];
  pedestrianZones: PedestrianZone[];
  looseObjects: LooseObject[];
  routes: ApproachRoute[];
  config: SimConfig;
  pedestrianLimit: number;
  loaded: boolean;
  readonly currentAircraft: Aircraft | undefined;
  readonly currentHelipad: Helipad | undefined;
}

const DEFAULT_CONFIG: SimConfig = {
  aircraftId: '',
  helipadId: '',
  hoverHeight: 10,
  particleCount: 200000,
  ambientWindSpeed: 0,
  ambientWindBearing: 180,
  turbulence: 0.4,
  routeId: '',
  looseObjectsEnabled: true,
};

type Listener = (state: AppState) => void;

class Store {
  state: AppState = {
    aircraft: [],
    helipads: [],
    buildings: [],
    pedestrianZones: [],
    looseObjects: [],
    routes: [],
    config: { ...DEFAULT_CONFIG },
    pedestrianLimit: DEFAULT_PEDESTRIAN_WIND_LIMIT,
    loaded: false,
    get currentAircraft(): Aircraft | undefined {
      return store.aircraftById(this.config.aircraftId);
    },
    get currentHelipad(): Helipad | undefined {
      return store.helipadById(this.config.helipadId);
    },
  };

  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.state);
  }

  async load(): Promise<void> {
    const [aircraft, helipads, buildings, pedestrianZones, looseObjects, routes] =
      await Promise.all([
        db.getAll<Aircraft>('aircraft'),
        db.getAll<Helipad>('helipads'),
        db.getAll<Building>('buildings'),
        db.getAll<PedestrianZone>('pedestrianZones'),
        db.getAll<LooseObject>('looseObjects'),
        db.getAll<ApproachRoute>('routes'),
      ]);
    Object.assign(this.state, {
      aircraft,
      helipads,
      buildings,
      pedestrianZones,
      looseObjects,
      routes,
      loaded: true,
    });
    if (!this.state.config.aircraftId && aircraft[0]) {
      this.state.config.aircraftId = aircraft[0].id;
    }
    if (!this.state.config.helipadId && helipads[0]) {
      this.state.config.helipadId = helipads[0].id;
    }
    this.emit();
  }

  async save<T extends { id: string }>(storeName: StoreName, item: T, key: keyof AppState): Promise<void> {
    await db.put(storeName, item);
    const list = (this.state[key] as { id: string }[]) as T[];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    this.emit();
  }

  async remove(storeName: StoreName, id: string, key: keyof AppState): Promise<void> {
    await db.remove(storeName, id);
    const list = this.state[key] as { id: string }[];
    const idx = list.findIndex((x) => x.id === id);
    if (idx >= 0) list.splice(idx, 1);
    this.emit();
  }

  updateConfig(patch: Partial<SimConfig>): void {
    Object.assign(this.state.config, patch);
    this.emit();
  }

  setPedestrianLimit(v: number): void {
    this.state.pedestrianLimit = v;
    this.emit();
  }

  get currentAircraft(): Aircraft | undefined {
    return this.aircraftById(this.state.config.aircraftId);
  }

  get currentHelipad(): Helipad | undefined {
    return this.helipadById(this.state.config.helipadId);
  }

  aircraftById(id: string): Aircraft | undefined {
    return this.state.aircraft.find((a) => a.id === id);
  }

  helipadById(id: string): Helipad | undefined {
    return this.state.helipads.find((h) => h.id === id);
  }
}

export const store = new Store();
