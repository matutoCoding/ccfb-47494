import { makeField } from '../../src/physics/assess';
import { personSpeedAt } from '../../src/physics/field';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
import { compassToUnit } from '../../src/physics/rotorwash';
const sc = SCENARIOS[0]; const pad = sc.pads[0];
const { env } = makeField({ heli: HELICOPTERS[0], site: sc.site, pad, hoverHeight: 8.5, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
console.log('deck half', env.deck.half, 'elev', env.deck.elevation);
for (const ang of [0, 90, 180, 270]) {
  const d = compassToUnit(ang);
  const row: string[] = [];
  for (const r of [18, 24, 30, 36, 45, 60]) {
    const x = pad.center.x+d.x*r, y = pad.center.y+d.y*r;
    row.push(`${r}:${personSpeedAt(env, x, y, 0, 1, true).toFixed(1)}`);
  }
  console.log('ang',ang, row.join(' '));
}
