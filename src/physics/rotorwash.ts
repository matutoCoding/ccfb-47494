/**
 * Rotor downwash / outwash engineering model.
 *
 * Assembled from momentum theory plus measured behaviour reported in:
 *  - NASA LaRC T613 / "Experimental Investigation of Rotorcraft Outwash in
 *    Ground Effect" (Tanner et al.): the wall-jet peak mean speed is ≈1.9-2.0
 *    times the hover inflow Vh, occurs at r/R ≈ 1.7–1.8, and its peak height
 *    rises from ≈0.02R (low hover) to ≈0.08R (high hover).
 *  - CAA "Rotorcraft Downwash and Outwash (Surface Level Heliports)" /
 *    Ferguson "Rotorwash Analysis Handbook" / Preston RoWFoot: tabulated
 *    outwash radii for peak winds of 40/60/72/80 km/h at a 1R hover, and
 *    personnel limits of 15 m/s (caution) and 20 m/s (hazard).
 *
 * The outwash radius calibration below reproduces those tabulated radii to
 * within a few percent (see CALIBRATION.md and scripts/calibrate.mjs).
 */

export const G = 9.80665;

/** ISA sea-level, 15 °C air density. */
export const RHO_REF = 1.225;

export interface Vec2 {
  x: number;
  y: number;
}

export function compassToUnit(deg: number): Vec2 {
  const a = (deg * Math.PI) / 180;
  // 0° = north (+y), 90° = east (+x).
  return { x: Math.sin(a), y: Math.cos(a) };
}

/** Air density from temperature (°C), pressure altitude (m) and QNH (hPa). */
export function airDensity(tempC: number, elevationM = 0, qnhHpa = 1013.25): number {
  const t = 288.15 - 0.0065 * elevationM;
  const p = qnhHpa * 100 * Math.pow(t / 288.15, 5.2559);
  return p / (287.05 * (tempC + 273.15));
}

export interface RotorSpec {
  /** rotor radius, m */
  radius: number;
  /** hovering mass, kg */
  massKg: number;
  /** air density kg/m³ */
  rho: number;
}

export function discArea(radius: number): number {
  return Math.PI * radius * radius;
}

export function diskLoading(spec: RotorSpec): number {
  return spec.massKg / discArea(spec.radius);
}

/** Momentum-theory hover inflow through the disc, m/s (HOGE). */
export function inducedVelocity(spec: RotorSpec): number {
  const w = spec.massKg * G;
  const a = discArea(spec.radius);
  return Math.sqrt(w / (2 * spec.rho * a));
}

/** Thrust per unit disc area, N/m². */
export function thrustPerArea(spec: RotorSpec): number {
  return (spec.massKg * G) / discArea(spec.radius);
}

/**
 * Outwash strength factor G(s), s = hub height above deck / rotor radius.
 * G(1) = 1.0 anchors the model to the measured ≈2·Vh wall-jet peak at a 1R
 * hover (NASA T613 and the CAA/Ferguson outwash radius tables). Below 1R the
 * formation is incomplete (recirculation over the deck), above ≈1.3R the jet
 * thickens and its peak speed falls, so the worst ground wash is at roughly
 * one rotor radius above the deck — the same plateau the CAA tables use.
 */
export function groundSpeedFactor(s: number): number {
  const sc = Math.max(s, 0.02);
  const l = Math.log(sc); // 0 at s = 1R
  // Inside GE (s < 1) the ground jet is fully established; the wash stays
  // strong down to about a quarter rotor radius (rotor practically scraping
  // the deck) so the inner log-normal width is wider than the outer one.
  // Outside GE the jet spreads and entrains air; it is still measurable near
  // 4R and essentially gone by ~8R (the 10-diameter rule).
  const sigma = l <= 0 ? 1.15 : 0.85;
  return Math.exp(-0.5 * (l / sigma) * (l / sigma));
}

/**
 * Radial shape P(x), x = distance from the rotor axis in rotor radii.
 * Peaks at x = 1.7 (NASA T613) then decays; the decay is fitted to the
 * CAA/Ferguson outwash radius tables (peak 20 m/s at ~5.4R, 11.1 m/s at
 * ~8.9R for a 30 m/s peak at a 1R hover).
 */
export function radialShape(x: number): number {
  const xr = Math.max(0.02, x);
  const growth = Math.pow(xr / 1.7, 0.325);
  const decay = Math.exp(-0.21 * Math.abs(xr - 1.7));
  const far = Math.exp(-Math.pow(xr / 16, 6));
  const core = Math.min(1, Math.pow(xr / 0.85, 1.6));
  return Math.max(0, growth * decay * far * core);
}

