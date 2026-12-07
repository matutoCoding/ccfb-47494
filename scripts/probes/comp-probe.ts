import { groundSpeedFactor, radialShape, jetVerticalProfile, wallJetMean, inducedVelocity } from '../../src/physics/rotorwash';
const spec = { radius: 6.9, massKg: 6800, rho: 1.225 };
const vi = inducedVelocity(spec);
for (const s of [1, 4, 10]) {
  console.log('s='+s, 'G', groundSpeedFactor(s).toFixed(4), 'P(1.7)', radialShape(1.7).toFixed(3),
    'J(0.13)', jetVerticalProfile(0.9/6.9, s).toFixed(3), 'W', wallJetMean(spec, s, 1.7*6.9).toFixed(2), 'vi2', (2*vi).toFixed(2),
    'G*P', (groundSpeedFactor(s)*radialShape(1.7)).toFixed(3));
}
