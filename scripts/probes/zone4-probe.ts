import { makeField } from '../../src/physics/assess';
import { personSpeedAt, jetOnlyAt } from '../../src/physics/field';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
import { compassToUnit } from '../../src/physics/rotorwash';
const sc = SCENARIOS[0]; const pad = sc.pads[0];
const { env, gust } = makeField({ heli: HELICOPTERS[0], site: sc.site, pad, hoverHeight: 8.5, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
const d = compassToUnit(270);
for (const r of [20, 30, 40, 50]) {
  const x = pad.center.x+d.x*r, y = pad.center.y+d.y*r;
  const vTrue = personSpeedAt(env, x, y, pad.elevation, gust, true);
  const vFalse = personSpeedAt(env, x, y, pad.elevation, gust, false);
  const jz = jetOnlyAt(env, x, y, pad.elevation+0.3);
  console.log('r', r, 'amb', vTrue.toFixed(1), 'wash', vFalse.toFixed(1), 'jet@0.3 z', Math.hypot(jz.x,jz.y,0.5*jz.z).toFixed(1), 'gust', gust.toFixed(2));
}
