/** Interactive plan canvas wrapper around drawPlan (used by the sim + zones pages). */
import { useEffect, useRef, useState } from 'react';
import { drawPlan } from './PlanFallback';
import type { HazardZone, PadSpec, SiteSpec, DebrisTrajectory } from '../data/types';

export function PlanCanvas(props: {
  site: SiteSpec;
  pad: PadSpec;
  zones: HazardZone[];
  groundZones?: HazardZone[];
  plane?: 'deck' | 'ground';
  debris: DebrisTrajectory[];
  speeds: Record<string, number>;
  approachDeg: number;
  showDebris: boolean;
  showZones: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const canvas = canvasRef.current;
    const box = wrapRef.current;
    if (!canvas || !box) return;
    let raf = 0;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = box.clientWidth;
      const h = box.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPlan(ctx, w, h, {
        site: props.site,
        pad: props.pad,
        zones: props.zones,
        groundZones: props.groundZones,
        plane: props.plane,
        debris: props.debris,
        pedestrianSpeeds: props.speeds,
        approachFromDeg: props.approachDeg,
        showDebris: props.showDebris,
        showZones: props.showZones,
      }, { zoom });
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [props.site, props.pad, props.zones, props.debris, props.speeds, props.approachDeg, props.showDebris, props.showZones, zoom]);

  return (
    <div className="fallback2d" ref={wrapRef} style={{ position: 'absolute' }}>
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%' }} />
      <div className="hud br" style={{ pointerEvents: 'auto' }}>
        <div className="viewport-tools">
          <button className="btn sm icon" onClick={() => setZoom((z) => Math.min(3.5, z * 1.25))} title="放大">＋</button>
          <button className="btn sm icon" onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))} title="缩小">－</button>
          <span className="xs mono faint" style={{ alignSelf: 'center', padding: '0 4px' }}>{zoom.toFixed(2)}×</span>
        </div>
      </div>
    </div>
  );
}
