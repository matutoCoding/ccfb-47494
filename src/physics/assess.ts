/**
 * Assessment engine: ties the analytic field to the safety deliverables
 * (hazard zones, pedestrian verdicts, debris trajectories, height sweep,
 * approach comparison, and report text).
 */
import {
  airDensity,
  compassToUnit,
  discArea,
  diskLoading,
  inducedVelocity,
  peakPersonLevelMean,
  PERSONNEL_LIMITS,
  type RotorSpec,
} from '../physics/rotorwash';
import {
  buildField,
  personSpeedAt,
  sectorRadius,
  zoneMaxSpeed,
  type BuildingBox,
  type FieldEnv,
} from '../physics/field';
import { simulateDebris } from '../physics/debris';
import type {
  ApproachSpec,
  DebrisTrajectory,
  HazardZone,
  HeightSweepPoint,
  HelicopterSpec,
  PadSpec,
  PedestrianAssessment,
  SimulationResultSummary,
  SiteSpec,
  ThresholdKey,
  Vec2,
} from '../data/types';

export const ZONE_STYLE: Record<ThresholdKey, { label: string; color: string; limit: number }> = {
  comfort: { label: '警戒（15 m/s，54 km/h）', color: '#f5c542', limit: PERSONNEL_LIMITS.comfort },
  caution: { label: '危险（20 m/s，72 km/h）', color: '#f08a3c', limit: PERSONNEL_LIMITS.caution },
  hazard: { label: '失稳/抛掷（26 m/s，94 km/h）', color: '#e5484d', limit: PERSONNEL_LIMITS.hazard },
};

export const ZONE_ORDER: ThresholdKey[] = ['comfort', 'caution', 'hazard'];

/** Rotor spec for a helicopter at the pad's elevation (density-corrected). */
export function rotorFor(h: HelicopterSpec, elevationM = 0, tempC = 15): RotorSpec {
  return { radius: h.rotorDiameter / 2, massKg: h.mtom, rho: airDensity(tempC, elevationM) };
}

/** Buildings as flow obstacles. A rooftop pad's carrier is cut just below the deck. */
export function buildingsFor(site: SiteSpec, pad: PadSpec): BuildingBox[] {
  return site.buildings.map((b) => {
    const isCarrier = pad.buildingId === b.id;
    return {
      id: b.id,
      x: b.center.x,
      y: b.center.y,
      w: b.width,
      d: b.depth,
      z0: 0,
      z1: isCarrier ? Math.max(0, b.height - 0.4) : b.height,
      flatTop: isCarrier,
    };
  });
}

/** Plan half-extent of the deck used for spill / heat geometry. */
export function deckHalfFor(pad: PadSpec): number {
  return pad.kind === 'rooftop' ? pad.size * 0.75 : pad.size * 0.62;
}

export interface BuildFieldArgs {
  includeCorridor?: boolean;
  heli: HelicopterSpec;
  site: SiteSpec;
  pad: PadSpec;
  approach: ApproachSpec;
  hoverHeight: number;
  turbulence?: number;
  ambientSpeed?: number;
  ambientFromDeg?: number;
  corridorLength?: number;
}

export function makeField(args: BuildFieldArgs): { env: FieldEnv; spec: RotorSpec; gust: number } {
  const spec = rotorFor(args.heli, args.pad.elevation);
  const site = args.site;
  const turbulence = args.turbulence ?? site.turbulence;
  const ambientSpeed = args.ambientSpeed ?? site.ambientWindSpeed;
  const ambientFromDeg = args.ambientFromDeg ?? site.ambientWindFromDeg;
  const env = buildField({
    rotor: spec,
    padCenter: args.pad.center,
    deckElevation: args.pad.elevation,
    deckHalf: deckHalfFor(args.pad),
    deckShape: args.pad.shape,
    hover: args.hoverHeight,
    approachFromDeg: args.approach.fromDeg,
    descentAngle: args.approach.descentAngle,
    lateralOffset: args.approach.offset,
    corridorLength: args.corridorLength ?? Math.max(2.2 * args.heli.rotorDiameter, 30),
    ambientSpeed,
    ambientFromDeg,
    turbulence,
    buildings: buildingsFor(site, args.pad),
    includeCorridor: args.includeCorridor === true,
  });
  return { env, spec, gust: 1 };
}

/**
 * Hazard-zone radii around the pad. Zones are sampled on the deck's own
 * working plane as 72-sector polygons so ambient wind and building shelter
 * show up as a non-circular footprint.
 */
