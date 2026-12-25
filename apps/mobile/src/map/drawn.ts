import * as THREE from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';

// The scene's ACES tone mapping makes every colour paler. A picture has its final colours already, so this is that
// curve backwards (the numbers are three.js's own). Kept under 0.9: brighter would glow at soft edges.
const IN = new THREE.Matrix3(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
const OUT = new THREE.Matrix3(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
export function asDrawn(colour: THREE.Node<'vec3'>) {
  const y = uniform(OUT).mul(colour.clamp(0, 0.9)).max(0);
  const a = y.mul(-0.983729).add(1);
  const b = y.mul(-0.432951).add(0.0245786);
  const v = b.mul(b).add(a.mul(y.mul(0.238081).add(0.000090537)).mul(4)).pow(vec3(0.5)).sub(b).div(a.mul(2));
  return uniform(IN).mul(v).mul(0.6).max(0);
}
