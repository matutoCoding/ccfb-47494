/**
 * 3-D analytic rotorwash velocity field.
 *
 * Composes:
 *  1. each rotor "source" — vertical jet through the disc, stagnation/turn,
 *     radial wall jet on its ground plane, and a decaying spill plume from a
 *     raised deck;
 *  2. the final-approach corridor, discretised as a short series of equivalent
 *     hover sources whose heights follow the descent path;
 *  3. ambient wind (power-law profile) with a simple building shelter model.
 *
 * The multi-hole-probe data of NASA T613 shows the wall-jet peak speed at
 * ≈1.7–1.8 r/R and a peak height that climbs with hover height; both are in
 * rotorwash.ts and reused here. The GPU particle kernel mirrors this module
 * with the same constants (see src/sim/gpu/shaders.ts).
 */
import { spillAt } from './spill';
import {
  ambientProfile,
  compassToUnit,
  discArea,
  inducedVelocity,
  groundSpeedFactor,
  jetPeakHeight,
  jetVerticalProfile,
  radialShape,
  type RotorSpec,
  type Vec2,
} from './rotorwash';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface FlowSource {
  /** plan position of the rotor axis */
  x: number;
  y: number;
  /** height of the ground plane the rotor works over */
  baseZ: number;
  /** hub height above that plane */
  hover: number;
  radius: number;
  /** twice the hover inflow */
  vi2: number;
}

export interface BuildingBox {
  id: string;
  x: number;
  y: number;
  w: number;
  d: number;
  /** absolute heights above site ground */
  z0: number;
  z1: number;
  /** rooftop lane where the deck sits flush */
  flatTop: boolean;
}

export interface DeckPlane {
  cx: number;
  cy: number;
  /** deck half-extent for spill geometry, metres */
  half: number;
  elevation: number;
  shape: 'circle' | 'square';
}

export interface FieldEnv {
  sources: FlowSource[];
  ambientSpeed: number;
  ambientFromDeg: number;
  turbulence: number;
  buildings: BuildingBox[];
  deck: DeckPlane;
  rho: number;
}

export const TURB_SCALE = 3.2;

/** Build the flow field for a rotor working over the pad. */
export function buildField(args: {
  rotor: RotorSpec;
  padCenter: Vec2;
  deckElevation: number;
  deckHalf: number;
  deckShape: 'circle' | 'square';
  hover: number;
  approachFromDeg: number;
  descentAngle: number;
  lateralOffset: number;
  corridorLength: number;
  ambientSpeed: number;
  ambientFromDeg: number;
  turbulence: number;
  buildings: BuildingBox[];
  /** include the equivalent final-approach sources (approach comparison only) */
  includeCorridor?: boolean;
}): FieldEnv {
  const vi2 = 2 * inducedVelocity(args.rotor);
  const R = args.rotor.radius;
  const dir = compassToUnit(args.approachFromDeg + 180); // direction the aircraft flies toward
  const normal = { x: -dir.y, y: dir.x };
  const sources: FlowSource[] = [
    {
      x: args.padCenter.x + normal.x * args.lateralOffset,
      y: args.padCenter.y + normal.y * args.lateralOffset,
      baseZ: args.deckElevation,
      hover: args.hover,
      radius: R,
      vi2,
    },
  ];
  // Equivalent approach sources: the aircraft at successive points on the
  // final leg, at heights that follow the nominal glide path.
  const tanA = Math.tan((args.descentAngle * Math.PI) / 180);
  const steps = args.includeCorridor ? 6 : 0;
  for (let i = 1; i <= steps; i++) {
    const d = (i / steps) * args.corridorLength;
    // the aircraft is over the site, so its wash plane is site ground level
    const base = 0;
    sources.push({
      x: args.padCenter.x + dir.x * d + normal.x * args.lateralOffset,
      y: args.padCenter.y + dir.y * d + normal.y * args.lateralOffset,
      baseZ: base,
      hover: Math.max(args.hover, args.deckElevation + args.hover) + tanA * d * 0.55,
      radius: R,
      vi2,
    });
  }
  return {
    sources,
    ambientSpeed: args.ambientSpeed,
    ambientFromDeg: args.ambientFromDeg,
    turbulence: args.turbulence,
    buildings: args.buildings,
    deck: {
      cx: args.padCenter.x,
      cy: args.padCenter.y,
      half: args.deckHalf,
      elevation: args.deckElevation,
      shape: args.deckShape,
    },
    rho: args.rotor.rho,
  };
}

/** Inside a building footprint (expanded by pad margin). */
export function insideBuilding(env: FieldEnv, x: number, y: number, z: number): BuildingBox | null {
  for (const b of env.buildings) {
    if (
      x >= b.x - b.w / 2 &&
      x <= b.x + b.w / 2 &&
      y >= b.y - b.d / 2 &&
      y <= b.y + b.d / 2 &&
      z >= b.z0 &&
      z <= b.z1
    ) {
      return b;
    }
  }
  return null;
}

