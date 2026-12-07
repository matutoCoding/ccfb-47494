import { spillAt } from '../../src/physics/spill';
import { radialShape } from '../../src/physics/rotorwash';
const g = { cx: 0, cy: 0, half: 15, elevation: 54, shape: 'square' as const, radius: 6.9, vi2: 27.066 };
console.log('edgeR', Math.max(1,g.half)/g.radius, 'radial', radialShape(2.17).toFixed(3));
for (const z of [54-1, 40, 20, 3, 1, 0.6]) {
  for (const edge of [1, 4, 10, 20, 40]) {
    const p = spillAt(g, 15+edge, 0, z);
    console.log('z', z.toFixed(0), 'edge', edge, '->', p ? p.speed.toFixed(1) : 'null');
  }
}
