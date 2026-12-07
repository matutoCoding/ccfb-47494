import { makeField } from '../../src/physics/assess';
import { velocityAt, personSpeedAt } from '../../src/physics/field';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
import { compassToUnit } from '../../src/physics/rotorwash';
const sc = SCENARIOS[0]; const pad = sc.pads[0];
const { env } = makeField({ heli: HELICOPTERS[0], site: sc.site, pad, hoverHeight: 8.5, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
const d = compassToUnit(0);
for (const r of [18, 24, 30, 36, 45]) {
  const x = pad.center.x+d.x*r, y = pad.center.y+d.y*r;
  const row: string[] = [];
  for (const z of [30, 10, 1.2, 0.9]) {
    const v = velocityAt(env, x, y, z);
    row.push(`z${z}:${Math.hypot(v.x,v.y,0.5*v.z).toFixed(1)}`);
  }
  console.log('r', r, row.join(' '), 'person', personSpeedAt(env, x, y, 0, 1, true).toFixed(1));
}
