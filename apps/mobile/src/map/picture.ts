import { Platform } from 'react-native';
import * as THREE from 'three/webgpu';
import { asFile } from './asset';

// A picture of the app itself, ready to draw in 3D
export const picture = async (asset: number, colorSpace: THREE.ColorSpace) => drawable(await asFile(asset), colorSpace);

export async function drawable(file: Uint8Array | Blob, colorSpace: THREE.ColorSpace) {
  // the phone's own version reads the bytes themselves, a browser wants a Blob
  const image = await createImageBitmap((Platform.OS === 'web' && file instanceof Uint8Array ? new Blob([file as Uint8Array<ArrayBuffer>]) : file) as Blob, { colorSpaceConversion: 'none' });
  const t = new THREE.Texture(image);
  t.flipY = false; // geometry and shaders here have their pictures the right way up for that
  t.colorSpace = colorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
