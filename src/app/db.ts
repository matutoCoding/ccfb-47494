/**
 * IndexedDB persistence. Every project object (aircraft, pads, sites, reports)
 * lives here so a refresh never loses work; `settings` holds the last session
 * (selected pad, hover height, camera, particle budget).
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ApproachSpec,
  BuildingSpec,
  HelicopterSpec,
  LooseObjectSpec,
  PadSpec,
  PedestrianZone,
  ReportRecord,
  SiteSpec,
  Vec2,
} from '../data/types';
import { HELICOPTERS, SCENARIOS } from '../data/scenarios';

interface HelideckDB extends DBSchema {
  helicopters: {
    key: string;
    value: HelicopterSpec;
  };
  pads: {
    key: string;
    value: PadSpec;
  };
  sites: {
    key: string;
    value: SiteSpec;
  };
  reports: {
    key: string;
    value: ReportRecord;
  };
  settings: {
    key: string;
    value: unknown;
  };
}

let dbp: Promise<IDBPDatabase<HelideckDB>> | null = null;

export function db(): Promise<IDBPDatabase<HelideckDB>> {
  if (!dbp) {
    dbp = openDB<HelideckDB>('helideck-downwash', 1, {
      upgrade(d) {
        d.createObjectStore('helicopters', { keyPath: 'id' });
        d.createObjectStore('pads', { keyPath: 'id' });
        d.createObjectStore('sites', { keyPath: 'id' });
        d.createObjectStore('reports', { keyPath: 'id' });
        d.createObjectStore('settings');
      },
    });
  }
  return dbp;
}

export interface ProjectData {
  helicopters: HelicopterSpec[];
  pads: PadSpec[];
  sites: SiteSpec[];
  reports: ReportRecord[];
  settings: Record<string, unknown>;
}

/** Load everything; seed with the demo scenarios on first run. */
export async function loadProject(): Promise<ProjectData> {
  try {
    const d = await db();
    const [helicopters, pads, sites, reports, settingsKeys] = await Promise.all([
      d.getAll('helicopters'),
      d.getAll('pads'),
      d.getAll('sites'),
      d.getAll('reports'),
      d.getAllKeys('settings'),
    ]);
    const settings: Record<string, unknown> = {};
    for (const k of settingsKeys) settings[String(k)] = await d.get('settings', k);
    if (!helicopters.length) {
      await Promise.all([
        ...HELICOPTERS.map((h) => d.put('helicopters', h)),
        ...SCENARIOS.flatMap((s) => s.pads.map((p) => d.put('pads', p))),
        ...SCENARIOS.map((s) => d.put('sites', s.site)),
      ]);
      return {
        helicopters: HELICOPTERS,
        pads: SCENARIOS.flatMap((s) => s.pads),
        sites: SCENARIOS.map((s) => s.site),
        reports,
        settings,
      };
    }
    return { helicopters, pads, sites, reports, settings };
  } catch (e) {
    // Private windows / blocked storage: fall back to in-memory seeds.
    console.warn('IndexedDB 不可用，使用内存数据', e);
    return {
      helicopters: HELICOPTERS,
      pads: SCENARIOS.flatMap((s) => s.pads),
      sites: SCENARIOS.map((s) => s.site),
      reports: [],
      settings: {},
    };
  }
}

export async function putHeli(h: HelicopterSpec) {
  try {
    await (await db()).put('helicopters', h);
  } catch (e) {
    console.warn(e);
  }
}
export async function putPad(p: PadSpec) {
  try {
    await (await db()).put('pads', p);
  } catch (e) {
    console.warn(e);
  }
}
export async function putSite(s: SiteSpec) {
  try {
    await (await db()).put('sites', s);
  } catch (e) {
    console.warn(e);
  }
}
export async function putReport(r: ReportRecord) {
  try {
    await (await db()).put('reports', r);
  } catch (e) {
    console.warn(e);
  }
}
export async function deleteReport(id: string) {
  try {
    await (await db()).delete('reports', id);
  } catch (e) {
    console.warn(e);
  }
}
export async function putSetting(key: string, value: unknown) {
  try {
    await (await db()).put('settings', value, key);
  } catch (e) {
    console.warn(e);
  }
}

/** Reset the demo content (keeps reports). */
export async function reseedDemo(): Promise<ProjectData> {
  try {
    const d = await db();
    await d.clear('helicopters');
    await d.clear('pads');
    await d.clear('sites');
    const reports = await d.getAll('reports');
    await Promise.all([
      ...HELICOPTERS.map((h) => d.put('helicopters', h)),
      ...SCENARIOS.flatMap((s) => s.pads.map((p) => d.put('pads', p))),
      ...SCENARIOS.map((s) => d.put('sites', s.site)),
    ]);
    return {
      helicopters: HELICOPTERS,
      pads: SCENARIOS.flatMap((s) => s.pads),
      sites: SCENARIOS.map((s) => s.site),
      reports,
      settings: {},
    };
  } catch (e) {
    console.warn(e);
    return { helicopters: HELICOPTERS, pads: SCENARIOS.flatMap((s) => s.pads), sites: SCENARIOS.map((s) => s.site), reports: [], settings: {} };
  }
}

/** Immutable-ish helpers for the editors. */
export function cloneSite(s: SiteSpec): SiteSpec {
  return structuredClone(s);
}

export function withBuilding(site: SiteSpec, b: BuildingSpec): SiteSpec {
  const next = cloneSite(site);
  const i = next.buildings.findIndex((x) => x.id === b.id);
  if (i >= 0) next.buildings[i] = b;
  else next.buildings.push(b);
  return next;
}
export function removeBuilding(site: SiteSpec, id: string): SiteSpec {
  const next = cloneSite(site);
  next.buildings = next.buildings.filter((b) => b.id !== id);
  return next;
}
export function withPedestrian(site: SiteSpec, z: PedestrianZone): SiteSpec {
  const next = cloneSite(site);
  const i = next.pedestrianZones.findIndex((x) => x.id === z.id);
  if (i >= 0) next.pedestrianZones[i] = z;
  else next.pedestrianZones.push(z);
  return next;
}
export function removePedestrian(site: SiteSpec, id: string): SiteSpec {
  const next = cloneSite(site);
  next.pedestrianZones = next.pedestrianZones.filter((z) => z.id !== id);
  return next;
}
export function withLoose(site: SiteSpec, o: LooseObjectSpec): SiteSpec {
  const next = cloneSite(site);
  const i = next.looseObjects.findIndex((x) => x.id === o.id);
  if (i >= 0) next.looseObjects[i] = o;
  else next.looseObjects.push(o);
  return next;
}
export function removeLoose(site: SiteSpec, id: string): SiteSpec {
  const next = cloneSite(site);
  next.looseObjects = next.looseObjects.filter((o) => o.id !== id);
  return next;
}
export function moveLoose(site: SiteSpec, id: string, p: Vec2): SiteSpec {
  const next = cloneSite(site);
  const o = next.looseObjects.find((x) => x.id === id);
  if (o) o.position = p;
  return next;
}

export type { ApproachSpec };
