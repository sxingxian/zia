import make from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js';
import { startDraco, unpackWith, type Draco } from './draco';

let draco: Promise<Draco> | undefined;
export async function unpack(bin: Uint8Array, specs: number[], cx: number, cz: number) {
  // the .wasm in public/draco is three.js's own copy, matching the wrapper above
  draco ??= fetch('/draco/draco_decoder.wasm').then((r) => r.arrayBuffer()).then((wasm) => startDraco(make, wasm));
  return unpackWith(await draco, bin, specs, cx, cz);
}
