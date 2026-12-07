import { makeField, computeZones } from '../../src/physics/assess';
import { personSpeedAt, sectorRadius } from '../../src/physics/field';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
import { compassToUnit, gustFactor } from '../../src/physics/rotorwash';
const sc = SCENARIOS[0]; const pad = sc.pads[0];
const { env, gust } = makeField({ heli: HELICOPTERS[0], site: sc.site, pad, hoverHeight: 8.5, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
for (const ang of [0, 90, 180, 270]) {
  const r15 = sectorRadius(env, ang, 15, pad.elevation, gust, 100, 1, false);
  const r20 = sectorRadius(env, ang, 20, pad.elevation, gust, 100, 1, false);
  const r26 = sectorRadius(env, ang, 26, pad.elevation, gust, 100, 1, false);
  console.log('ang', ang, 'r15', r15, 'r20', r20, 'r26', r26);
}
const zones = computeZones(env, { pad, gust, discRadius: 6.9, ambientSpeed: 5.4 });
console.log(zones.map(z=>z.key+':'+z.radius).join(' '));
// sample speeds at r=30 and 40 for ang 270
for (const r of [20, 30, 40, 50]) {
  const d = compassToUnit(270);
  const v = personSpeedAt(env, pad.center.x+d.x*r, pad.center.y+d.y*r, pad.elevation, gust, false);
  console.log('r',r,'v',v.toFixed(1));
}
