import { makeField } from '../../src/physics/assess';
import { velocityAt } from '../../src/physics/field';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
import { compassToUnit, gustFactor } from '../../src/physics/rotorwash';
const sc = SCENARIOS[0]; const pad = sc.pads[0];
const { env, gust } = makeField({ heli: HELICOPTERS[0], site: sc.site, pad, hoverHeight: 8.5, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
const d = compassToUnit(270);
for (const r of [20, 30, 40, 50]) {
  const x = pad.center.x+d.x*r, y = pad.center.y+d.y*r;
  const row: string[] = [];
  for (const z of [0.3,0.6,0.9,1.2,1.5,1.8]) {
    const v = velocityAt(env, x, y, pad.elevation+z);
    row.push(z+':'+Math.hypot(v.x,v.y,0.5*v.z).toFixed(1));
  }
  const vGroundZ = velocityAt(env, x, y, 0.9); // ground plane height (if ground scenario)
  console.log('r',r, row.join(' '), '| at abs 0.9m:', Math.hypot(vGroundZ.x,vGroundZ.y,0.5*vGroundZ.z).toFixed(1));
}
