/**
 * Global app state. A tiny observable store — no external state library needed
 * and it keeps the model/DOM boundary obvious.
 */
import { useSyncExternalStore } from 'react';
import type {
  ApproachSpec,
  HelicopterSpec,
  PadSpec,
  ReportRecord,
  SiteSpec,
  SimulationResultSummary,
} from '../data/types';
import type { OrbitCamera } from '../sim/math3d';
import type { ProjectData } from './db';

export type PageKey = 'aircraft' | 'pad' | 'environment' | 'simulation' | 'zones' | 'report';

export const PAGES: Array<{ key: PageKey; label: string; icon: string }> = [
  { key: 'aircraft', label: '机型', icon: '✈' },
  { key: 'pad', label: '停机坪', icon: '◎' },
  { key: 'environment', label: '周边环境', icon: '▦' },
  { key: 'simulation', label: '下洗仿真', icon: '≋' },
  { key: 'zones', label: '危险区', icon: '⚠' },
  { key: 'report', label: '报告', icon: '▤' },
];

export interface AppState {
  page: PageKey;
  project: ProjectData;
  heliId: string;
  padId: string;
  siteId: string;
  hoverHeight: number;
  approach: ApproachSpec;
  ambientSpeed: number;
  ambientFromDeg: number;
  turbulence: number;
  particleCount: number;
  playing: boolean;
  showParticles: boolean;
  showHeatmap: boolean;
  showZones: boolean;
  showDebris: boolean;
  camera: OrbitCamera | null;
  summary: SimulationResultSummary | null;
  /** ground-plane hazard zones (rooftop spill), separate from deck zones */
  groundZones: import('../data/types').HazardZone[];
  env: import('../physics/field').FieldEnv | null;
  gpuReady: boolean;
  gpuReason: string;
  fps: number;
  dirty: boolean;
  saved: boolean;
  lastError: string | null;
  selectedObjectId: string | null;
}

function initialState(): AppState {
  return {
    page: 'simulation',
    project: { helicopters: [], pads: [], sites: [], reports: [], settings: {} },
    heliId: 'aw139',
    padId: 'hq-roof',
    siteId: 'site-hospital',
    hoverHeight: 8.5,
    approach: { fromDeg: 350, descentAngle: 6, thresholdSpeed: 4, offset: 0 },
    ambientSpeed: 5.4,
    ambientFromDeg: 300,
    turbulence: 0.14,
    particleCount: 200000,
    playing: true,
    showParticles: true,
    showHeatmap: true,
    showZones: true,
    showDebris: true,
    camera: null,
    summary: null,
    groundZones: [],
    env: null,
    gpuReady: false,
    gpuReason: '',
    fps: 0,
    dirty: false,
    saved: true,
    lastError: null,
    selectedObjectId: null,
  };
}

let state: AppState = initialState();
const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  const next = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...next };
  for (const l of listeners) l();
}

export function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(state),
  );
}

/** Convenience selectors. */
export function currentHeli(s: AppState = state): HelicopterSpec | null {
  return s.project.helicopters.find((h) => h.id === s.heliId) ?? null;
}
export function currentPad(s: AppState = state): PadSpec | null {
  return s.project.pads.find((p) => p.id === s.padId) ?? null;
}
export function currentSite(s: AppState = state): SiteSpec | null {
  return s.project.sites.find((x) => x.id === s.siteId) ?? null;
}

export function siteForPad(pads: PadSpec[], sites: SiteSpec[], padId: string): SiteSpec | null {
  const pad = pads.find((p) => p.id === padId);
  if (!pad) return null;
  if (pad.buildingId) {
    const hit = sites.find((s) => s.buildings.some((b) => b.id === pad.buildingId));
    if (hit) return hit;
  }
  // fall back: the site whose bounds contain the pad centre
  let best: SiteSpec | null = null;
  let bestD = Infinity;
  for (const s of sites) {
    const d = Math.hypot(s.buildings[0]?.center.x ?? 0, s.buildings[0]?.center.y ?? 0);
    void d;
    for (const b of s.buildings) {
      const dist = Math.hypot(b.center.x - pad.center.x, b.center.y - pad.center.y);
      if (dist < bestD) {
        bestD = dist;
        best = s;
      }
    }
  }
  return best;
}

/** Select the pad, which also selects the owning site and seeds site weather. */
export function selectPad(padId: string): void {
  const pad = state.project.pads.find((p) => p.id === padId);
  if (!pad) return;
  const site = siteForPad(state.project.pads, state.project.sites, padId);
  setState({
    padId,
    siteId: site ? site.id : state.siteId,
    approach: { ...state.approach, fromDeg: pad.nominatedApproachDeg },
    ambientSpeed: site ? site.ambientWindSpeed : state.ambientSpeed,
    ambientFromDeg: site ? site.ambientWindFromDeg : state.ambientFromDeg,
    turbulence: site ? site.turbulence : state.turbulence,
    dirty: true,
    saved: false,
  });
}

/** Debounced report saving used by the report page. */
export function reportStamp(): string {
  return new Date().toLocaleString('zh-CN', { hour12: false });
}

export type { ReportRecord };
