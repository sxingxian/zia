// Draws a small piece of map for a moment, out of sight, to see how fast this phone is. It is the real scene in full 3D: one
// street tile and one area tile that come with the app (scripts/make-try-map.mjs), laid side by side as often as a real view needs.
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { maps } from '../maps/maps';
import type { Archive, Lod, Manifest } from '../maps/pack';
import { asFile } from './picture';
import { startScene, type Scene } from './scene';
import { openBlock, type Block } from './tile';
import { unpack } from './unpack';

const PATIENCE = 15_000; // ms with Zia in front
const TICK = 500;
const QUIET = 300; // ms without a new tile
const SIDE = 32_000; // metres of pretend country
const TILE = { island: 16_000, area: 2_000, street: 500 };
const archives = (['area', 'street'] as const).map((lod): Archive => ({ file: lod, lod, size: SIDE / TILE[lod], block: [0, 0], bytes: 1, sha256: lod }));
const country: Manifest = { country: 'XX', version: '1', origin: [0, 0], archives, lods: { island: { tile: TILE.island }, area: { tile: TILE.area }, street: { tile: TILE.street } } };

export default function TryMap({ onDone }: { onDone: () => void }) {
  const canvas = useRef<CanvasRef>(null), tell = useRef(onDone);
  tell.current = onDone;
  const [laid, setLaid] = useState(false);
  useEffect(() => {
    if (!laid) return;
    let scene: Scene | undefined, over = false, left = PATIENCE, came = Date.now(), from = 0;
    // without a number: it was left before it knew, and tries again next time
    const end = (fps?: number) => {
      if (over) return;
      over = true;
      clearInterval(clock);
      try { scene?.stop(); } catch (e) { console.warn('try:', e); }
      void maps.setFit(fps === undefined ? undefined : { fps: Math.round(fps) });
      tell.current();
    };
    const clock = setInterval(() => { if (AppState.currentState === 'active' && (left -= TICK) <= 0) end(0); }, TICK);
    // 30 pictures went by. Those that ran while tiles came in don't count; one more gets things ready; the next is timed until the chip is done
    const round = async (fps: number) => {
      if (!scene || (!from && Date.now() - came < 30_000 / fps + QUIET)) return;
      scene.rest(true);
      await scene.done();
      if (over) return;
      if (from) return end(30_000 / (performance.now() - from));
      from = performance.now();
      scene.rest(false);
    };
    (async () => {
      await maps.setFit({}); // stays like this if the phone gives up on the way: then it is not tried a second time
      const file = (await asFile(require('../../assets/map/try.zip') as number)) as Uint8Array | Blob; // a browser gives a Blob
      const ours = openBlock(file instanceof Uint8Array ? file : new Uint8Array(await file.arrayBuffer()));
      const known = new Map<string, Promise<Uint8Array>>();
      const context = canvas.current?.getContext('webgpu');
      if (!context) throw new Error('no 3D here');
      const nothing = () => undefined;
      const made = await startScene(context, {
        read: async (a) => repeated(ours, a.lod),
        unpack: (bin, specs) => {
          came = Date.now();
          const t = ours.tiles.find((x) => ours.entry(x.file).buffer === bin.buffer && inside(ours.entry(x.file), bin))!;
          const side = TILE[t.file.split('.')[0] as Lod];
          let u = known.get(t.file);
          if (!u) known.set(t.file, (u = unpack(bin, specs, (t.i + 0.5) * side, -(t.j + 0.5) * side))); // from where it really is
          return u;
        },
        onSpeed: (fps) => void round(fps).catch(() => end(0)),
        bare: true, closed: () => false, owns: () => true,
        onView: nothing, onLeave: nothing, onLand: nothing, onEdge: nothing, onDark: nothing, onGlobe: nothing, onMoved: nothing, onPlaced: nothing,
      });
      if (over) return made.stop();
      scene = made;
      scene.open(country, SIDE / 2, SIDE / 2, archives.map((a) => a.sha256));
      scene.drive({ right: 0, ahead: 0, turn: 0.25, zoom: 0 });
    })().catch((e) => { console.warn('try:', e); end(0); });
    return () => end();
  }, [laid]);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} onLayout={() => setLaid(true)}>
      <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
    </View>
  );
}

const inside = (all: Uint8Array, part: Uint8Array) => part.byteOffset >= all.byteOffset && part.byteOffset < all.byteOffset + all.length;

// The same tile in every place, its trees too
function repeated(ours: Block, lod: Lod): Block {
  const t = ours.tiles.find((x) => x.file === `${lod}.glb`)!, side = TILE[lod], n = SIDE / side, middle = n / 2, near = 6;
  const tiles = [];
  for (let i = middle - near; i < middle + near; i++) for (let j = middle - near; j < middle + near; j++) {
    tiles.push({ ...t, i, j, trees: t.trees?.map(([x, y, size]): [number, number, number] => [x + (i - t.i) * side, y + (j - t.j) * side, size]) });
  }
  return { tiles, entry: ours.entry };
}
