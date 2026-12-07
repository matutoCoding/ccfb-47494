import { makeField } from '../../src/physics/assess';
import { velocityAt } from '../../src/physics/field';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
const sc = SCENARIOS[0]; const pad = sc.pads[0]; const heli = HELICOPTERS[0];
const R = heli.rotorDiameter/2;
for (const k of [1, 4, 10]) {
  const { env } = makeField({ heli, site: sc.site, pad, hoverHeight: k*R, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0}, ambientSpeed:0, ambientFromDeg:300, turbulence:0 });
  const src = env.sources[0];
  console.log('--- hover', (k*R).toFixed(1));
  for (const xR of [0.6, 1.0, 1.7, 2.5, 3.2]) {
    const x = src.x + xR*R;
    const v = velocityAt(env, x, pad.center.y, pad.elevation + 0.9);
    console.log('  r/R', xR, 'v', Math.hypot(v.x,v.y,v.z).toFixed(2), 'xy', Math.hypot(v.x,v.y).toFixed(2), 'z', v.z.toFixed(2));
  }
  // and at deck height 0.3m
  const v2 = velocityAt(env, src.x + 1.7*R, pad.center.y, pad.elevation + 0.3);
  console.log('  @0.3m', Math.hypot(v2.x,v2.y,v2.z).toFixed(2));
}
