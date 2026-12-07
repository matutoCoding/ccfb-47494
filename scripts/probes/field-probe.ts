import { makeField, peakGroundWind, deckHalfFor } from '../../src/physics/assess';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
import { velocityAt, personSpeedAt } from '../../src/physics/field';
import { gustFactor, inducedVelocity } from '../../src/physics/rotorwash';
const sc = SCENARIOS[0]; const pad = sc.pads[0];
const { env, spec, gust } = makeField({ heli: HELICOPTERS[0], site: sc.site, pad, hoverHeight: 6, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
console.log('deckHalf', deckHalfFor(pad), 'vi2', 2*inducedVelocity(spec), 'gust', gust);
// radial scan on deck at 0.9m for the primary source only
const src = env.sources[0];
for (let rR=0.5; rR<=14; rR+=0.5) {
  const r = rR*src.radius;
  const v = velocityAt(env, src.x + r, src.y, pad.elevation + 0.9);
  console.log('r/R', rR.toFixed(1), 'v', Math.hypot(v.x,v.y,v.z).toFixed(2), 'vz', v.z.toFixed(2), 'vxy', Math.hypot(v.x,v.y).toFixed(2));
}
console.log('peakGroundWind 5R', peakGroundWind(env,{pad,gust, discRadius: 6.9}));
const pz = sc.site.pedestrianZones[3];
console.log(pz.name, 'at', pz.center, 'speed', personSpeedAt(env, pz.center.x, pz.center.y, 0, gust));
for (const z of [0.3,0.6,0.9,1.2,1.5,1.8]) { const v = velocityAt(env, pz.center.x, pz.center.y, z); console.log(' z',z, Math.hypot(v.x,v.y,v.z).toFixed(2), 'xy', Math.hypot(v.x,v.y).toFixed(2)); }