export function computeZones(
  env: FieldEnv,
  args: { pad: PadSpec; gust: number; discRadius: number; ambientSpeed: number },
): HazardZone[] {
  const { pad, gust, discRadius } = args;
  const zones: HazardZone[] = [];
  const n = 72;
  const maxRadius = Math.max(14 * discRadius, 90);
  for (const key of ZONE_ORDER) {
    const style = ZONE_STYLE[key];
    const polygon: Vec2[] = [];
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * 360;
      // Wash-only footprint: the CAA/Ferguson radius tables are for still
      // air, so ambient is added to the reported peak but not to the rings.
      const r = sectorRadius(env, ang, style.limit, pad.elevation, gust, maxRadius, 1.0, false);
      worst = Math.max(worst, r);
      const d = compassToUnit(ang);
      polygon.push({ x: pad.center.x + d.x * r, y: pad.center.y + d.y * r });
    }
    zones.push({ key, radius: worst, polygon });
  }
  return zones;
}

/** Per-zone pedestrian verdict on the ground plane (rooftop spill reaches here). */
export function assessPedestrians(env: FieldEnv, args: { site: SiteSpec; gust: number }): PedestrianAssessment[] {
  const gust = args.gust;
  return args.site.pedestrianZones
    .map((pz) => {
      const r = zoneMaxSpeed(env, pz.center, pz.radius, 0, gust, false);
      return {
        zoneId: pz.id,
        name: pz.name,
        speed: r.max,
        utilisation: r.max / PERSONNEL_LIMITS.hazard,
        exceedsComfort: r.max >= PERSONNEL_LIMITS.comfort,
        exceedsCaution: r.max >= PERSONNEL_LIMITS.caution,
        exceedsHazard: r.max >= PERSONNEL_LIMITS.hazard,
        exposure: r.fractionOver,
      };
    })
    .sort((a, b) => b.speed - a.speed);
}

/** Peak person-level wind on the deck over the 1..3.2R work ring. */
export function peakGroundWind(
  env: FieldEnv,
  args: { pad: PadSpec; gust: number; discRadius: number; includeAmbient: boolean },
): number {
  const { pad, gust, discRadius } = args;
  const rr = Math.min(3.2 * discRadius, 45);
  const N = 28;
  let best = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = pad.center.x - rr + ((i + 0.5) / N) * 2 * rr;
      const y = pad.center.y - rr + ((j + 0.5) / N) * 2 * rr;
      if (Math.hypot(x - pad.center.x, y - pad.center.y) > rr) continue;
      const v = personSpeedAt(env, x, y, pad.elevation, gust, args.includeAmbient);
      if (v > best) best = v;
    }
  }
  return best;
}

export function runDebris(
  env: FieldEnv,
  args: { site: SiteSpec; pad: PadSpec; gust: number; discRadius: number },
): DebrisTrajectory[] {
  const { site, pad, gust, discRadius } = args;
  const bounds = { cx: pad.center.x, cy: pad.center.y, half: Math.max(deckHalfFor(pad), 2.2 * discRadius) };
  return site.looseObjects.map((o) => simulateDebris(env, o, pad.elevation, gust, bounds));
}

/** Height sweep: deck peak (jet only / with ambient) across hover heights. */
export function heightSweep(args: BuildFieldArgs, heights: number[]): HeightSweepPoint[] {
  const spec = rotorFor(args.heli, args.pad.elevation);
  const gust = 1; // see makeField: model output is already the peak value
  const discR = args.heli.rotorDiameter / 2;
  return heights.map((h) => {
    const env = makeField({ ...args, hoverHeight: h }).env;
    const jetOnly = peakGroundWind(env, { pad: args.pad, gust, discRadius: discR, includeAmbient: false });
    const withWind = peakGroundWind(env, { pad: args.pad, gust, discRadius: discR, includeAmbient: true });
    return {
      height: h,
      hOverR: h / discR,
      peakGroundSpeed: jetOnly,
      peakWithWind: Math.max(withWind, jetOnly),
      discInflow: inducedVelocity(spec),
      groundJetSpeed: peakPersonLevelMean(spec, h / discR),
    };
  });
}

export interface AssessResult {
  summary: SimulationResultSummary;
  env: FieldEnv;
}

