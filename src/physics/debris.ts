/**
 * Loose-object (FOD) launch and trajectory model.
 *
 * A body sitting on the deck sees the local wash through its own frontal area.
 * It leaves the surface when either the aerodynamic lift beats its weight, or
 * the drag beats static friction. After launch it flies ballistically with
 * quadratic drag in the (slowly varying) local wind field, which is why the
 * CFD-like particle field can be reused unchanged for trajectories.
 *
 * Calibration constants follow typical flat-plate / bluff-body aerodynamics
 * (Cd 0.8–1.3, Cl forced by plate attack angle) — this is a planning aid, not a
 * structural certification.
 */
import { velocityAt, type FieldEnv } from './field';
import type { LooseObjectSpec, DebrisTrajectory } from '../data/types';

const AIR = 1.225;

/** Effective drag coefficient for a body at an arbitrary attitude. */
function cdFor(kind: LooseObjectSpec['kind']): number {
  switch (kind) {
    case 'cover':
      return 1.1; // flat sheet, normal to the flow
    case 'bin':
      return 0.85; // bluff body
    case 'cone':
      return 0.6; // conical, self-aligning
    case 'tarp':
      return 1.25; // flexible sheet, always perpendicular
    case 'cart':
      return 1.0; // frame + flat panel
  }
}

/** Static friction coefficient defaults if the object spec leaves it at 0. */
function frictionOf(o: LooseObjectSpec): number {
  return o.friction > 0 ? o.friction : 0.35;
}

export interface ExposureSample {
  speed: number;
  /** speed band at the object's own height and location */
  height: number;
}

/**
 * Air speed acting on the body, sampled over its own height so a cover lying
 * on the deck and a tarpaulin draped over a railing see realistic values.
 */
export function objectExposure(env: FieldEnv, o: LooseObjectSpec, deckZ: number, gust: number): ExposureSample {
  const h = Math.max(0.15, 0.55);
  const z = deckZ + h;
  const v = velocityAt(env, o.position.x, o.position.y, z);
  const speed = Math.hypot(v.x, v.y) * gust;
  return { speed, height: h };
}

export interface LaunchCriterion {
  launched: boolean;
  reason: string;
  drag: number;
  lift: number;
  friction: number;
  weight: number;
  /** ratio of drag to friction+weight resistance */
  margin: number;
}

/** Decide whether the object is blown away at the sampled air speed. */
export function launchCheck(o: LooseObjectSpec, speed: number): LaunchCriterion {
  const q = 0.5 * AIR * speed * speed;
  const cd = cdFor(o.kind) * (o.dragCoefficient > 0 ? o.dragCoefficient : 1);
  const drag = q * o.area * cd;
  // A flat/light body also generates lift from the attachment flow: covers and
  // tarps are modelled with a fixed lift coefficient, others with 0.25.
  const cl = o.kind === 'cover' || o.kind === 'tarp' ? 0.62 : 0.25;
  const lift = q * o.area * cl;
  const weight = o.mass * 9.80665;
  const friction = frictionOf(o) * Math.max(0, weight - lift);
  const margin = drag / Math.max(1e-6, weight * 0.5 + friction);
  if (o.tethered) {
    return { launched: false, reason: '系留固定，未脱落', drag, lift, friction, weight, margin };
  }
  if (lift > weight * 0.92) {
    return { launched: true, reason: '气动升力超过自重，直接掀起', drag, lift, friction, weight, margin };
  }
  if (drag > friction) {
    return { launched: true, reason: '气动阻力超过摩擦力，被吹离甲板', drag, lift, friction, weight, margin };
  }
  if (margin > 0.75) {
    return { launched: false, reason: '接近失稳但尚未脱离', drag, lift, friction, weight, margin };
  }
  return { launched: false, reason: '风速不足以吹动', drag, lift, friction, weight, margin };
}

/**
 * Integrate the flight path. Initial velocity is taken as the local wind
 * direction with a fraction of the local speed (bodies accelerate over a
 * short ground run before leaving the surface).
 */
