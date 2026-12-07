import { makeField } from '../../src/physics/assess';
import { velocityAt } from '../../src/physics/field';
import { SCENARIOS } from '../../src/data/scenarios';
import { compassToUnit } from '../../src/physics/rotorwash';
const sc = SCENARIOS[0]; const pad = sc.pads[0];
const { env } = makeField({ heli: SCENARIOS[0].pads[0] && (await import('../../src/data/scenarios')).HELICOPTERS[0], site: sc.site, pad, hoverHeight: 8.5, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
console.log('elev', env.deck.elevation, 'half', env.deck.half, 'sources', env.sources.length, 'vi2', env.sources[0]?.vi2);
for (const ang of [0, 90, 180, 270]) {
  const d = compassToUnit(ang);
  for (const r of [17, 18, 20, 24]) {
    const x = pad.center.x+d.x*r, y = pad.center.y+d.y*r;
    const v = velocityAt(env, x, y, 0.9);
    const vg = velocityAt(env, x, y, 0.05);
    console.log('ang',ang,'r',r, 'x',x.toFixed(1),'y',y.toFixed(1), 'spd0.9', Math.hypot(v.x,v.y,v.z).toFixed(2), 'spd0.05', Math.hypot(vg.x,vg.y,vg.z).toFixed(2), 'buildings', env.buildings.length);
  }
}
