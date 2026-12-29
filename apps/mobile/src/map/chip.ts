// Opening the graphics chip, for every 3D picture of the app. They share it: opening it twice costs memory and time.
import type { RNCanvasContext } from 'react-native-webgpu';
import * as THREE from 'three/webgpu';
import { context, renderOutput } from 'three/tsl';

type Chip = GPUDevice & { lost: Promise<unknown> };
let chip: Chip | null = null, opener: THREE.WebGPURenderer | null = null;

export async function openRenderer(screen: RNCanvasContext) {
  const canvas = screen.canvas as unknown as HTMLCanvasElement;
  const renderer = new THREE.WebGPURenderer({ canvas, context: screen, antialias: true, ...(chip && { device: chip }) });
  await renderer.init();
  const own = chip ? null : (renderer.backend as unknown as { device: Chip }).device;
  if (own) { chip = own; opener = renderer; void own.lost.then(() => { if (chip === own) chip = null; }); }
  return renderer;
}
export function closeRenderer(renderer: THREE.WebGPURenderer) {
  if (opener === renderer) chip = opener = null; // it goes with the renderer that opened it
  renderer.dispose();
}

// Each thing is drawn in its final colours straight onto the screen. three.js's usual way, a large picture in half floats that
// is copied over at the end, costs a phone more than the whole town.
export const direct = () => context({ getOutput: (out: THREE.Node<'vec4'>, b: THREE.NodeBuilder) => (b.renderer.getRenderTarget() ? out : renderOutput(out, THREE.ACESFilmicToneMapping, THREE.SRGBColorSpace)) });
