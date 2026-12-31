// The 3D map: streams tiles from the files on the phone, moves the camera, draws only when something changed.
// Positions are the pack's metres (x east, y north) in full precision; the scene itself is kept near zero,
// because the graphics chip only has 32-bit floats.
import { AccessibilityInfo, PixelRatio } from 'react-native';
import type { RNCanvasContext } from 'react-native-webgpu';
import * as THREE from 'three/webgpu';
import { context, mix, normalWorldGeometry, renderOutput, smoothstep, texture, vec4 } from 'three/tsl';
import { unproject, type Archive, type Lod, type Manifest } from '../maps/pack.ts';
import { closeRenderer, direct, openRenderer } from './chip.ts';
import { degrees, FAR, LAND, makeGlobe, NEAR, whole, type Globe, type GlobeView, type Sharp } from './globe.ts';
import { clearTip, FURTHEST, Land, lean, NEAREST, pieces, reach, tipped, walk, type Piece, type View } from './levels.ts';
import { plainly } from './light.ts';
import { Cover, makeMaterials, night } from './materials.ts';
import { makePeople, type Marker, type People, type Placed } from './people.ts';
import { makeLine, type Point } from './line.ts';
import { makeRails, type Band } from './rails.ts';
import { fixedOf, shown as withSigns, type Fixed } from './fixed.ts';
import { makeShots, type ShotAt } from './shots.ts';
import { makeBuses, type BusSign } from './buses.ts';
import { makeSigns, type Sign, type Signs } from './signs.ts';
import type { Card } from './cards.ts';
import type { Box } from './labels.ts';
import { across, type Look, type Words } from './tags.ts';
import { Recorded } from './record.ts';
import { litPart, moonAt, sunAt, toward, type Spot } from './sky.ts';
import { detailed, farTree, grove, nearTree, skyLow, skyTop, sunGlow, toLight } from './surfaces.ts';
import { topAt, tops } from './tops.ts';
import { openBlock, openTile, readUnpacked, type Block, type Tile } from './tile.ts';

// the country in the middle, and for each one in view the archive files not here yet and those in sight
export type Seen = View & { cc: string; parts: { cc: string; missing: string[]; seen: Set<string> }[] };
export type Deps = {
  light?: boolean; // Light 3D: without the finest level, shadows and worked-out surfaces
  read(archive: Archive): Promise<Uint8Array | Block | null>;
  unpack(bin: Uint8Array, specs: number[], cx: number, cz: number): Promise<Uint8Array>;
  spoiled?(archive: Archive): Promise<boolean>; // a file would not open. True: it was damaged and is gone, so that it comes again
  onLost?(): void; // the system took the graphics chip away: nothing is drawn from here on
  onView(v: Seen): void; // after the view or the tiles changed
  onLeave(): void; // zoomed out as far as the map goes: call toSpace
  onLand(): void; // zoomed in on the globe: call open or land
  closed(at: Spot): boolean; // this place belongs to a country whose map is not on the phone
  owns(cc: string, at: Spot): boolean; // whose map to draw where two overlap
  onEdge(at: Spot): void; // the map ends here: just beyond lies such a country
  onDark(dark: boolean): void; // whether it is dark at this place
  onGlobe(at: Spot): void; // what the globe shows in the middle
  bare?: boolean; // for a picture or a film: without the map's own stops and stations
  onMoved(p: Placed[], across: (w: Words) => number | null, stations: Box[]): Card[] | void; // with every picture drawn: the names for it. across: how wide one is, null if the map cannot write it
  onPlaced(p: Placed[] | null): void; // where people and buses stand on the screen while the map rests; null while it moves
  onSpeed?(fps: number, work: number): void; // and how many ms of each picture go to this code
  sharp?: Sharp; // close pictures of the Earth
  clock?(at: Spot): number; // the time to light the map for; without it, now
};
export type Pin = Spot & { home: boolean };
type Shown = { land: Land; lod: Lod; i: number; j: number; x: number; y: number; group: THREE.BundleGroup; high: number; shown: boolean; open: [number, number][] | null; trees: [number, number, number][]; fixed: Fixed[]; top: (() => Uint16Array) | null; bytes: number; used: number };

const EVERYWHERE = new THREE.Sphere(new THREE.Vector3(), 1); // tiles are not looked at mesh by mesh, and measuring them takes long
const KEEP = 160e6; // bytes of tiles kept ready, in and out of view, of all countries together
const AHEAD = 900; // ms: how far ahead of a moving map tiles are fetched
const BLOCKS = 4; // opened files kept, up to 8 MB each
const JOBS = 2;
// While the map moves, tiles that arrive leave most pictures to the fingers: ms between two of them, and between two looks at what they cover
const APART = 120, GATHER = 250;
const TRIES = 3; // a phone short of memory cannot open a tile now, but a moment later it can
const PATIENCE = 30_000; // ms for a file to be read or unpacked: what was cut off in the background may never answer
const REBASE = 4_000;
const COARSEST = { full: 1.5, light: 1.25 };
const LIGHT_KEEP = 80e6;
const FEWEST = 0.55;
const SHADOWS = 300; // ms
const PAINT = 1_100; // metres: from further away a painted line on a road is thinner than a dot
const LEAFY = { within: 220, most: 800, from: 700 }; // around the middle, trees with a full crown, unless the camera is further `from` them
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const once = <T>(make: () => T) => { let v: T | undefined; return () => (v ??= make()); };
const within = <T>(p: Promise<T>) => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('no answer')), PATIENCE); })]).finally(() => clearTimeout(t));
};
const TURN = 0.006; // radians a point, as in Zorix
const TIP = 0.004;
const AROUND = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const DRIVE = 45; // ms between two pictures while only buses drive: smooth enough, and easy on the battery
const ABOVE = 4; // metres the camera keeps over a roof
export type Still = { x: number; y: number; distance: number; turn: number; tip: number }; // where a film has the camera
export type Drive = { right: number; ahead: number; turn: number; zoom: number }; // held keys, each -1 to 1

