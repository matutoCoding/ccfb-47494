import { assess } from '../../src/physics/assess';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
const sc = SCENARIOS[0]; const pad = sc.pads[0]; const heli = HELICOPTERS[0];
const R = heli.rotorDiameter/2;
for (const k of [0.5,0.75,1,1.25,1.5,2,3,4,5,6,8,10]) {
  const h = k*R;
  const { summary: s } = assess({ heli, site: sc.site, pad, hoverHeight: h, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0}, ambientSpeed:0, ambientFromDeg:300, turbulence:0 });
  console.log(k.toFixed(2)+'R', (h).toFixed(1)+'m', 'deckPeak', s.peakGroundSpeed.toFixed(2), 'Vh', (s.downwash2Vi/2).toFixed(2), 'ratio', (s.peakGroundSpeed/(s.downwash2Vi/2)).toFixed(2));
}
