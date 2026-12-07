import { assess } from '../../src/physics/assess';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
const heli = HELICOPTERS[0];
const sc = SCENARIOS[0];
const pad = sc.pads[0];
console.log('R=', heli.rotorDiameter/2);
for (const hm of [1,2,3,4,5,6,7,8,9,10.5,12,14,17,21,28]) {
  const { summary } = assess({ heli, site: sc.site, pad, hoverHeight: hm, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0}, ambientSpeed: sc.site.ambientWindSpeed, ambientFromDeg: sc.site.ambientWindFromDeg, turbulence: sc.site.turbulence });
  console.log(String(hm).padStart(4), (hm/(heli.rotorDiameter/2)).toFixed(2).padStart(5)+'R', 'meanPeak', summary.heightSweep.length ? '' : '', 'peak', summary.peakGroundSpeed.toFixed(1), 'caution', summary.zones[1].radius.toFixed(0));
}