export async function startScene(screen: RNCanvasContext, deps: Deps) {
  const canvas = screen.canvas as unknown as HTMLCanvasElement;
  const renderer = await openRenderer(screen);
  const lost = renderer.onDeviceLost.bind(renderer);
  renderer.onDeviceLost = (info) => { lost(info); if (!stopped) deps.onLost?.(); };
  const light3 = !!deps.light;
  const [coarsest, keep, tall] = light3 ? [COARSEST.light, LIGHT_KEEP, 'area' as const] : [COARSEST.full, KEEP, 'street' as const]; // tall: the level that knows how high the roofs are
  let dots = Math.min(PixelRatio.get(), 2); // of the screen to a point
  renderer.setPixelRatio(dots);
  // Straight onto the screen (chip.ts). Only the globe, which adds light on light, takes three.js's usual way.
  const [plain, final] = [renderer.contextNode, direct()];
  let paper: THREE.RenderTarget | null = null; // a picture for a file, in its final colours too; shadows are pictures as well and stay as they are
  const onPaper = context({ getOutput: (out: THREE.Node<'vec4'>, b: THREE.NodeBuilder) => (b.renderer.getRenderTarget() === paper ? renderOutput(out, THREE.ACESFilmicToneMapping, THREE.SRGBColorSpace) : out) });
  function straight(on: boolean) {
    renderer.toneMapping = on ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = on ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
    renderer.contextNode = on ? final : plain;
  }
  renderer.shadowMap.enabled = !light3;

  const scene = new THREE.Scene();
  const sky = new THREE.Color(); // low over the horizon
  const fog = new THREE.Fog(sky, 1, 2);
  scene.backgroundNode = vec4(mix(skyLow, skyTop, smoothstep(0, 0.35, normalWorldGeometry.y)), 1);
  scene.fog = fog;
  const air = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = !light3;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.6;
  sun.shadow.autoUpdate = false; // the city stands still: redraw shadows only after a real move
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 1000);
  const recorded = new Recorded(renderer, sun.shadow.camera);
  const material = makeMaterials(light3 ? plainly : detailed);
  // packs leave out tiles that are only open sea, so the sea lies under everything
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material('water'));
  scene.add(air, sun, sun.target, sea);
  const leafy = { far: farTree(), near: new THREE.InstancedMesh(nearTree(), detailed('tree'), LEAFY.most) };
  Object.assign(leafy.near, { frustumCulled: false, receiveShadow: true, count: 0, visible: !light3 });
  scene.add(leafy.near);

  const goal = { x: 0, y: 0, distance: 900, turn: 0.6, tip: 0 };
  const now = { ...goal };
  let ease = 70; // ms to catch up with the fingers; longer when the map glides on after a flick
  let origin = { x: 0, y: 0 };
  let base: Manifest | null = null; // the country opened first: every place is in its metres
  let lands = new Map<string, Land & { covers: { area: Cover; island: Cover } }>();
  let mine = new Map<string, boolean>(); // which tiles are drawn, where the maps of two countries overlap
  let safe = { x: 0, y: 0 }; // the last place with a map
  const pace = { x: 0, y: 0, fromX: 0, fromY: 0 }; // metres a ms the map moves, and where it was
  let have = new Set<string>(); // archives on the phone
  let wanted: Piece[] = [];
  let tiles = new Map<string, Shown | null>(); // null: nothing there (open sea), or it is broken
  let loading = new Set<string>();
  let failed = new Map<string, number>(); // tiles that would not open, and how often
  let blocks = new Map<string, Promise<Block | null>>();
  let ready: (() => void)[] = []; // unpacked tiles, put in the scene one a frame
  let planned: View = { x: Infinity, y: 0, distance: 1 };
  let shadowAt = { x: Infinity, y: 0, half: 0, time: 0 }; // half 0: they lie wrong and cannot wait
  let streets = 0; // tiles that cast shadows
  let dirty = true;
  let replan = false;
  let came = false; // tiles are here that the plan has not shown yet
  let [putAt, planAt] = [-Infinity, -Infinity];
  let stopped = false;
  let frameOf: { clientWidth: number; clientHeight: number } = canvas; // the screen, or the pictures of a film
  let last = 0;
  let minute = -1;
  let litAt = { x: 0, y: 0 }; // where `light` was worked out for
  let globe: Promise<Globe> | null = null;
  let space: Globe | null = null; // set while the globe is shown
  let pins: Pin[] = [];
  let aim: GlobeView = { lon: 0, lat: 0, distance: 2, turn: 0 };
  const from: GlobeView = { ...aim };
  let speed: number[] = [];
  let work = 0;
  let fine = light3 ? 0 : 1; // of the streets, on a phone that cannot keep up
  let slow = 0; // how often in a row the map moved too slowly
  let busy = false; // tiles came in meanwhile: that says little about the phone
  let drawing = true; // it is the drawing that takes the time, not our own code: only then do fewer dots help
  let people: People | null = null;
  let crowd: Marker[] = [];
  let signs: Signs | null = null;
  let paint: Look = { card: '#ffffff', line: '#e6e2da', ink: '#1a1a2e', mute: '#6b6b7b' };
  const shots = makeShots(() => { dirty = true; });
  shots.root.renderOrder = 1.5;
  let posts: Sign[] = [];
  let fixed: Fixed[] = []; // the signs of the map itself
  let stopsToo = false; // the bus stops as well as the stations
  // What lies over the map. Recorded tiles are drawn after everything that is not recorded, whatever its renderOrder, so this
  // is recorded too, last of all and afresh for each picture. Inside, three.js keeps the order of the children.
  const above = new THREE.BundleGroup();
  const route = makeLine();
  const rails = makeRails();
  const buses = makeBuses();
  void AccessibilityInfo.isReduceMotionEnabled().then((v) => { buses.fleet.still = v; }, () => undefined);
  buses.root.renderOrder = 1.2;
  above.add(rails.root, route.root, shots.root, buses.root);
  let drew = 0;
  let keys: Drive | null = null;
  const arm = { now: 1, goal: 1 }; // how much of its distance the camera keeps: it comes nearer when a building stands right before it
  const over = { now: 0, goal: 0 }; // metres the camera stands higher than it would, to clear a roof
  let resting = false; // the names are out
  let told = 0; // when they were last placed
  let clear: { tip: number; at: number } | null = null; // tilted this much, but less where a building would be in the way; until a finger moves the map
  const lift = { now: 0, goal: 0 }; // points the middle of the map stands above the middle of the screen, clear of the card below

  // --- tiles ---

  function open(m: Manifest, x: number, y: number, blocksHere: Iterable<string>, fromSpace = false) {
    for (const t of tiles.values()) if (t) drop(t);
    for (const l of lands.values()) { l.covers.area.dispose(); l.covers.island.dispose(); }
    tiles = new Map(); loading = new Set(); failed = new Map(); blocks = new Map(); ready = []; lands = new Map();
    base = m;
    beside([]);
    have = new Set(blocksHere);
    land(x, y, fromSpace);
  }

  // The other countries on the phone, laid beside the one that was opened
  function beside(others: Manifest[]) {
    if (!base) return;
    const all = [base, ...others.filter((m) => m.country !== base!.country)];
    for (const [cc, l] of lands) {
      if (all.some((m) => m.country === cc && m.version === l.version)) continue;
      for (const [k, t] of tiles) if (k.startsWith(`${cc},`)) { if (t) drop(t); tiles.delete(k); }
      l.covers.area.dispose(); l.covers.island.dispose();
      lands.delete(cc);
    }
    for (const m of all) {
      if (lands.has(m.country)) continue;
      const l = new Land(base, m);
      const cover = (lod: Lod, finer: Lod) => new Cover(`${lod}${m.country}${m.version}`, l.levels.tile(finer) * l.by);
      const covers = { area: cover('area', 'street'), island: cover('island', 'area') };
      for (const c of Object.values(covers)) c.move(origin.x - l.x, origin.y - l.y);
      lands.set(m.country, Object.assign(l, { covers }));
    }
    mine = new Map();
    replan = true;
  }

  const where = (x: number, y: number): Spot => { const [lon, lat] = unproject(base!.origin, x, y); return { lon, lat }; };
  // the country that has ground here; one whose tile is still to come counts
  function under(x: number, y: number) {
    const lod = goal.distance < 14_000 ? 'area' : 'island';
    let maybe: Land | undefined;
    for (const l of lands.values()) {
      const [i, j] = l.cell(lod, x, y);
      if (!l.levels.archive(lod, i, j)) continue;
      const t = tiles.get(l.key(lod, i, j));
      if (t && owns(l, lod, i, j)) return l;
      if (t === undefined) maybe ??= l;
    }
    return maybe;
  }
  const free = (x: number, y: number) => !!under(x, y) || !deps.closed(where(x, y));
  function owns(l: Land, lod: Lod, i: number, j: number) {
    const k = l.key(lod, i, j);
    let o = mine.get(k);
    if (o === undefined) mine.set(k, (o = lands.size === 1 || deps.owns(l.cc, where(...l.middle(lod, i, j)))));
    return o;
  }

  // A glide down: a short one to the streets, or from space to the overview
  function land(x: number, y: number, fromSpace: boolean) {
    space = null;
    Object.assign(goal, { x, y });
    safe = { x, y };
    Object.assign(pace, { x: 0, y: 0, fromX: x, fromY: y });
    Object.assign(goal, { distance: fromSpace ? 24_000 : 900, turn: fromSpace ? 0 : 0.6, tip: 0 });
    Object.assign(now, goal, { distance: fromSpace ? FURTHEST : 1_600 });
    ease = 260;
    rebase();
    light();
    replan = true;
  }

  function block(a: Archive) {
    let b = blocks.get(a.file);
    if (b) blocks.delete(a.file); // to the end: the last used stays longest
    else b = within(deps.read(a)).then((zip) => (zip instanceof Uint8Array ? openBlock(zip) : zip));
    blocks.set(a.file, b);
    if (blocks.size > BLOCKS) blocks.delete(blocks.keys().next().value!);
    return b;
  }

  // It would not open. Whether to try it again
  function missed(all: typeof tiles, k: string, w: Piece, e: unknown) {
    console.warn(`map tile ${w.archive.file} ${k}:`, e);
    if (tiles !== all) return false;
    const n = (failed.get(k) ?? 0) + 1;
    failed.set(k, n);
    return n < TRIES;
  }

  async function load(w: Piece) {
    const k = w.key;
    const [from, all] = [lands.get(w.cc)!, tiles];
    const t = from.levels.tile(w.lod);
    const [x, y] = [(w.i + 0.5) * t, (w.j + 0.5) * t]; // in its own country's metres
    let put: () => void = () => all.set(k, null);
    try {
      const b = await block(w.archive);
      if (!b) { have.delete(w.archive.sha256); blocks.delete(w.archive.file); put = () => undefined; } // cleared to make room: ask for it again
      const tile = b?.tiles.find((e) => e.i === w.i && e.j === w.j);
      if (b && tile && lands.get(w.cc) === from) {
        const p = openTile(b.entry(tile.file));
        const u = await within(deps.unpack(p.bin, p.specs, x, -y));
        const { scale, meshes } = readUnpacked(u);
        const [px, py] = from.middle(w.lod, w.i, w.j);
        const trees = w.lod === 'street' && tile.trees ? tile.trees : [];
        put = () => all.set(k, { land: from, lod: w.lod, i: w.i, j: w.j, x: px, y: py, bytes: u.length, used: last,
          trees: trees.map(([tx, ty, size]) => [tx * from.by + from.x, ty * from.by + from.y, size * from.by]),
          fixed: fixedOf(tile, from.by, from.x, from.y),
          top: w.lod === tall ? once(() => tops(meshes.filter((_, n) => /^(roof|plant)/.test(p.materials[n]!)), scale, t)) : null,
          ...build(from, w.lod, scale, meshes, p.materials, trees, x, y, px, py) });
      }
    } catch (e) {
      const again = missed(all, k, w, e);
      if (again) put = () => undefined;
      blocks.delete(w.archive.file);
      if (again && (await deps.spoiled?.(w.archive).catch(() => false))) have.delete(w.archive.sha256);
    }
    if (stopped || tiles !== all) return;
    if (lands.get(w.cc) !== from) { loading.delete(k); replan = true; return; }
    ready.push(() => {
      loading.delete(k);
      came = true;
      if (lands.get(w.cc) !== from) return;
      try { put(); } catch (e) { if (!missed(all, k, w, e)) all.set(k, null); }
      pump();
    });
  }

  function build(from: Land, lod: Lod, scale: number, meshes: ReturnType<typeof readUnpacked>['meshes'], names: string[], trees: NonNullable<Tile['trees']>, x: number, y: number, px: number, py: number) {
    // recorded once and then played back: without that, handing hundreds of meshes to the phone takes longer than drawing them
    const group = new THREE.BundleGroup();
    let top = 0; // the highest corner, in steps
    meshes.forEach((m, n) => {
      if (!m.indices.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 4, true));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 4, true));
      g.setAttribute('color', new THREE.BufferAttribute(m.colors, 4, true));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      const mesh = new THREE.Mesh(g, material(names[n]!, lod !== 'street'));
      mesh.name = names[n]!;
      mesh.scale.setScalar(scale);
      mesh.frustumCulled = false; // a tile is drawn or left out as a whole
      g.boundingSphere = EVERYWHERE;
      for (let v = 1; v < m.positions.length; v += 4) if (m.positions[v]! > top) top = m.positions[v]!;
      mesh.castShadow = lod === 'street' && /^(wall|roof|plant)/.test(mesh.name);
      mesh.receiveShadow = lod === 'street';
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    });
    if (trees.length) {
      const mesh = new THREE.Mesh(grove(leafy.far, trees.map(([tx, ty, size]) => [tx - x, y - ty, size])), material('grove'));
      mesh.geometry.boundingSphere = EVERYWHERE;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      group.add(mesh);
    }
    group.visible = false;
    group.position.set(px - origin.x, 0, origin.y - py);
    group.scale.setScalar(from.by);
    recorded.still(group);
    recorded.moved(group);
    scene.add(group);
    return { group, shown: false, open: null, high: Math.max(12, top * scale / 32767) * from.by };
  }

  function drop(t: Shown) {
    scene.remove(t.group);
    for (const o of t.group.children) (o as THREE.Mesh).geometry.dispose();
  }

  // Decide what to show, what to fetch and what to let go
  function plan() {
    replan = came = false;
    planAt = last;
    if (!base) return;
    planned = { x: goal.x, y: goal.y, distance: goal.distance, fine };
    wanted = pieces(lands.values(), planned).filter((w) => owns(lands.get(w.cc)!, w.lod, w.i, w.j));
    const keys = new Set(wanted.map((w) => w.key));
    const view = wanted;
    // where the map is heading comes next, before it is in sight
    const far = Math.hypot(pace.x, pace.y) * AHEAD;
    if (far > 60) {
      const most = Math.min(1, reach(light3 || goal.distance > 2_200 ? 'area' : 'street', goal.distance, light3) / far || 1);
      const next = pieces(lands.values(), { ...planned, x: goal.x + pace.x * AHEAD * most, y: goal.y + pace.y * AHEAD * most });
      wanted = [...view, ...next.filter((w) => !keys.has(w.key) && owns(lands.get(w.cc)!, w.lod, w.i, w.j))];
    }
    const near = new Set(wanted.map((w) => w.key));
    let total = 0;
    for (const [k, t] of tiles) if (t) { total += t.bytes; if (near.has(k)) t.used = last; }
    if (total > keep) {
      for (const [k, t] of [...tiles].sort((a, b) => (a[1]?.used ?? 0) - (b[1]?.used ?? 0))) {
        if (total <= keep) break;
        if (!t || near.has(k)) continue;
        drop(t); tiles.delete(k); total -= t.bytes;
      }
    }

    // A finer tile shows only on top of a coarser one that makes room for it
    let streetsNow = 0;
    const tiny = goal.distance > PAINT;
    for (const l of lands.values()) {
      const { levels, covers } = l;
      const own = [...tiles].filter((e): e is [string, Shown] => e[1]?.land === l);
      const per = levels.tile('area') / levels.tile('street');
      const shown: Record<Lod, [number, number][]> = { island: [], area: [], street: [] };
      for (const [k, t] of own) {
        t.shown = keys.has(k) && (t.lod !== 'street' || !!tiles.get(l.key('area', Math.floor(t.i / per), Math.floor(t.j / per))));
        if (t.shown) shown[t.lod].push([t.i, t.j]);
        if (t.lod === 'street') for (const o of t.group.children) if (o.name === 'paint' && o.visible === tiny) { o.visible = !tiny; t.group.needsUpdate = true; }
      }
      if (!own.length) continue;
      streetsNow += shown.street.length;
      covers.area.set(shown.street);
      covers.island.set(shown.area);
      for (const [lod, finer] of [['area', 'street'], ['island', 'area']] as const) {
        const n = levels.tile(lod) / levels.tile(finer);
        const over = new Set(shown[finer].map(([i, j]) => `${i},${j}`));
        for (const [i, j] of shown[lod]) {
          const t = tiles.get(l.key(lod, i, j))!;
          // the cells of it that no finer tile covers
          const open: [number, number][] = [];
          for (let a = i * n; a < (i + 1) * n; a++) for (let b = j * n; b < (j + 1) * n; b++) if (!over.has(`${a},${b}`)) open.push([a, b]);
          const c = n * n - open.length;
          t.open = c ? open : null;
          if (!open.length) t.shown = false;
          else for (const o of t.group.children as THREE.Mesh[]) { // these levels have no trees
            const m = material(o.name, true, c ? covers[lod] : undefined);
            if (o.material !== m) { o.material = m; t.group.needsUpdate = true; }
          }
        }
      }
    }
    // what is near is drawn first, so that the chip can skip what stands behind it
    const order = new Map<THREE.Object3D, number>();
    for (const t of tiles.values()) if (t) order.set(t.group, (t.lod === 'street' ? 0 : t.lod === 'area' ? 1e6 : 2e6) + Math.hypot(t.x - goal.x, t.y - goal.y));
    scene.children.sort((a, b) => (order.get(a) ?? -1) - (order.get(b) ?? -1));
    crowns();
    post();
    if (streetsNow !== streets) { streets = streetsNow; shadowAt.x = Infinity; }
    dirty = true;
    pump();

    const parts = new Map<string, { cc: string; missing: string[]; seen: Set<string> }>();
    for (const { cc, archive: a } of view) {
      const p = parts.get(cc) ?? { cc, missing: [], seen: new Set() };
      parts.set(cc, p);
      if (have.has(a.sha256)) p.seen.add(a.file); else if (!p.missing.includes(a.file)) p.missing.push(a.file);
    }
    deps.onView({ ...planned, cc: (under(goal.x, goal.y) ?? lands.values().next().value!).cc, parts: [...parts.values()] });
  }

  // The full crowns around the trees nearest to the middle
  function crowns() {
    const near: [number, number, number, number][] = [];
    if (goal.distance < LEAFY.from) for (const t of tiles.values()) if (t?.shown) {
      for (const [x, y, size] of t.trees) {
        const away = Math.hypot(x - goal.x, y - goal.y);
        if (away < LEAFY.within) near.push([away, x, y, size]);
      }
    }
    near.sort((a, b) => a[0] - b[0]).splice(LEAFY.most);
    const m = new THREE.Matrix4();
    const s = new THREE.Vector3();
    near.forEach(([, x, y, size], i) => leafy.near.setMatrixAt(i, m.makeRotationY(x).scale(s.setScalar(size)).setPosition(x - origin.x, 0, origin.y - y)));
    leafy.near.count = near.length;
    leafy.near.instanceMatrix.needsUpdate = true;
  }

  function pump() {
    for (const w of wanted) {
      if (loading.size >= JOBS) return;
      const k = w.key;
      if (tiles.has(k) || loading.has(k) || !have.has(w.archive.sha256)) continue;
      loading.add(k);
      void load(w);
    }
  }

  // --- camera and light ---

  function rebase() {
    origin = { x: now.x, y: now.y };
    for (const l of lands.values()) for (const c of Object.values(l.covers)) c.move(origin.x - l.x, origin.y - l.y);
    for (const t of tiles.values()) if (t) { t.group.position.set(t.x - origin.x, 0, origin.y - t.y); recorded.moved(t.group); }
    crowns();
    shadowAt.half = 0;
  }

  // the highest roof about a place
  function roof(x: number, y: number, about: number) {
    let high = 0;
    for (const [dx, dy] of about ? AROUND : AROUND.slice(0, 1)) for (const l of lands.values()) {
      const [px, py] = [x + dx * about, y + dy * about];
      const t = tiles.get(l.key(tall, ...l.cell(tall, px, py)));
      if (t?.top && t.shown) high = Math.max(high, topAt(t.top(), l.levels.tile(tall), (px - t.x) / l.by, (t.y - py) / l.by) * l.by);
    }
    return high;
  }

  // The signs the app asks for, over those of the map itself
  function post() {
    fixed = deps.bare ? [] : withSigns([...tiles.values()].flatMap((t) => t?.fixed ?? []), goal, stopsToo, new Set(fixed.map((f) => f.id)));
    signs?.set([...fixed, ...posts.filter((s) => s.kind !== 'bus')], paint);
    buses.set(posts.filter((s): s is BusSign => s.kind === 'bus'), Date.now());
    dirty = true;
  }

  // Held keys move the map every frame
  function drive(dt: number) {
    if (!keys) return;
    ease = 110;
    const s = dt / 1_000;
    if (space) { spin(-keys.right * s * 400, keys.ahead * s * 400); if (keys.zoom) rise(aim.distance * Math.exp(-keys.zoom * 1.4 * s)); return; }
    goal.turn -= keys.turn * 1.6 * s;
    if (keys.zoom) api.pinch(Math.exp(keys.zoom * 1.4 * s));
    const far = goal.distance * 0.55 * s;
    const [sin, cos] = [Math.sin(goal.turn), Math.cos(goal.turn)];
    if (keys.right || keys.ahead) to(goal.x + (cos * keys.right - sin * keys.ahead) * far, goal.y + (sin * keys.right + cos * keys.ahead) * far);
  }

  function place(moving: boolean) {
    if (Math.hypot(now.x - origin.x, now.y - origin.y) > REBASE) rebase();
    const [x, z] = [now.x - origin.x, origin.y - now.y];
    const d = now.distance;
    const down = lean(d, now.tip);
    const [sx, sz] = [Math.sin(now.turn) * Math.sin(down), Math.cos(now.turn) * Math.sin(down)];
    arm.goal = 1;
    if (d < 1_500) for (let f = 0.6; f <= 1 && arm.goal === 1; f += 0.04) {
      if (roof(now.x + sx * d * f, now.y - sz * d * f, 0) > Math.cos(down) * d * f) arm.goal = Math.max(0.6, f - 0.04);
    }
    const long = d * arm.now;
    const [cx, cz, high] = [x + sx * long, z + sz * long, Math.cos(down) * long + 2];
    over.goal = high < 400 ? Math.max(0, roof(cx + origin.x, origin.y - cz, long / 12) + ABOVE - high) : 0;
    camera.position.set(cx, high + over.now, cz);
    camera.lookAt(x, 0, z);
    const far = d + reach('island', d);
    camera.near = d / 40;
    camera.far = far * 1.2;
    camera.setViewOffset(frameOf.clientWidth, frameOf.clientHeight, 0, lift.now, frameOf.clientWidth, frameOf.clientHeight); // also updates the projection
    fog.near = d * 1.3 + 1_000;
    fog.far = far;
    sea.position.set(x, -Math.max(0.6, d / 400), z);
    sea.scale.setScalar(far * 2.4);
    const half = 400 * 2 ** Math.ceil(Math.log2(clamp(d / 400, 1, 4)));
    // drawing them costs as much as the map itself, so on the move they follow a few times a second
    if (!shadowAt.half || ((half !== shadowAt.half || Math.hypot(shadowAt.x - now.x, shadowAt.y - now.y) > half / 8) && (!moving || last - shadowAt.time > SHADOWS))) {
      shadowAt = { x: now.x, y: now.y, half, time: last };
      Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 10, far: half * 4 });
      sun.shadow.camera.updateProjectionMatrix();
      sun.target.position.set(x, 0, z);
      sun.position.copy(toSun).multiplyScalar(half * 2).add(sun.target.position);
      sun.shadow.needsUpdate = true;
    }
  }

  // Only what can be seen is drawn: of a coarse tile that finer ones partly cover, the rest must be in sight.
  // Shadows can fall into view from tiles that are not.
  const frustum = new THREE.Frustum();
  const [box, seen] = [new THREE.Box3(), new THREE.Matrix4()];
  function inSight(x: number, y: number, side: number, high: number) { // the middle, in the metres all countries share
    box.min.set(x - side / 2 - origin.x, -5, origin.y - y - side / 2);
    box.max.set(x + side / 2 - origin.x, high, origin.y - y + side / 2);
    return frustum.intersectsBox(box);
  }
  function cull() {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    for (const t of tiles.values()) if (t) {
      const { land: l, lod } = t;
      const side = l.levels.tile(lod) * l.by;
      const finer = lod === 'island' ? 'area' : 'street';
      t.group.visible = t.shown && inSight(t.x, t.y, side + 40, t.high)
        && (!t.open || t.open.some(([i, j]) => inSight(...l.middle(finer, i, j), l.levels.tile(finer) * l.by + 40, t.high)));
      recorded.cast(t.group, t.shown && lod === 'street' && Math.hypot(t.x - now.x, t.y - now.y) < shadowAt.half * 1.42 + side * 0.71);
    }
  }

  // Day, evening and night as they are right now at this place
  const toSun = new THREE.Vector3(); // or to the moon, at night
  const colour = (day: number, evening: number, dark: number, t: number, dusk: number) =>
    new THREE.Color(dark).lerp(new THREE.Color(day), t).lerp(new THREE.Color(evening), dusk);
  let power = [1, 1]; // of the air and the sun
  const BRIGHT = 1.3;
  function shine() { air.intensity = power[0]! * BRIGHT; sun.intensity = power[1]! * BRIGHT; }
  function light() {
    if (!base) return;
    const { lon, lat } = where(now.x, now.y);
    const time = deps.clock?.({ lon, lat }) ?? Date.now();
    const [sunSpot, moonSpot] = [sunAt(time), moonAt(time)];
    const s = toward({ lon, lat }, sunSpot);
    const m = toward({ lon, lat }, moonSpot);
    const day = THREE.MathUtils.smoothstep(s[1], -0.1, 0.2);
    const dusk = 0.55 * (1 - THREE.MathUtils.smoothstep(Math.abs(s[1] - 0.03), 0.04, 0.26));
    const byMoon = s[1] < -0.08;
    const moon = m[1] > 0.05 ? litPart(sunSpot, moonSpot) : 0; // no moon: only the light of the city
    const from = !byMoon ? s : moon ? m : [-0.4, 0.8, 0.4] as const;
    // never flat along the ground, or everything lies in shadow
    toSun.set(from[0], 0, -from[2]).setLength(Math.min(Math.hypot(from[0], from[2]), 0.87));
    toSun.y = Math.max(0.5, from[1]);
    toSun.normalize();
    sky.copy(colour(0xc9dde6, 0xe0a583, 0x1b2a47, day, dusk));
    fog.color.copy(sky);
    air.color.copy(colour(0xe4f0ff, 0xffd9c0, 0x6684b4, day, dusk));
    air.groundColor.copy(colour(0x8a8273, 0x6b5a5c, 0x3a3440, day, dusk));
    if (light3) air.color.copy(colour(0xe9f1ff, 0xf0e2dc, 0x93a3c8, day, dusk)); // with no shadows to stand out from, a red evening only turns to mud
    power = [light3 ? 1.15 : 0.9, byMoon ? 0.15 + 0.35 * moon : 0.3 + 2.1 * day];
    shine();
    sun.color.copy(colour(0xfff0d8, 0xffa565, 0xa9b8e0, day, dusk));
    night.value = 1 - day;
    toLight.value.copy(toSun);
    skyLow.value.set(sky.r, sky.g, sky.b);
    const top = colour(0x4f86c0, 0x7d7f9f, 0x091124, day, dusk);
    skyTop.value.set(top.r, top.g, top.b);
    sunGlow.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(byMoon ? 0.1 : day);
    deps.onDark(day < 0.5);
    litAt = { x: now.x, y: now.y };
    shadowAt.x = Infinity;
    dirty = true;
  }

  // --- the view from space ---

  async function toSpace() {
    globe ??= makeGlobe();
    const g = await globe;
    if (stopped || !base) return;
    const { lon, lat } = where(goal.x, goal.y);
    aim = { lon, lat, distance: whole(camera.aspect), turn: 0 };
    Object.assign(from, aim, { distance: 0.9, turn: ((now.turn + Math.PI) % (2 * Math.PI)) - Math.PI });
    ease = 420;
    space = g;
    deps.onPlaced(null);
    resting = false;
    g.pins(pins);
    api.resize();
    deps.onGlobe({ lon, lat });
  }

  function orbit(dt: number) {
    const moving = Math.hypot(aim.lon - from.lon, aim.lat - from.lat) > 0.005 || Math.abs(aim.distance - from.distance) > 1e-4 || Math.abs(aim.turn - from.turn) > 1e-4;
    if (!moving && !dirty) return;
    const k = moving ? 1 - Math.exp(-dt / ease) : 1;
    for (const p of ['lon', 'lat', 'distance', 'turn'] as const) from[p] += (aim[p] - from[p]) * k;
    dirty = moving;
    space!.place(from, Date.now());
    if (deps.sharp) space!.sharpen(from, deps.sharp, () => { dirty = true; });
    straight(false);
    renderer.render(space!.scene, space!.camera);
    screen.present?.();
  }

  function spin(dx: number, dy: number, distance = from.distance) { // screen points
    const g = degrees(1, distance, canvas.clientHeight);
    const [s, c] = [Math.sin(from.turn), Math.cos(from.turn)];
    aim.lat = clamp(aim.lat + (dy * c - dx * s) * g, -80, 80);
    aim.lon -= ((dx * c + dy * s) * g) / Math.cos(aim.lat * Math.PI / 180);
    deps.onGlobe({ lon: ((((aim.lon + 180) % 360) + 360) % 360) - 180, lat: aim.lat });
  }

  function frame(time: number) {
    if (stopped) return;
    const dt = last ? Math.min(time - last, 250) : 16;
    last = time;
    const began = performance.now();
    const m = Math.floor(Date.now() / 60_000);
    if (m !== minute || Math.hypot(now.x - litAt.x, now.y - litAt.y) > 50_000) { minute = m; light(); }
    drive(dt);
    if (space) return orbit(dt);
    if (clear && time - clear.at > 500) { // again and again, as the buildings may arrive only now
      clear.at = time;
      goal.tip = tipped(goal.distance, 0, clearTip(goal.distance, clear.tip, goal.turn, (e, n) => roof(goal.x + e, goal.y + n, 0)));
    }

    const size = goal.distance;
    const moving = Math.hypot(goal.x - now.x, goal.y - now.y) > size / 5_000 || Math.abs(goal.distance - now.distance) > size / 5_000 || Math.abs(goal.turn - now.turn) > 1e-4 || Math.abs(goal.tip - now.tip) > 1e-4 || Math.abs(over.goal - over.now) > 0.2 || Math.abs(arm.goal - arm.now) > 1e-3 || Math.abs(lift.goal - lift.now) > 0.5;
    if (ready.length && (!moving || time - putAt > APART)) { putAt = time; ready.shift()!(); }
    const k = moving ? 1 - Math.exp(-dt / ease) : 1;
    if (moving) for (const p of ['x', 'y', 'distance', 'turn', 'tip'] as const) now[p] += (goal[p] - now[p]) * k;
    else Object.assign(now, goal);
    arm.now += (arm.goal - arm.now) * (moving ? 1 - Math.exp(-dt / 200) : 1);
    over.now += (over.goal - over.now) * (moving ? 1 - Math.exp(-dt / 120) : 1);
    lift.now = moving ? lift.now + (lift.goal - lift.now) * k : lift.goal;
    const p = Math.min(1, dt / 150);
    pace.x += ((goal.x - pace.fromX) / dt - pace.x) * p; pace.y += ((goal.y - pace.fromY) / dt - pace.y) * p;
    pace.fromX = goal.x; pace.fromY = goal.y;
    const off = Math.hypot(goal.x - planned.x, goal.y - planned.y);
    if (replan || (came && (!moving || time - planAt > GATHER)) || off > 60 + size / 12 || Math.abs(Math.log(size / planned.distance)) > 0.08) plan();
    const steps = !!people?.step(dt), walking = steps || buses.moving(Date.now());
    if (walking && !steps && !moving && !dirty && time - drew < DRIVE) return;
    if (!moving && !dirty && !walking) { speed = []; work = 0; return; }
    drew = time;
    dirty = moving || steps; // one more frame after the last move, exactly on the spot
    place(moving);
    route.place(camera, origin, canvas.clientHeight);
    rails.place(camera, origin, canvas.clientHeight);
    const faces = people?.place(camera, origin, canvas.clientHeight) ?? [];
    const placed = [...faces, ...shots.place(camera, origin, canvas.clientHeight, faces), ...(signs?.place(camera, origin, canvas.clientHeight, dt) ?? []), ...buses.place(camera, origin, canvas.clientHeight, Date.now())];
    const names = deps.onMoved(placed, signs ? across : () => null, signs?.boxes() ?? []) ?? [];
    if (signs?.cards.place(space ? [] : names, paint, camera, canvas.clientHeight, dt) || signs?.fading()) dirty = true;
    // the app hears of people who walk, and buses that drive, on a map that rests ten times a second
    if (moving) { if (resting) deps.onPlaced(null); } else if (!walking || time - told > 100) { told = time; deps.onPlaced(placed); }
    resting = !moving;
    cull();
    for (const g of above.children) g.children.sort((a, b) => a.renderOrder - b.renderOrder);
    above.children.sort((a, b) => a.renderOrder - b.renderOrder);
    above.needsUpdate = true;
    scene.add(above); // moves it to the end
    straight(true);
    renderer.render(scene, camera);
    screen.present?.();
    if (moving) work += performance.now() - began; // someone walking on a map that rests is not part of the 30
    if (moving && (loading.size || ready.length)) busy = true;
    if (moving && speed.push(dt) === 30) {
      const fps = 30_000 / speed.reduce((a, b) => a + b);
      speed = [];
      if (!busy || !light3) slow = fps < 45 ? slow + 1 : 0;
      if (!busy && light3) drawing = work / 30 < 500 / fps;
      busy = false;
      deps.onSpeed?.(fps, work / 30);
      work = 0;
    }
    // a phone that cannot keep up draws a little coarser from the next rest on, and then fewer streets in the distance
    if (!moving && slow > 2 && ((drawing && dots > coarsest) || fine > FEWEST)) {
      slow = 0;
      if (drawing && dots > coarsest) { dots = Math.max(coarsest, dots - 0.25); renderer.setPixelRatio(dots); } else fine = Math.max(FEWEST, fine - 0.15);
      dirty = replan = true;
    }
  }

  // nearer or further; the place under the fingers stays there
  function rise(d: number, px = 0, py = 0) {
    if (d < LAND) deps.onLand();
    const by = clamp(d, NEAR, FAR) / aim.distance;
    const edge = canvas.clientHeight / (2 * Math.tan(Math.PI / 8)) / Math.max(1, aim.distance); // beside the globe there is no place
    const k = (1 - by) * Math.min(1, edge / (Math.hypot(px, py) || 1));
    spin(-px * k, -py * k, aim.distance);
    aim.distance *= by;
  }

  // metres on the ground for a move on the screen, in points
  function ground(dx: number, dy: number) {
    const m = (now.distance * 2 * Math.tan(Math.PI / 8)) / canvas.clientHeight;
    const [s, c] = [Math.sin(now.turn), Math.cos(now.turn)];
    const up = dy / Math.max(0.45, Math.cos(lean(now.distance, now.tip)));
    return { x: (dx * c + up * s) * m, y: (dx * s - up * c) * m };
  }
  function to(x: number, y: number) {
    if (!base) return;
    // flown over the edge, or zoomed in on it: only the way back is open
    const lost = !free(goal.x, goal.y);
    const away = Math.hypot(goal.x - safe.x, goal.y - safe.y);
    const at = walk(goal, x, y, goal.distance / 2, (px, py) => free(px, py) || (lost && Math.hypot(px - safe.x, py - safe.y) < away));
    goal.x = at.x;
    goal.y = at.y;
    if (at.edge) deps.onEdge(where(at.edge.x, at.edge.y));
    if (!lost) safe = { x: goal.x, y: goal.y };
  }

  const api = {
    open,
    beside,
    // archives now on the phone
    have(shas: string[]) {
      if (shas.length === have.size && shas.every((s) => have.has(s))) return;
      have = new Set(shas);
      replan = true;
    },
    // Zia is in front again: what would not open before may now
    again() {
      for (const k of failed.keys()) if (tiles.get(k) === null) tiles.delete(k);
      failed.clear();
      dirty = replan = true;
    },
    // nothing is drawn although there is ground here. A tile that was opened and holds nothing is open sea
    empty: () => !space && !!base && ![...tiles.values()].some((t) => t?.shown) && wanted.some((w) => !w.away && (tiles.get(w.key) !== null || failed.has(w.key))),
    resize() {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight];
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      if (space) { space.camera.aspect = w / h; space.camera.updateProjectionMatrix(); }
      dirty = true;
    },
    // look around: the place in the middle stays, the camera goes round it, and up or down
    look(dx: number, dy: number) {
      ease = 90; clear = null;
      if (space) return spin(dx, dy);
      goal.turn -= dx * TURN;
      goal.tip = tipped(goal.distance, goal.tip, -dy * TIP);
    },
    // let go while looking around: turn on to a stop
    swing(vx: number, vy: number) {
      ease = 260;
      if (space) return spin(vx * ease, vy * ease);
      goal.turn -= vx * ease * TURN;
      goal.tip = tipped(goal.distance, goal.tip, -vy * ease * TIP);
    },
    drive(d: Drive | null) { keys = d; },
    // the ground follows the fingers
    pan(dx: number, dy: number) {
      ease = 70; clear = null;
      if (space) return spin(dx, dy);
      const g = ground(dx, dy);
      to(goal.x - g.x, goal.y - g.y);
    },
    // zoom in on a point on the screen, given from its middle
    pinch(scale: number, px = 0, py = 0) {
      clear = null;
      if (space) return rise(aim.distance / scale, px, py);
      if (scale < 1 && goal.distance / scale > FURTHEST) deps.onLeave();
      const d = clamp(goal.distance / scale, NEAREST, FURTHEST);
      const g = ground(px, py + lift.now);
      const by = d / goal.distance;
      goal.distance = d;
      to(goal.x + g.x * (1 - by), goal.y + g.y * (1 - by));
    },
    // let go while moving, points a ms: glide to a stop
    fling(vx: number, vy: number) {
      ease = 260;
      if (space) return spin(vx * ease, vy * ease);
      const g = ground(vx * ease, vy * ease);
      to(goal.x - g.x, goal.y - g.y);
    },
    fly(v: Partial<View & { turn: number; tip: number; clear: boolean }>) { // clear: tilt less where a building would be in the way
      ease = 260;
      Object.assign(goal, { x: v.x ?? goal.x, y: v.y ?? goal.y });
      Object.assign(pace, { x: 0, y: 0, fromX: goal.x, fromY: goal.y });
      if (base && free(goal.x, goal.y)) safe = { x: goal.x, y: goal.y };
      if (v.distance) goal.distance = clamp(v.distance, NEAREST, FURTHEST);
      if (v.turn !== undefined) goal.turn = v.turn + Math.round((goal.turn - v.turn) / (2 * Math.PI)) * 2 * Math.PI; // the short way round
      if (v.tip !== undefined) goal.tip = tipped(goal.distance, 0, v.tip);
      clear = v.clear && v.tip !== undefined ? { tip: v.tip, at: 0 } : null;
    },
    zoom(by: number) {
      if (space) { ease = 260; return rise(aim.distance / by); }
      if (by < 1 && goal.distance / by > FURTHEST) deps.onLeave();
      api.fly({ distance: goal.distance / by });
    },
    // points covered at the top and at the bottom: what is flown to stands in the middle of the rest
    cover(top: number, bottom: number) { lift.goal = (bottom - top) / 2; },
    turned: () => (goal.turn * 180) / Math.PI, // degrees the map is turned
    north() {
      if (!space) { goal.tip = 0; return api.fly({ turn: 0 }); }
      ease = 260;
      aim.turn = Math.round(aim.turn / (2 * Math.PI)) * 2 * Math.PI;
    },
    toSpace,
    land: (x: number, y: number) => land(x, y, true),
    // the place on the map under a point of the screen: a roof if one is in the way, else the ground
    at(x: number, y: number) {
      if (space || !base) return null;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((2 * x) / canvas.clientWidth - 1, 1 - (2 * y) / canvas.clientHeight), camera);
      const { origin: from, direction: d } = ray.ray;
      if (d.y > -0.05) return null; // the sky
      const end = from.y / -d.y;
      let far = Math.max(0, (from.y - 400) / -d.y); // nothing is higher
      for (; far < end; far += 3) if (roof(from.x + d.x * far + origin.x, origin.y - from.z - d.z * far, 0) > from.y + d.y * far) break;
      far = Math.min(far, end);
      return where(from.x + d.x * far + origin.x, origin.y - from.z - d.z * far);
    },
    // the place on the globe under a point of the screen, and how many degrees a finger covers there
    under(x: number, y: number) {
      if (!space) return null;
      const [px, py] = [x - canvas.clientWidth / 2, y - canvas.clientHeight / 2];
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((2 * px) / canvas.clientWidth, (-2 * py) / canvas.clientHeight), space.camera);
      const p = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
      return p && { lon: (Math.atan2(-p.z, p.x) * 180) / Math.PI, lat: (Math.asin(clamp(p.y, -1, 1)) * 180) / Math.PI, finger: degrees(28, from.distance, canvas.clientHeight) };
    },
    turnTo(at: Spot) { // on the globe, the short way round
      ease = 420;
      Object.assign(aim, { lat: at.lat, lon: at.lon + Math.round((aim.lon - at.lon) / 360) * 360 });
      deps.onGlobe(at);
    },
    // the family on this map
    people(list: Marker[]) {
      crowd = list;
      people?.set(list);
      dirty = true;
    },
    hit: (x: number, y: number) => (space ? undefined : people?.hit(x, y)),
    // bus stops, and the buses on their way to one
    signs(list: Sign[], stops: boolean, look: Look) {
      posts = list;
      paint = look;
      stopsToo = stops;
      post();
    },
    redraw() { dirty = true; },
    fixed: (id: string) => fixed.find((f) => f.id === id),
    // the family's photos, the newest first
    shots(list: ShotAt[]) { shots.set(list); dirty = true; },
    hitShot: (x: number, y: number) => (space ? undefined : shots.hit(x, y)),
    // the way of a bus: driven up to `done`, still ahead after it
    route(points: Point[], done: number) { route.set(points, done); dirty = true; },
    // The way as a film: `share` of it is behind them, and `id` stands there. null: it is over
    play(p: Playing | null) { people?.carry(p); route.reach(p ? p.share : 1); dirty = true; },
    // the metro and tram lines in sight. Their stations have the signs of the map itself (fixed.ts), so only the 2D map takes the dots
    rails(bands: Band[], _dots: { x: number; y: number }[]) { rails.set(bands); dirty = true; },
    hitStop: (x: number, y: number) => (space ? undefined : buses.hit(x, y) ?? signs?.hit(x, y)),
    pins(list: Pin[]) { pins = list; space?.pins(list); dirty = true; },
    // The map as it stands, once all of it is in (`coming`: also what is still to be fetched) or after `within` ms: side x side dots of red, green, blue and
    // alpha, from the top. The canvas must be square. null: there is nothing to see here.
    async print(side: number, within: number, coming: boolean): Promise<Uint8Array | null> {
      const end = Date.now() + within;
      const lacks = () => replan || came || !!ready.length || !resting || wanted.some((w) => !tiles.has(w.key) && (coming || have.has(w.archive.sha256)));
      while (!stopped && lacks() && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
      if (stopped || space || ![...tiles.values()].some((t) => t?.shown)) return null;
      paper = new THREE.RenderTarget(side, side, { samples: renderer.samples });
      try {
        straight(true);
        renderer.contextNode = onPaper;
        renderer.setRenderTarget(paper);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        return new Uint8Array((await renderer.readRenderTargetPixelsAsync(paper, 0, 0, side, side)).buffer as ArrayBuffer);
      } finally {
        renderer.setRenderTarget(null);
        paper.dispose();
        paper = null;
      }
    },
    // A film is made one picture at a time, each only once its part of the map is in, so it is as smooth on a slow phone. `top`
    // lies on top, in dots of the film with 0, 0 in the lower left corner. Nothing else is drawn from here on.
    film(wide: number, high: number, top: THREE.Scene) {
      void renderer.setAnimationLoop(null);
      frameOf = { clientWidth: wide / 3, clientHeight: high / 3 };
      camera.aspect = wide / high;
      const flat = new THREE.OrthographicCamera(0, wide, high, 0, -1, 1), target = new THREE.RenderTarget(wide, high, { samples: renderer.samples });
      const glass = new THREE.QuadMesh(new THREE.MeshBasicNodeMaterial({ fog: false })); // shows it on the screen too
      (glass.material as THREE.MeshBasicNodeMaterial).colorNode = texture(target.texture).rgb;
      const lacks = () => !!ready.length || wanted.some((w) => !tiles.has(w.key) && have.has(w.archive.sha256));
      return {
        // how many files of the map this picture still has to get. It asks for them (onView)
        lacks(v: Still) {
          Object.assign(goal, v); Object.assign(now, goal);
          plan();
          return new Set(wanted.filter((w) => !have.has(w.archive.sha256)).map((w) => w.archive.sha256)).size;
        },
        // red, green, blue and alpha, from the top
        async shoot(v: Still, within: number): Promise<Uint8Array> {
          const end = Date.now() + within;
          last += 33;
          Object.assign(goal, v, { tip: tipped(v.distance, 0, v.tip) }); Object.assign(now, goal);
          light();
          for (plan(); !stopped && lacks() && Date.now() < end;) { if (ready.length) { while (ready.length) ready.shift()!(); plan(); } else await new Promise((r) => setTimeout(r, 4)); }
          if (stopped) throw new Error('stopped');
          place(false);
          arm.now += (arm.goal - arm.now) * 0.12; over.now += (over.goal - over.now) * 0.12;
          cull();
          straight(true);
          paper = target;
          renderer.contextNode = onPaper;
          renderer.setRenderTarget(target);
          renderer.render(scene, camera);
          renderer.contextNode = plain; // what lies on top has its final colours already
          renderer.autoClear = false;
          renderer.render(top, flat);
          renderer.autoClear = true;
          renderer.setRenderTarget(null);
          glass.render(renderer);
          screen.present?.();
          const got = new Uint8Array((await renderer.readRenderTargetPixelsAsync(target, 0, 0, wide, high)).buffer as ArrayBuffer), row = wide * 4, step = Math.ceil(row / 256) * 256; // the chip gives rows of whole 256 bytes
          for (let y = 1; y < high && step > row; y++) got.copyWithin(y * row, y * step, y * step + row);
          return got.subarray(0, row * high);
        },
        end() { paper = null; target.dispose(); (glass.material as THREE.Material).dispose(); },
      };
    },
    // another screen is in front: nothing is drawn, so that it, an SOS above all, has the phone to itself
    rest(on: boolean) { if (!stopped) void renderer.setAnimationLoop(on ? null : frame); },
    // all that was asked of the graphics chip is drawn: pictures can be handed over faster than it draws them
    done: () => (renderer.backend as unknown as { device: { queue: { onSubmittedWorkDone(): Promise<unknown> } } }).device.queue.onSubmittedWorkDone(),
    stop() {
      stopped = true;
      renderer.setAnimationLoop(null);
      for (const t of tiles.values()) if (t) drop(t);
      for (const l of lands.values()) { l.covers.area.dispose(); l.covers.island.dispose(); }
      void globe?.then((g) => g.dispose(), () => undefined);
      people?.dispose();
      signs?.dispose();
      buses.dispose();
      shots.dispose();
      route.dispose();
      rails.dispose();
      leafy.near.geometry.dispose(); (leafy.near.material as THREE.Material).dispose(); leafy.near.dispose(); sea.geometry.dispose();
      material.dispose();
      closeRenderer(renderer);
    },
  };
  api.resize();
  renderer.setAnimationLoop(frame);
  // the map does not wait for the markers, and still works without them
  makePeople(() => { dirty = true; }).then((p) => {
    if (stopped) return p.dispose();
    people = p;
    p.root.renderOrder = 2;
    above.add(p.root);
    p.set(crowd);
    dirty = true;
  }, (e) => console.warn('map: no markers', e));
  makeSigns().then((p) => {
    if (stopped) return p.dispose();
    signs = p;
    p.root.renderOrder = 1;
    p.cards.root.renderOrder = 1.8; // under the family, over all else
    above.add(p.root, p.cards.root);
    post();
    dirty = true;
  }, (e) => console.warn('map: no bus signs', e));
  return api;
}
export type Scene = Awaited<ReturnType<typeof startScene>>;
// What the map of the family needs of it: the 2D map (../flat/FlatMap.tsx) can do the same
export type Playing = { id: string; x: number; y: number; share: number; trail: () => Point[] }; // trail: what is behind them, for the 2D map
export type MapScene = Pick<Scene, 'play' | 'open' | 'beside' | 'have' | 'again' | 'empty' | 'people' | 'signs' | 'shots' | 'route' | 'rails' | 'fly' | 'zoom' | 'land' | 'toSpace' | 'cover' | 'at' | 'hit' | 'hitShot' | 'hitStop' | 'fixed' | 'redraw'
  | 'turned' | 'north' | 'turnTo' | 'under' | 'pins' | 'pan' | 'drive' | 'look' | 'fling' | 'swing' | 'pinch' | 'rest' | 'resize' | 'stop'>;