export function assess(args: {
  heli: HelicopterSpec;
  site: SiteSpec;
  pad: PadSpec;
  approach: ApproachSpec;
  hoverHeight: number;
  ambientSpeed: number;
  ambientFromDeg: number;
  turbulence: number;
}): AssessResult {
  const { env, spec, gust } = makeField({ ...args });
  const discR = args.heli.rotorDiameter / 2;
  const zones = computeZones(env, { pad: args.pad, gust, discRadius: discR, ambientSpeed: args.ambientSpeed });
  const pedestrians = assessPedestrians(env, { site: args.site, gust });
  const debris = runDebris(env, { site: args.site, pad: args.pad, gust, discRadius: discR });
  const heights = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 3.0, 4.0, 5.0].map((x) => x * discR);
  const sweep = heightSweep({ ...args }, heights);
  const jetOnly = peakGroundWind(env, { pad: args.pad, gust, discRadius: discR, includeAmbient: false });
  const withWind = peakGroundWind(env, { pad: args.pad, gust, discRadius: discR, includeAmbient: true });
  const vi2 = 2 * inducedVelocity(spec);
  const dl = diskLoading(spec);

  const warnings: string[] = [];
  const near = pedestrians[0];
  if (near && near.exceedsHazard) warnings.push(`《${near.name}》峰值风速达到 ${near.speed.toFixed(1)} m/s，超过失稳阈值 26 m/s，需临时疏导。`);
  else if (near && near.exceedsCaution) warnings.push(`《${near.name}》峰值风速 ${near.speed.toFixed(1)} m/s，超过危险阈值 20 m/s，建议运行期间限制人员。`);
  const launched = debris.filter((d) => d.launched);
  if (launched.length) warnings.push(`${launched.length} 件松散物在 ${args.hoverHeight.toFixed(1)} m 悬停高度下被吹起：${launched.map((d) => d.name).join('、')}。`);
  if (args.pad.kind === 'rooftop') warnings.push('楼顶甲板下洗气流沿边缘溢出，下方楼面人群会同时受到溢出流与背景风，建议做地面复核。');
  if (launched.some((d) => d.kind === 'cover')) warnings.push('空调外机罩等薄板升力系数高，最容易在中等悬停高度被掀起。');

  const summary: SimulationResultSummary = {
    rotorRadius: discR,
    discLoading: dl,
    downwash2Vi: vi2,
    peakGroundSpeed: jetOnly,
    peakWithWind: Math.max(withWind, jetOnly),
    peakGroundSpeedKts: Math.max(withWind, jetOnly) * 1.94384,
    zones,
    pedestrians,
    debris,
    heightSweep: sweep,
    warnings,
    scenario: {
      helicopterName: args.heli.name,
      padName: args.pad.name,
      siteName: args.site.name,
      hoverHeight: args.hoverHeight,
      approachDeg: args.approach.fromDeg,
      ambientWindSpeed: args.ambientSpeed,
      ambientWindFromDeg: args.ambientFromDeg,
    },
    timestamp: Date.now(),
  };
  return { summary, env };
}

export interface ApproachOption {
  fromDeg: number;
  label: string;
  hazardRadius: number;
  worstPedestrian: PedestrianAssessment | null;
  maxPedestrianSpeed: number;
  score: number;
}

export function compareApproaches(
  args: {
    heli: HelicopterSpec;
    site: SiteSpec;
    pad: PadSpec;
    hoverHeight: number;
    ambientSpeed: number;
    ambientFromDeg: number;
    turbulence: number;
    descentAngle: number;
    thresholdSpeed: number;
    offset: number;
  },
  directions: number[],
): ApproachOption[] {
  const discR = args.heli.rotorDiameter / 2;
  return directions.map((fromDeg) => {
    const { env, gust } = makeField({
      ...args,
      includeCorridor: true,
      approach: { fromDeg, descentAngle: args.descentAngle, thresholdSpeed: args.thresholdSpeed, offset: args.offset },
    });
    const zones = computeZones(env, { pad: args.pad, gust, discRadius: discR, ambientSpeed: args.ambientSpeed });
    const ped = assessPedestrians(env, { site: args.site, gust });
    const hazardRadius = zones.find((z) => z.key === 'caution')!.radius;
    const worst = ped[0] ?? null;
    const maxPed = worst ? worst.speed : 0;
    return {
      fromDeg,
      label: compassLabel(fromDeg),
      hazardRadius,
      worstPedestrian: worst,
      maxPedestrianSpeed: maxPed,
      score: hazardRadius * 3 + maxPed * 5,
    };
  });
}

export function compassLabel(deg: number): string {
  const d = ((deg % 360) + 360) % 360;
  const names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  const n = Math.round(d) === 360 ? 0 : Math.round(d);
  return `${String(n).padStart(3, '0')}° ${names[Math.round(n / 45) % 8]}`;
}

export function verdictFor(summary: SimulationResultSummary): { level: 'pass' | 'warn' | 'fail'; text: string } {
  const worst = summary.pedestrians[0];
  if (worst && worst.exceedsHazard) {
    return { level: 'fail', text: `危险：${worst.name} 峰值风速 ${worst.speed.toFixed(1)} m/s ≥ ${PERSONNEL_LIMITS.hazard} m/s` };
  }
  if (worst && worst.exceedsCaution) {
    return { level: 'warn', text: `警告：${worst.name} 峰值风速 ${worst.speed.toFixed(1)} m/s ≥ ${PERSONNEL_LIMITS.caution} m/s` };
  }
  return { level: 'pass', text: `通过：最不利受保护区域峰值 ${worst ? worst.speed.toFixed(1) : '0'} m/s，低于 20 m/s 危险阈值` };
}

export function mToFt(m: number): number {
  return m * 3.28084;
}

export function padArea(pad: PadSpec): number {
  return pad.shape === 'circle' ? Math.PI * (pad.size / 2) ** 2 : pad.size * pad.size;
}

export { discArea, compassToUnit };
