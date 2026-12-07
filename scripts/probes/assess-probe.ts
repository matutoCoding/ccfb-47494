import { assess } from '../../src/physics/assess';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
for (const sc of SCENARIOS) {
  const pad = sc.pads[0];
  const heli = HELICOPTERS[0];
  for (const h of [3,6,9,12]) {
    try {
      const { summary } = assess({ heli, site: sc.site, pad, hoverHeight: h, approach:{fromDeg:pad.nominatedApproachDeg, descentAngle:6, thresholdSpeed:4, offset:0}, ambientSpeed: sc.site.ambientWindSpeed, ambientFromDeg: sc.site.ambientWindFromDeg, turbulence: sc.site.turbulence });
      console.log(sc.site.name, 'h='+h, 'peak', summary.peakGroundSpeed.toFixed(1), 'zones', summary.zones.map(z=>z.key+':'+z.radius.toFixed(1)).join(' '), 'ped', summary.pedestrians[0].name, summary.pedestrians[0].speed.toFixed(1), 'debris', summary.debris.filter(d=>d.launched).map(d=>d.name+':'+d.flightDistance.toFixed(0)+'m/'+d.maxHeight.toFixed(1)+'m').join(','));
    } catch(e) { console.log('ERR', e.stack); }
  }
}
