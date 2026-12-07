import { DownwashRenderer } from '../../src/sim/renderer';
import { buildSiteMesh, defaultCamera } from '../../src/sim/scene';
import { assess } from '../../src/physics/assess';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';

const canvas = document.createElement('canvas');
canvas.width = 960; canvas.height = 600;
Object.defineProperty(canvas, 'clientWidth', { value: 960 });
Object.defineProperty(canvas, 'clientHeight', { value: 600 });
document.body.appendChild(canvas);

const r = new DownwashRenderer(canvas);
const ok = await r.init();
console.log('init', ok, r.reason);
if (!ok) { window.__probe = { ok, reason: r.reason }; throw new Error(r.reason); }
const sc = SCENARIOS[0]; const pad = sc.pads[0]; const heli = HELICOPTERS[0];
const { summary, env } = assess({ heli, site: sc.site, pad, hoverHeight: 7, approach: { fromDeg: 350, descentAngle: 6, thresholdSpeed: 4, offset: 0 }, ambientSpeed: sc.site.ambientWindSpeed, ambientFromDeg: sc.site.ambientWindFromDeg, turbulence: sc.site.turbulence });
const speeds: Record<string, number> = {};
for (const p of summary.pedestrians) speeds[p.zoneId] = p.speed;
const mesh = buildSiteMesh({ site: sc.site, pad, zones: summary.zones, pedestrianSpeeds: speeds });
r.uploadMesh(mesh);
r.uploadDebris(summary.debris, pad.elevation);
r.uploadApproach(pad, 350, 40, 0);
const inputs = { site: sc.site, pad, env, zones: summary.zones, debris: summary.debris, approachFromDeg: 350, corridorLength: 40, hoverHeight: 7, camera: defaultCamera(sc.site, pad), particleCount: 200000, playing: true };
r.resetParticles(inputs);
const t0 = performance.now();
let frames = 0;
for (let i = 0; i < 12; i++) { r.frame(inputs, 16.7, (i*16.7)); frames++; }
// wait for GPU to finish
await r.device!.queue.onSubmittedWorkDone();
const t1 = performance.now();
console.log('frames', frames, 'ms/frame', ((t1-t0)/frames).toFixed(2));
window.__probe = { ok: true, reason: '', msPerFrame: (t1-t0)/frames, particles: 200000, triangles: mesh.vertices.length/10 };
