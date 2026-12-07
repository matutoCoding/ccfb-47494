/**
 * Working-plane helpers. A rooftop pad's hazard zones live on the deck; its
 * pedestrians live on the ground, where only the spill plume reaches. Both
 * planes are computed so the report can state each honestly.
 */
import { computeZones, type BuildFieldArgs, makeField } from '../physics/assess';
import type { HazardZone } from '../data/types';

export type Plane = 'deck' | 'ground';

export function zonesForPlane(args: BuildFieldArgs, plane: Plane): { zones: HazardZone[]; gust: number } {
  const { env, gust } = makeField(args);
  const pad = { ...args.pad, elevation: plane === 'deck' ? args.pad.elevation : 0 };
  const zones = computeZones(env, {
    pad,
    gust,
    discRadius: args.heli.rotorDiameter / 2,
    ambientSpeed: args.ambientSpeed ?? args.site.ambientWindSpeed,
  });
  return { zones, gust };
}
