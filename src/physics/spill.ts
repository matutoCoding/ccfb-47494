/**
 * Rooftop/raised-deck spill model.
 *
 * The wall jet the rotor builds on the deck runs outward, passes the deck edge,
 * and continues as a horizontal plume that bends down under its own momentum.
 * It does NOT decay exponentially with deck height — that would make a 50 m
 * hospital roof harmless at ground level, contrary to every recorded rooftop
 * pad incident (and to this very scenario: a condenser cover blown off a roof).
 *
 * Model:
 *  1. the plume leaves the edge at the deck wall-jet speed V_e (the wall-jet
 *     value at the edge radius on the roof);
 *  2. it keeps its momentum: dilution over the fall is mild, scaling as
 *     1/√(1 + drop/3R) (entrained air across the bending plume);
 *  3. it slows as it travels outward from the edge (e-folding ≈ 2.4R);
 *  4. the vertical component ramps up as the plume turns down.
 *
 * Only the region downstream of the edge AND below the deck plane is affected;
 * the deck-level wall jet itself is untouched.
 */
import { radialShape } from './rotorwash';

export interface SpillGeometry {
  cx: number;
  cy: number;
  half: number;
  elevation: number;
  shape: 'circle' | 'square';
  /** rotor radius */
  radius: number;
  /** 2Vi */
  vi2: number;
}

/** Outward distance beyond the deck edge (0 inside the deck footprint). */
export function spillEdgeDistance(g: SpillGeometry, x: number, y: number): number {
  const dx = Math.abs(x - g.cx);
  const dy = Math.abs(y - g.cy);
  if (g.shape === 'circle') return Math.max(0, Math.hypot(dx, dy) - g.half);
  return Math.max(0, dx - g.half, dy - g.half);
}

/** Velocity of the deck spill plume at a point, or null if not in it. */
export function spillAt(
  g: SpillGeometry,
  x: number,
  y: number,
  z: number,
): { speed: number; ux: number; uy: number; vz: number } | null {
  if (g.elevation < 0.5) return null;
  if (z >= g.elevation - 0.15) return null;
  const edge = spillEdgeDistance(g, x, y);
  if (edge <= 0) return null;

  // Wall-jet speed at the roof edge. `half` is the deck half-extent, which is
  // a fraction of the rotor span for a rooftop pad, so the edge sits close to
  // the rotor axis and sees a strong jet.
  const edgeR = Math.max(0.5, Math.min(6, Math.max(1, g.half) / g.radius));
  const edgeSpeed = g.vi2 * 0.88 * radialShape(edgeR);

  const drop = g.elevation - z;
  const dilution = 1 / Math.sqrt(1 + drop / (3 * g.radius));
  const outwardDecay = Math.exp(-edge / (2.4 * g.radius));
  const turn = Math.min(1, drop / Math.max(4, g.elevation * 0.3));
  // Downward re-attachment close to the tower foot: the impinging plume
  // spreads out fast, so the speed right at the base is slightly higher.
  const nearWall = 1 + 0.25 * Math.exp(-edge / (1.4 * g.radius)) * Math.min(1, turn);
  const speed = edgeSpeed * 0.9 * dilution * outwardDecay * nearWall;

  const rx = x - g.cx;
  const ry = y - g.cy;
  const rl = Math.max(1e-6, Math.hypot(rx, ry));
  return {
    speed,
    ux: (rx / rl) * speed,
    uy: (ry / rl) * speed,
    vz: -speed * 0.55 * turn,
  };
}
