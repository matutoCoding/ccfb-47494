import { makeField, computeZones } from '../../src/physics/assess';
import { SCENARIOS, HELICOPTERS } from '../../src/data/scenarios';
const sc = SCENARIOS[0]; const pad = sc.pads[0]; const R = 6.9;
const { env, gust } = makeField({ heli: HELICOPTERS[0], site: sc.site, pad, hoverHeight: R, approach:{fromDeg:350,descentAngle:6,thresholdSpeed:4,offset:0} });
const zones = computeZones(env, { pad, gust, discRadius: R, ambientSpeed: 0 });
console.log('gust', gust, zones.map(z=>z.key+':'+(z.radius/R).toFixed(2)+'R').join(' '));
console.log('expected CAA: 11.1->6.3R, 15->6.3R(Ferguson 54km/h:7.0R), 20->4.4R');