/** Height of the wall-jet velocity peak above the deck, in radii. */
export function jetPeakHeight(s: number): number {
  return 0.02 + 0.06 * Math.max(0, Math.min(1, (s - 0.85) / 1.25));
}

/**
 * Vertical distribution of the wall jet (z above deck, in radii).
 * Below the peak the boundary layer drops off steeply; above it the profile is
 * broad (standing people and loose objects sit inside the outer jet).
 */
export function jetVerticalProfile(zOverR: number, s: number): number {
  const zp = jetPeakHeight(s);
  const inner = 0.11 + 0.015 * Math.min(s, 3);
  const outer = 0.36 + 0.05 * Math.min(s, 3);
  if (zOverR <= 0) return Math.exp(-0.5 * Math.pow(zp / inner, 2));
  const dz = zOverR - zp;
  if (dz >= 0) return Math.exp(-Math.pow(dz / outer, 1.2));
  return Math.exp(-Math.pow(dz / inner, 2));
}

/** Mean wall-jet speed on the deck at radius r (m from rotor axis). */
export function wallJetMean(spec: RotorSpec, s: number, rMeters: number): number {
  return 2 * inducedVelocity(spec) * groundSpeedFactor(s) * radialShape(rMeters / spec.radius);
}

/** Peak mean ground wind over the standing-person band 0.3–1.8 m. */
export function peakPersonLevelMean(spec: RotorSpec, s: number): number {
  const vi2 = 2 * inducedVelocity(spec);
  const rMax = 8 * spec.radius;
  let best = 0;
  for (let i = 1; i <= 48; i++) {
    const r = (i / 48) * rMax;
    const m = vi2 * groundSpeedFactor(s) * radialShape(r / spec.radius);
    for (let j = 0; j <= 6; j++) {
      const z = 0.3 + (j / 6) * 1.5;
      const v = m * jetVerticalProfile(z / spec.radius, s);
      if (v > best) best = v;
    }
  }
  return best;
}

/** Ambient mean wind at height z above the reference surface (power law). */
export function ambientProfile(speed10: number, zMeters: number, exponent = 0.16): number {
  const z = Math.max(0.1, zMeters);
  return speed10 * Math.pow(z / 10, exponent);
}

/** Peak (gust) factor from turbulence intensity. */
export function gustFactor(turbulence: number): number {
  const ti = Math.max(0, Math.min(0.4, turbulence));
  return 1 + 1.85 * ti;
}

/**
 * Personnel / equipment peak-wind limits (m/s). Caution 15 m/s (54 km/h) and
 * hazard 20 m/s (72 km/h) are Ferguson's limits adopted by the CAA; 26 m/s
 * (≈94 km/h) is the "completely unsuitable / debris launch" band used for the
 * innermost ring and for loose-object assessment.
 */
export const PERSONNEL_LIMITS = {
  comfort: 15,
  caution: 20,
  hazard: 26,
} as const;

/**
 * Invert the radial profile to find the distance (m) where the peak ground
 * speed (mean × gust + ambient contribution) drops below `thresholdMs`.
 * `ambientAdd` is the ambient wind speed added along the worst-case sector.
 */
export function hazardZoneRadius(
  spec: RotorSpec,
  s: number,
  thresholdMs: number,
  gust: number,
  ambientAdd = 0,
  zAboveDeck: number | null = null,
): number {
  let peak = 2 * inducedVelocity(spec) * groundSpeedFactor(s);
  peak *= zAboveDeck === null ? 1 : jetVerticalProfile(zAboveDeck / spec.radius, s);
  const targetMean = thresholdMs / Math.max(1, gust) - ambientAdd * 0.85;
  if (targetMean >= peak) return 0;
  if (targetMean <= 0) return 12 * spec.radius;
  const ratio = targetMean / peak;
  let lo = 1.7;
  let hi = 16;
  if (radialShape(hi) > ratio) return hi * spec.radius;
  for (let i = 0; i < 64; i++) {
    const mid = 0.5 * (lo + hi);
    if (radialShape(mid) > ratio) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi) * spec.radius;
}

/** Speed at a point on the deck (jet only), including the vertical profile. */
export function deckJetSpeed(
  spec: RotorSpec,
  s: number,
  rMeters: number,
  zAboveDeck: number,
): number {
  return wallJetMean(spec, s, rMeters) * jetVerticalProfile(zAboveDeck / spec.radius, s);
}
