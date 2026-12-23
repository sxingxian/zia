import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import * as THREE from 'three/webgpu';
import type { Material } from 'three/webgpu';

type Mesh = {
  m: string; v: number; n: number; wide: boolean; s: number; at: [number, number];
  p: number; nr: number; c: number; i: number;
};
type Header = { meshes: Mesh[]; trees: [number, number, number][] };

async function bytes(asset: number) {
  const a = await Asset.fromModule(asset).downloadAsync();
  if (Platform.OS === 'web') return (await fetch(a.uri)).arrayBuffer();
  const b = await new File(a.localUri!).bytes();
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

// Reads the format written by scripts/pack-trial.py into one group.
export async function loadCity(asset: number, material: (name: string) => Material) {
  const buf = await bytes(asset);
  const size = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))) as Header;
  const base = 4 + size;
  const city = new THREE.Group();
  let triangles = 0;
  for (const t of head.meshes) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Int16Array(buf, base + t.p, t.v * 4), 4, true));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, base + t.nr, t.v * 4), 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(buf, base + t.c, t.v * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(t.wide ? new Uint32Array(buf, base + t.i, t.n) : new Uint16Array(buf, base + t.i, t.n), 1));
    const mesh = new THREE.Mesh(g, material(t.m));
    mesh.position.set(t.at[0], 0, t.at[1]);
    mesh.scale.setScalar(t.s);
    mesh.castShadow = /^(wall|roof)/.test(t.m);
    mesh.receiveShadow = true;
    mesh.updateMatrixWorld();
    mesh.matrixAutoUpdate = false;
    city.add(mesh);
    triangles += t.n / 3;
  }
  const trees = plantTrees(head.trees, material('plant'));
  city.add(...trees);
  for (const t of trees) triangles += t.count * (t.geometry.index?.count ?? t.geometry.getAttribute('position').count) / 3;
  return { city, triangles: Math.round(triangles), trees: head.trees.length };
}

// One instanced mesh per 500 m square, so trees behind the camera are skipped.
function plantTrees(trees: Header['trees'], material: Material) {
  const crown = new THREE.IcosahedronGeometry(2.6, 0).translate(0, 4.4, 0);
  const n = crown.getAttribute('position').count;
  crown.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(255), 4, true));
  const squares = new Map<string, Header['trees']>();
  for (const t of trees) {
    const k = `${Math.floor(t[0] / 500)},${Math.floor(t[1] / 500)}`;
    const list = squares.get(k);
    if (list) list.push(t); else squares.set(k, [t]);
  }
  const m = new THREE.Matrix4();
  return [...squares.values()].map((list) => {
    const mesh = new THREE.InstancedMesh(crown, material, list.length);
    list.forEach(([x, z, s], i) => mesh.setMatrixAt(i, m.makeRotationY(i).scale(new THREE.Vector3(s, s, s)).setPosition(x, 0, z)));
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    return mesh;
  });
}
