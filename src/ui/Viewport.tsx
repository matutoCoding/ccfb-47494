/**
 * 3-D viewport component: owns the canvas, the orbit camera, the render loop
 * and the WebGPU renderer instance. Rendering state is pushed in from the app
 * whenever the assessment changes.
 */
import { useEffect, useRef, useState } from 'react';
import { DownwashRenderer } from '../sim/renderer';
import { buildSiteMesh } from '../sim/scene';
import { orbitEye, clamp } from '../sim/math3d';
import { setState, useApp } from '../app/store';
import type { FieldEnv } from '../physics/field';
import type { HazardZone, PadSpec, SiteSpec, DebrisTrajectory } from '../data/types';
import type { OrbitCamera } from '../sim/math3d';
import { PlanFallback } from './PlanFallback';

export interface ViewportInputs {
  site: SiteSpec;
  pad: PadSpec;
  env: FieldEnv | null;
  zones: HazardZone[];
  debris: DebrisTrajectory[];
  pedestrianSpeeds: Record<string, number>;
  approachFromDeg: number;
  hoverHeight: number;
  camera: OrbitCamera;
}

export function Viewport(props: { inputs: ViewportInputs; compact?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<DownwashRenderer | null>(null);
  const camRef = useRef<OrbitCamera>(props.inputs.camera);
  const inputsRef = useRef(props.inputs);
  const needsMesh = useRef(true);
  const [fallback, setFallback] = useState(false);
  const [reason, setReason] = useState('');
  const playing = useApp((s) => s.playing);
  const particles = useApp((s) => s.particleCount);
  const showParticles = useApp((s) => s.showParticles);
  const gpuReady = useApp((s) => s.gpuReady);

  inputsRef.current = props.inputs;
  camRef.current = props.inputs.camera;

  // init GPU once
  useEffect(() => {
    let disposed = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const r = new DownwashRenderer(canvas);
    rendererRef.current = r;
    r.init().then((ok) => {
      if (disposed) return;
      setState({ gpuReady: ok, gpuReason: r.reason });
      if (!ok) {
        setFallback(true);
        setReason(r.reason);
      }
    });
    return () => {
      disposed = true;
      r.destroy();
      rendererRef.current = null;
    };
  }, []);

  // rebuild static geometry when the scene definition changes
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    // wait until the GPU device is actually up (the first effect run happens
    // before init() resolves)
    const tryUpload = () => {
      if (!r.ready) {
        requestAnimationFrame(tryUpload);
        return;
      }
      uploadAll(r, props.inputs, camRef.current, particles, playing);
    };
    tryUpload();
  }, [props.inputs.site, props.inputs.pad, props.inputs.zones, props.inputs.debris, props.inputs.pedestrianSpeeds, gpuReady, particles]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const uploadAll = (r: DownwashRenderer, i: ViewportInputs, cam: OrbitCamera, particleCount: number, isPlaying: boolean) => {
    const mesh = buildSiteMesh({
      site: i.site,
      pad: i.pad,
      zones: i.zones,
      pedestrianSpeeds: i.pedestrianSpeeds,
    });
    r.uploadMesh(mesh);
    r.uploadDebris(i.debris, i.pad.elevation);
    r.uploadApproach(i.pad, i.approachFromDeg, Math.max(2.4 * (i.site.buildings[0]?.height ?? 30), 34), 0);
    r.resetParticles({
      site: i.site,
      pad: i.pad,
      env: i.env ?? fallbackEnv(i.pad),
      zones: i.zones,
      debris: i.debris,
      approachFromDeg: i.approachFromDeg,
      corridorLength: 34,
      hoverHeight: i.hoverHeight,
      camera: cam,
      particleCount,
      playing: isPlaying,
    });
    needsMesh.current = false;
  };

  // render loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let n = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = now - last;
      last = now;
      const r = rendererRef.current;
      if (!r || !r.ready) return;
      const i = inputsRef.current;
      acc += dt;
      n++;
      if (acc > 500) {
        setState({ fps: Math.round((n * 1000) / acc) });
        acc = 0;
        n = 0;
      }
      r.frame(
        {
          site: i.site,
          pad: i.pad,
          env: i.env ?? fallbackEnv(i.pad),
          zones: i.zones,
          debris: i.debris,
          approachFromDeg: i.approachFromDeg,
          corridorLength: 34,
          hoverHeight: i.hoverHeight,
          camera: camRef.current,
          particleCount: showParticles ? particles : 0,
          playing,
        },
        dt,
        now / 1000,
      );
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, particles, showParticles]);

  // pointer orbit + wheel zoom + drag pan
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let drag: { x: number; y: number; mode: 'orbit' | 'pan'; button: number } | null = null;
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, mode: e.button === 2 || e.shiftKey ? 'pan' : 'orbit', button: e.button };
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const c = camRef.current;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.mode === 'orbit') {
        c.yaw -= dx * 0.008;
        c.pitch = clamp(c.pitch + dy * 0.006, 0.02, 1.45);
      } else {
        const eye = orbitEye(c);
        const fx = c.target.x - eye.x;
        const fy = c.target.y - eye.y;
        const l = Math.hypot(fx, fy) || 1;
        const k = c.distance * 0.0016;
        // drag right moves the target left along the camera's horizontal right axis
        c.target.x -= (-fy / l) * dx * k;
        c.target.y -= fx / l * dx * k;
        c.target.z += dy * k * 0.8;
      }
      setState({ camera: { ...c } });
      e.preventDefault();
    };
    const up = () => {
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      const c = camRef.current;
      c.distance = clamp(c.distance * Math.pow(1.0012, e.deltaY), 6, 900);
      setState({ camera: { ...c } });
      e.preventDefault();
    };
    const ctx = (e: Event) => e.preventDefault();
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('contextmenu', ctx);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('contextmenu', ctx);
    };
  }, []);

  if (fallback) {
    return <PlanFallback inputs={props.inputs} reason={reason} />;
  }

  return (
    <>
      <canvas ref={canvasRef} className="viewport" />
      {!gpuReady && (
        <div className="viewport-overlay" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="hud" style={{ pointerEvents: 'none' }}>
            <div className="gpu-badge"><span className="dot" style={{ background: 'var(--amber)' }} />初始化 WebGPU…</div>
          </div>
        </div>
      )}
    </>
  );
}

/** Empty env used before the first assessment lands. */
function fallbackEnv(pad: PadSpec): FieldEnv {
  return {
    sources: [{ x: pad.center.x, y: pad.center.y, baseZ: pad.elevation, hover: 6, radius: 6, vi2: 20 }],
    ambientSpeed: 0,
    ambientFromDeg: 0,
    turbulence: 0,
    buildings: [],
    deck: { cx: pad.center.x, cy: pad.center.y, half: pad.size / 2, elevation: pad.elevation, shape: pad.shape },
    rho: 1.225,
  };
}