/** Vertical jet speed through the disc column at height above the source plane. */
function coreSpeed(src: FlowSource, rOverR: number, zAboveBase: number): number {
  if (rOverR > 1.12) return 0;
  const lateral = clamp01((1.12 - rOverR) / 0.42);
  const aboveDisc = zAboveBase - src.hover;
  if (aboveDisc > 0) {
    // intake above the rotor: gentle upward
    return 0.55 * src.vi2 * Math.exp(-aboveDisc / (0.75 * src.radius)) * lateral;
  }
  // below the disc: accelerates toward the ground, wall-jet turnaround below
  const down = Math.max(0, -aboveDisc);
  const accel = 0.55 + 0.45 * Math.min(1, down / Math.max(1e-3, src.hover) * 1.6);
  // far below the disc the jet dissipates (momentum theory: ~10 D)
  const decay = Math.exp(-Math.pow(Math.max(0, down / src.radius - 2.6) / 7.2, 2));
  // at the surface the vertical jet turns into the wall jet: the vertical
  // component vanishes within the last ~0.15R above the ground.
  const turn = Math.pow(Math.min(1, Math.max(0, zAboveBase) / (0.16 * src.radius)), 0.65);
  return src.vi2 * accel * decay * Math.pow(lateral, 0.7) * turn;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/**
 * Radial wall-jet contribution of one source, evaluated in the source's own
 * ground plane. Returns the tangential (outward) vector magnitude.
 */
function wallJet(src: FlowSource, dx: number, dy: number, zAboveBase: number): number {
  const r = Math.hypot(dx, dy);
  if (r < 1e-6) return 0;
  const z = zAboveBase;
  if (z < -0.02 || z > 0.55 * src.radius) return 0;
  const vert = jetVerticalProfile(z / src.radius, Math.max(0.6, src.hover / src.radius));
  if (vert <= 0) return 0;
  // below the rotor's own base plane there is no wall jet — the deck spill
  // plume handles that geometry instead.
  const x = r / src.radius;
  const radial = radialShape(x);
  // Single source of truth for the ground-effect scaling, so the field and
  // the report cannot drift apart.
  const groundFactor = groundSpeedFactor(src.hover / src.radius);
  return src.vi2 * groundFactor * radial * vert;
}

/**
 * Whole-field air velocity at a point (site-plan coordinates, z above site
 * ground). The dominant rotor source is picked by unperturbed magnitude so
 * overlapping equivalent sources are not double counted; ambient is then
 * added vectorially and buildings apply a crude deflecting shelter.
 */
export function velocityAt(env: FieldEnv, x: number, y: number, z: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  let bestMag = 0;

  for (const src of env.sources) {
    const dx = x - src.x;
    const dy = y - src.y;
    const r = Math.hypot(dx, dy);
    const zr = z - src.baseZ;
    if (zr < -0.05 || zr > src.hover + 3 * src.radius) continue;

    // --- core column ------------------------------------------------
    const core = coreSpeed(src, r / src.radius, zr);
    let vz = -core; // positive core speed blows downward
    // --- wall jet ---------------------------------------------------
    const jet = wallJet(src, dx, dy, zr);
    let ux = 0;
    let uy = 0;
    if (jet > 0 && r > 1e-6) {
      ux = (dx / r) * jet;
      uy = (dy / r) * jet;
    }
    const mag = Math.hypot(ux, uy, vz);
    if (mag >= bestMag) {
      bestMag = mag;
      out.x = ux;
      out.y = uy;
      out.z = vz;
    }
  }

  // --- deck spill plume -----------------------------------------------
  // Computed outside the source loop: the spill belongs to the deck, not to a
  // single rotor source, and it must be evaluated *below* the source plane
  // (the source loop skips those heights).
  const primary = env.sources[0];
  if (env.deck.elevation > 0.5 && primary) {
    const spill = spillAt(
      {
        cx: env.deck.cx,
        cy: env.deck.cy,
        half: env.deck.half,
        elevation: env.deck.elevation,
        shape: env.deck.shape,
        radius: primary.radius,
        vi2: primary.vi2,
      },
      x,
      y,
      z,
    );
    if (spill) {
      // Replace the (zero) deck contribution with the spill velocity where it
      // is stronger than the current field value.
      if (spill.speed > bestMag) {
        bestMag = spill.speed;
        out.x = spill.ux;
        out.y = spill.uy;
        out.z = spill.vz;
      }
    }
  }

  // --- ambient wind -----------------------------------------------------
  if (env.ambientSpeed > 0) {
    const windTo = compassToUnit(env.ambientFromDeg + 180);
    let speed = ambientProfile(env.ambientSpeed, Math.max(0.4, z - env.deck.elevation * 0.02));
    const shelter = buildingShelter(env, x, y, z, windTo);
    speed *= shelter;
    out.x += windTo.x * speed;
    out.y += windTo.y * speed;
  }

  // Solid volumes block the flow.
  if (insideBuilding(env, x, y, z)) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
  }
  return out;
}

/** Outward distance beyond the deck edge, 0 inside. */
function deckDistance(deck: DeckPlane, x: number, y: number): number {
  const dx = Math.abs(x - deck.cx);
  const dy = Math.abs(y - deck.cy);
  if (deck.shape === 'circle') {
    return Math.max(0, Math.hypot(dx, dy) - deck.half);
  }
  return Math.max(0, dx - deck.half, dy - deck.half);
}

