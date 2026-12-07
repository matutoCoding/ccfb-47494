import { makeField } from '../../src/physics/assess';
import { personSpeedAt, jetOnlyAt } from '../../src/physics/field';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
import { compassToUnit, gustFactor } from '../../src/physics/rotorwash';
const sc = SCENARIOS[0]; const pad = sc.pads[0];
const { env, gust } = makeField({ heli: HELICOPTERS[0], site: sc.site, pad, hoverHeight: 9, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
console.log('gust', gust.toFixed(2), 'ambient', env.ambientSpeed, 'deckElev', pad.elevation, 'sources', env.sources.length);
for (const ang of [0, 90, 180, 270]) {
  const row: string[] = [];
  for (let r = 6; r <= 96; r += 6) {
    const d = compassToUnit(ang);
    const x = pad.center.x + d.x*r, y = pad.center.y + d.y*r;
    const v = personSpeedAt(env, x, y, pad.elevation, gust, true);
    const j = personSpeedAt(env, x, y, pad.elevation, gust, false);
    row.push(`${r}:${v.toFixed(1)}/${j.toFixed(1)}`);
  }
  console.log('ang', ang, row.join(' '));
}
