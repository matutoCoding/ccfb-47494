import { inducedVelocity, groundSpeedFactor, peakPersonLevelMean } from '../src/physics/rotorwash.ts';
const types = [['AW139',13.8,6800],['H145',11.0,3800],['AW101',18.6,15600],['S92',17.2,12565]];
for (const [n,d,m] of types) {
  const s={radius:d/2,massKg:m,rho:1.225};
  const vi=inducedVelocity(s);
  const rows=[];
  for (const h of [0.5,0.75,1.0,1.25,1.5,2.0,3.0,4.0,5.0]) rows.push(`${h}R:${(peakPersonLevelMean(s,h)/vi).toFixed(2)}Vh(${peakPersonLevelMean(s,h).toFixed(1)})`);
  console.log(n, 'D'+d, rows.join('  '));
}
console.log('G:',[0.5,0.85,1,1.5,2,3,5].map(x=>`${x}:${groundSpeedFactor(x).toFixed(2)}`).join(' '));