/** 0..1 shelter factor for a point behind a building relative to the wind. */
function buildingShelter(env: FieldEnv, x: number, y: number, z: number, windTo: Vec2): number {
  let f = 1;
  for (const b of env.buildings) {
    if (z > b.z1 + 0.5 || z < 0) continue;
    const rx = x - b.x;
    const ry = y - b.y;
    const along = rx * windTo.x + ry * windTo.y; // downstream distance
    const cross = -rx * windTo.y + ry * windTo.x;
    const halfC = 0.5 * (b.w * Math.abs(windTo.y) + b.d * Math.abs(windTo.x));
    if (along > 0 && along < 9 * b.z1 && Math.abs(cross) < halfC * 1.25) {
      const wake = 0.35 + 0.45 * Math.min(1, along / (9 * b.z1));
      const lateral = smoothstep(1.35 * halfC, 0.65 * halfC, Math.abs(cross));
      f = Math.min(f, 1 - wake * lateral);
    }
  }
  return f;
}

/** Same as velocityAt but without the ambient wind vector (rotor wash only). */
export function jetOnlyAt(env: FieldEnv, x: number, y: number, z: number): Vec3 {
  const full = velocityAt(env, x, y, z);
  if (env.ambientSpeed <= 0) return full;
  const windTo = compassToUnit(env.ambientFromDeg + 180);
  let speed = ambientProfile(env.ambientSpeed, Math.max(0.4, z - env.deck.elevation * 0.02));
  speed *= buildingShelter(env, x, y, z, windTo);
  return { x: full.x - windTo.x * speed, y: full.y - windTo.y * speed, z: full.z };
}

/** Magnitude of the full 3-D velocity at a point. */
export function speedAt(env: FieldEnv, x: number, y: number, z: number): number {
  const v = velocityAt(env, x, y, z);
  return Math.hypot(v.x, v.y, v.z);
}

/**
 * Maximum speed over a person-height band (0.3–1.8 m) around a point, which is
 * what actually pushes a standing person over.
 */
export function personSpeedAt(env: FieldEnv, x: number, y: number, groundZ: number, gust: number, includeAmbient = true): number {
  let best = 0;
  for (let i = 0; i <= 4; i++) {
    const z = groundZ + 0.3 + (i / 4) * 1.5;
    const v = includeAmbient ? velocityAt(env, x, y, z) : jetOnlyAt(env, x, y, z);
    // The overturning/loss-of-footing effect is dominated by the horizontal
    // flow (drag on a standing body); the vertical component still buffets,
    // so it is kept at half weight rather than ignored.
    const s = Math.hypot(v.x, v.y, 0.5 * v.z);
    if (s > best) best = s;
  }
  return best * gust;
}

/**
 * Outer radius (m from the pad centre) at which a sector's person-level peak
 * wind falls to `threshold`, marching outward in 0.25R steps.
 */
export function sectorRadius(
  env: FieldEnv,
  sectorDeg: number,
  thresholdMean: number,
  groundZ: number,
  gust: number,
  maxRadius: number,
  stepMeters: number,
  includeAmbient = true,
): number {
  const dir = compassToUnit(sectorDeg);
  let last = 0;
  for (let r = stepMeters; r <= maxRadius; r += stepMeters) {
    const x = env.deck.cx + dir.x * r;
    const y = env.deck.cy + dir.y * r;
    if (env.deck.elevation > 0 && groundZ < env.deck.elevation - 1) {
      // for the ground plane below a rooftop deck, skip points under the deck
      // footprint only if the deck physically shields the flow
      if (deckDistance(env.deck, x, y) <= 0) continue;
    }
    const v = personSpeedAt(env, x, y, groundZ, gust, includeAmbient);
    if (v >= thresholdMean) last = r;
  }
  return last;
}

/** Sample the peak person-level speed over a disc in plan. */
export function zoneMaxSpeed(
  env: FieldEnv,
  center: Vec2,
  radius: number,
  groundZ: number,
  gust: number,
  includeAmbient = true,
): { max: number; avg: number; fractionOver: number; limit: number } {
  const n = Math.max(9, Math.min(48, Math.round(radius * 2)));
  let max = 0;
  let sum = 0;
  let count = 0;
  let over = 0;
  const limit = 15;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = center.x - radius + ((i + 0.5) / n) * 2 * radius;
      const y = center.y - radius + ((j + 0.5) / n) * 2 * radius;
      const d = Math.hypot(x - center.x, y - center.y);
      if (d > radius) continue;
      const v = personSpeedAt(env, x, y, groundZ, gust, includeAmbient);
      if (v > max) max = v;
      sum += v;
      count++;
      if (v >= limit) over++;
    }
  }
  return { max, avg: count ? sum / count : 0, fractionOver: count ? over / count : 0, limit };
}

/** Disc area helper re-exported for UI readouts. */
export function rotorDiscArea(radius: number): number {
  return discArea(radius);
}

export { discArea, jetPeakHeight };
