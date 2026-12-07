import { inducedVelocity, groundSpeedFactor, radialShape, hazardZoneRadius } from '../src/physics/rotorwash.ts';
// CAA Table II-3-E 4 (Ferguson) radii in R at 1R hover
const table = {
  AW139:[13.8,6800,4.4,6.3,8.2], H145:[11.0,3800,4.3,6.2,8.1], EC135:[10.4,2980,4.0,5.9,7.9],
  AW169:[12.1,4800,4.4,6.3,8.2], S92:[17.2,12565,5.2,7.0,8.8], Bell412:[14.0,5398,4.0,5.9,7.9],
  H225:[16.2,11200,5.2,7.0,8.8], AW101:[18.6,15600,5.4,7.2,8.9], H160:[13.4,6050,4.5,6.4,8.3],
};
function spec(d,m){return {radius:d/2,massKg:m,rho:1.225};}
const a = parseFloat(process.argv[2] ?? '0.374');
const b = parseFloat(process.argv[3] ?? '0.218');
console.log('params', a, b);
let n=0, sum=0, maxErr=0;
for (const [k,[d,m,rr20,rr54,rr40]] of Object.entries(table)) {
  const s = spec(d,m);
  const r20 = hazardZoneRadius(s,1,20,1)/s.radius;
  const r54 = hazardZoneRadius(s,1,15,1)/s.radius;
  const r40 = hazardZoneRadius(s,1,11.1,1)/s.radius;
  const errs=[r20-rr20, r54-rr54, r40-rr40];
  sum += errs.reduce((p,c)=>p+Math.abs(c),0); n+=3; maxErr=Math.max(maxErr,...errs.map(Math.abs));
  console.log(k.padEnd(8), '2Vi',(2*inducedVelocity(s)).toFixed(1), 'r20',r20.toFixed(2),'/',rr20,' r54',r54.toFixed(2),'/',rr54,' r40',r40.toFixed(2),'/',rr40);
}
console.log('meanAbsErr', (sum/n).toFixed(3),'R  maxErr',maxErr.toFixed(2));
