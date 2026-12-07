/** Assessment pipeline shared by every page: state -> model -> summary. */
import { useEffect, useMemo, useRef } from 'react';
import { assess, makeField } from '../physics/assess';
import { zonesForPlane } from '../physics/planes';
import type { FieldEnv } from '../physics/field';
import { setState, useApp, currentHeli, currentPad, currentSite } from '../app/store';
import type { SimulationResultSummary } from '../data/types';
import type { OrbitCamera } from '../sim/math3d';
import { defaultCamera } from '../sim/scene';

export interface LiveAssessment {
  summary: SimulationResultSummary | null;
  env: FieldEnv | null;
  ready: boolean;
}

/**
 * Recompute the assessment whenever inputs change, coalescing slider drags so
 * the full field is not evaluated 60x per second.
 */
export function useAssessment(): LiveAssessment {
  const heli = currentHeli();
  const pad = currentPad();
  const site = currentSite();
  const hover = useApp((s) => s.hoverHeight);
  const approach = useApp((s) => s.approach);
  const ambientSpeed = useApp((s) => s.ambientSpeed);
  const ambientFromDeg = useApp((s) => s.ambientFromDeg);
  const turbulence = useApp((s) => s.turbulence);
  const summary = useApp((s) => s.summary);
  const env = useApp((s) => s.env);

  const key = useMemo(
    () =>
      JSON.stringify({
        h: heli?.id,
        hd: heli?.rotorDiameter,
        hm: heli?.mtom,
        p: pad?.id,
        pe: pad?.elevation,
        ps: pad?.size,
        pc: pad?.center,
        s: site?.id,
        hover,
        a: approach,
        w: ambientSpeed,
        wd: ambientFromDeg,
        t: turbulence,
        bl: site?.buildings.map((b) => [b.id, b.center.x, b.center.y, b.width, b.depth, b.height]),
        pz: site?.pedestrianZones.map((z) => [z.id, z.center.x, z.center.y, z.radius]),
        lo: site?.looseObjects.map((o) => [o.id, o.position.x, o.position.y, o.mass, o.area]),
      }),
    [heli, pad, site, hover, approach, ambientSpeed, ambientFromDeg, turbulence],
  );

  const timer = useRef<number | null>(null);
  const lastKey = useRef('');
  useEffect(() => {
    if (!heli || !pad || !site) return;
    if (lastKey.current === key) return;
    lastKey.current = key;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      try {
        const { summary: s } = assess({
          heli,
          site,
          pad,
          approach,
          hoverHeight: hover,
          ambientSpeed,
          ambientFromDeg,
          turbulence,
        });
        const field = makeField({ heli, site, pad, approach, hoverHeight: hover, ambientSpeed, ambientFromDeg, turbulence });
        const ground = zonesForPlane({ heli, site, pad, approach, hoverHeight: hover, ambientSpeed, ambientFromDeg, turbulence }, 'ground').zones;
        setState({ summary: s, env: field.env, groundZones: pad.kind === 'rooftop' ? ground : [], dirty: true, saved: false });
      } catch (e) {
        setState({ lastError: (e as Error).message, summary: null, env: null });
      }
    }, 50);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, heli, pad, site, hover, approach, ambientSpeed, ambientFromDeg, turbulence]);

  return { summary, env, ready: !!summary };
}

/** Ensure the orbit camera exists for the current site/pad. */
export function useCamera(): OrbitCamera {
  const camera = useApp((s) => s.camera);
  const pad = currentPad();
  const site = currentSite();
  useEffect(() => {
    if (!pad || !site) return;
    if (!camera) setState({ camera: defaultCamera(site, pad) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pad?.id, site?.id, camera === null]);
  if (camera) return camera;
  return defaultCamera(site ?? EMPTY_SITE, pad ?? EMPTY_PAD);
}

const EMPTY_PAD = {
  id: 'none',
  name: '—',
  kind: 'ground' as const,
  center: { x: 0, y: 0 },
  size: 20,
  shape: 'circle' as const,
  elevation: 0,
  nominatedApproachDeg: 0,
};
const EMPTY_SITE = {
  id: 'none',
  name: '—',
  location: '',
  buildings: [],
  pedestrianZones: [],
  looseObjects: [],
  ambientWindSpeed: 0,
  ambientWindFromDeg: 0,
  turbulence: 0,
};