export function simulateDebris(
  env: FieldEnv,
  o: LooseObjectSpec,
  deckZ: number,
  gust: number,
  bounds: { cx: number; cy: number; half: number },
): DebrisTrajectory {
  const ex = objectExposure(env, o, deckZ, gust);
  const chk = launchCheck(o, ex.speed);
  const base: DebrisTrajectory = {
    objectId: o.id,
    name: o.name,
    kind: o.kind,
    launched: chk.launched,
    launchSpeed: 0,
    exposureSpeed: ex.speed,
    maxHeight: 0,
    flightDistance: 0,
    points: [],
    outcome: chk.launched ? '' : chk.reason,
  };
  if (!chk.launched) return base;

  const v0 = velocityAt(env, o.position.x, o.position.y, deckZ + ex.height);
  const dir = Math.atan2(v0.y, v0.x);
  const launch = 0.82 * ex.speed;
  let px = o.position.x;
  let py = o.position.y;
  let pz = deckZ + ex.height;
  let vx = Math.cos(dir) * launch;
  let vy = Math.sin(dir) * launch;
  let vz = 0.12 * launch + (chk.lift > chk.weight ? 0.12 * launch : 0);
  const mass = o.mass;
  const area = o.area;
  const cd = cdFor(o.kind) * (o.dragCoefficient > 0 ? o.dragCoefficient : 1);
  const k = (0.5 * AIR * area * cd) / mass;
  const dt = 0.04;
  const pts: Array<{ x: number; y: number; z: number }> = [{ x: px, y: py, z: pz }];
  let maxH = ex.height;
  let travelled = 0;
  let outcome = '';

  for (let step = 0; step < 900; step++) {
    const w = velocityAt(env, px, py, Math.max(0.05, pz));
    const rx = vx - w.x;
    const ry = vy - w.y;
    const rz = vz - w.z;
    const rel = Math.hypot(rx, ry, rz);
    const ax = -k * rel * rx;
    const ay = -k * rel * ry;
    const az = -k * rel * rz - 9.80665;
    vx += ax * dt;
    vy += ay * dt;
    vz += az * dt;
    px += vx * dt;
    py += vy * dt;
    pz += vz * dt;
    travelled += Math.hypot(vx, vy, vz) * dt;
    if (pz - deckZ > maxH) maxH = pz - deckZ;

    if (pz <= (deckZ > 0 && insidePad(px, py, bounds) ? deckZ + 0.05 : 0.05)) {
      pz = deckZ > 0 && insidePad(px, py, bounds) ? deckZ + 0.05 : 0.05;
      pts.push({ x: px, y: py, z: pz });
      outcome =
        deckZ > 0 && insidePad(px, py, bounds)
          ? '落在甲板范围内'
          : deckZ > 0
            ? `坠落到楼顶以下（落差 ${deckZ.toFixed(1)} m）`
            : '落在场地地面';
      break;
    }
    if (Math.hypot(px - bounds.cx, py - bounds.cy) > bounds.half * 1.8) {
      pts.push({ x: px, y: py, z: pz });
      outcome = '飞出评估边界';
      break;
    }
    if (step % 3 === 0) pts.push({ x: px, y: py, z: pz });
  }
  if (!outcome) outcome = '仍处于空中（未在模拟时长内落地）';

  base.launchSpeed = launch;
  base.maxHeight = maxH;
  base.flightDistance = travelled;
  base.points = pts;
  base.outcome = outcome;
  return base;
}

function insidePad(x: number, y: number, bounds: { cx: number; cy: number; half: number }): boolean {
  return Math.abs(x - bounds.cx) <= bounds.half && Math.abs(y - bounds.cy) <= bounds.half;
}

/** Debris exposure at the loose objects' deck positions for a hover height. */
export function exposureAt(env: FieldEnv, o: LooseObjectSpec, deckZ: number, gust: number): number {
  return objectExposure(env, o, deckZ, gust).speed;
}
