// The 2D map, for phones that are too slow for the 3D one. MapLibre draws it and knows its own fingers; what stands on it is
// Zia's. To the rest of Zia it is a `MapScene`, as the 3D one is, with everything in the metres of the first country's map.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec';
import { AccessibilityInfo, Image, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Camera as Eye, GeoJSONSource, Images, Layer, Map as MapLibre, Marker, type CameraRef, type ViewStateChangeEvent } from '@maplibre/maplibre-react-native';
import { Face } from '../family/Face';
import { countryAt } from '../maps/countries';
import { everything, project, unproject, unweb, web, type Archive, type FlatLod, type Manifest } from '../maps/pack';
import { group, labels } from '../map/labels';
import type { Point } from '../map/line';
import { guessed, Tag, type Said } from '../map/Names';
import type { Marker as One, Placed } from '../map/people';
import type { Band } from '../map/rails';
import { prints, SHOT, type Print } from '../map/prints';
import type { MapScene, Playing, Seen } from '../map/scene';
import type { ShotAt } from '../map/shots';
import { Fleet } from '../bus/drive';
import type { BusSign } from '../map/buses';
import type { Sign } from '../map/signs';
import type { Spot } from '../map/sky';
import { useTheme } from '../theme';
import { folder, letters, tiles } from './disk';
import { flatStyle, WAY_UNDER } from './style';
import { distanceAt, onScreen, pieces, under, world, zoomAt, type Camera, type Size } from './view';

// as on the 3D map: beacon.webp from brand/build_avatars.py in parts of its size (people.ts), the photos (shots.ts), the signs (signs.ts)
const HIGH = 78, WIDE = HIGH * (344 / 432), TIP = 0.993, FACE = { x: 0.4904, y: 0.405, size: 0.596 }, APART = 0.72 * WIDE;
const SIDE = 54, POINT = 10;
const SIZE = { stop: 28, open: 40, place: 42 }, ORDER = ['stop', 'open', 'place'] as const, CELL = 128;
const SIGNS = { stop: require('../../assets/map/sign-stop.webp') as number, open: require('../../assets/map/sign-open.webp') as number, place: require('../../assets/map/sign-place.webp') as number,
  bus5aa82e: require('../../assets/map/bus-5aa82e.webp') as number, buse8f79: require('../../assets/map/bus-e8f79.webp') as number,
  'bus5aa82e-2': require('../../assets/map/bus-5aa82e-2.webp') as number, 'buse8f79-2': require('../../assets/map/bus-e8f79-2.webp') as number }; // the bus of map/coach.ts from above, by its paint; -2: a double decker
const BUS = 0.45; // of its picture: 48 points long
const DRIVEN = '#0E8F79', AHEAD = '#9DB3AE', PALE = 0.4; // PALE: what is still to come while a way is played (line.ts)
const CLOSEST = 19.5, FIRST = 900; // metres
const STEPS_BACK: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 14.5, 1, 16.5, 0.35]; // the metro lines, behind the streets from near
const REGROUP = 0.2; // of a zoom step: who stands side by side is worked out again

type Hears = {
  onView(v: Seen): void; closed(at: Spot): boolean; onEdge(at: Spot): void; onDark(dark: boolean): void; onPlaced(p: Placed[] | null): void;
  onTap(x: number, y: number): void; onHold(x: number, y: number): void; onHands(): void;
};
type Props = { hears: Hears; onStart: (scene: MapScene | null) => void; naming: (ids: string[]) => Said | null; area: () => { width: number; top: number; bottom: number; tools: number }; quiet: boolean };
type Goal = { x: number; y: number; distance: number };
const none = () => undefined;
const written = (s: Sign) => (s.says ? [s.says.title, s.says.note].filter(Boolean).join('\n') : '');

export default function FlatMap({ hears, onStart, naming, area, quiet }: Props) {
  const dark = useTheme().scheme === 'dark';
  const eye = useRef<CameraRef>(null), tell = useRef(hears);
  tell.current = hears;
  const [lands, setLands] = useState<Manifest[]>([]); // the first one is the one everything is measured on
  const [held, setHeld] = useState<string[]>([]);
  const [size, setSize] = useState<Size | null>(null);
  const [first, setFirst] = useState<Goal | null>(null);
  const [fonts, setFonts] = useState<string | null>(null);
  const [laid, setLaid] = useState(0); // counts up when new files lie there
  const [crowd, setCrowd] = useState<One[]>([]);
  const [photos, setPhotos] = useState<ShotAt[]>([]);
  const [posts, setPosts] = useState<Sign[]>([]);
  const [way, setWay] = useState<{ points: Point[]; done: number }>({ points: [], done: -1 });
  const [play, setPlay] = useState<(Omit<Playing, 'trail'> & { trail: Point[] }) | null>(null);
  const [bands, setBands] = useState<{ bands: Band[]; dots: { x: number; y: number }[] }>({ bands: [], dots: [] });
  const [camera, setCamera] = useState<Camera | null>(null); // where it rests
  const [, setWider] = useState(0);
  const [drove, setDrove] = useState(0); // counts up while buses drive
  const [fleet] = useState(() => new Fleet<BusSign>());
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then((v) => { fleet.still = v; }, () => undefined); }, []);
  const kept = useRef({ goal: { x: 0, y: 0, distance: FIRST } as Goal, lift: 0, now: null as Camera | null, ready: false, base: null as Manifest | null, size: { width: 1, height: 1 }, people: [] as { id: string; x: number; y: number; size: number }[], shots: [] as Print[], posts: [] as Sign[], side: new Map<string, 0 | 1>(), wide: new Map<string, number>() }).current;
  const base = lands[0] ?? null;
  Object.assign(kept, { base, posts });

  const lonLat = (m: Manifest, p: { x: number; y: number }) => { const [lon, lat] = unproject(m.origin, p.x, p.y); return { lon, lat }; };
  const limits = (m: Manifest, zoom: number) => Math.min(CLOSEST, Math.max(m.flat?.zooms.wide[0] ?? 8, zoom));
  // the middle of the screen, so that the goal stands in the middle of what the cards leave free
  const aimed = (m: Manifest, g: Goal): Camera => {
    const zoom = limits(m, zoomAt(g.distance, kept.size.height, m.origin)), [x, y] = web(lonLat(m, g));
    return { x, y: y + kept.lift / world(zoom), zoom };
  };
  const stop = (c: Camera, duration: number) => { const { lon, lat } = unweb(c.x, c.y); return { center: [lon, lat] as [number, number], zoom: c.zoom, duration, easing: duration ? 'ease' as const : undefined }; };
  const go = (g: Partial<Goal>, duration = 500) => {
    Object.assign(kept.goal, g);
    if (!kept.base || !kept.ready) return; // it opens there
    void eye.current?.setStop(stop(aimed(kept.base, kept.goal), duration)).catch(none);
  };

  const [scene] = useState((): MapScene => ({
    open(m, x, y, shas, landed) {
      kept.goal = { x, y, distance: landed ? 1_600 : FIRST };
      setLands((all) => [m, ...all.filter((o) => o.country !== m.country)]);
      setHeld([...shas]);
      setFirst((f) => f ?? kept.goal);
      kept.base = m;
      go({}, 0);
    },
    beside: (all) => setLands(([m]) => (m ? [m, ...all.filter((o) => o.country !== m.country)] : [])),
    have: (shas) => setHeld((h) => (h.length === shas.length && h.every((x, i) => x === shas[i]) ? h : shas)),
    people: setCrowd, shots: setPhotos, signs: (list) => { fleet.set(list.filter((s): s is BusSign => s.kind === 'bus'), Date.now()); setPosts(list); }, route: (points, done) => setWay({ points, done }), play: (p) => setPlay(p && { ...p, trail: p.trail() }), rails: (all, dots) => setBands({ bands: all, dots }),
    fly: ({ x, y, distance }) => go({ ...(x !== undefined && y !== undefined ? { x, y } : {}), ...(distance ? { distance } : {}) }),
    zoom: (by) => go({ distance: kept.goal.distance / by }, 260),
    land: (x, y) => go({ x, y, distance: 1_600 }, 0),
    cover: (top, bottom) => { const lift = (bottom - top) / 2; if (lift !== kept.lift) { kept.lift = lift; go({}, 260); } },
    at: (x, y) => (kept.now ? unweb(...under(x, y, kept.now, kept.size)) : null),
    hit(x, y) {
      let best: { id: string; d: number } | undefined;
      for (const o of kept.people) { const d = Math.hypot(o.x - x, o.y - HIGH * o.size * (TIP - FACE.y) - y); if (d < 34 * o.size && (!best || d < best.d)) best = { id: o.id, d }; }
      return best?.id;
    },
    hitShot: (x, y) => [...kept.shots].reverse().find((o) => Math.max(Math.abs(o.x - x), Math.abs(o.y - POINT - SIDE / 2 - y)) < SIDE / 2 + 3)?.ids,
    redraw: () => undefined, // React draws its names
    hitStop(x, y) {
      const { now, base: m } = kept;
      if (!now || !m) return undefined;
      let best: { id: string; d: number } | undefined;
      for (const o of [...fleet.spots(Date.now()).map((b) => ({ id: b.it.id, x: b.x, y: b.y })), ...kept.posts.filter((s) => s.kind !== 'bus')]) { const p = onScreen(lonLat(m, o), now, kept.size), d = Math.hypot(p.x - x, p.y - y); if (d < 26 && (!best || d < best.d)) best = { id: o.id, d }; }
      return best?.id;
    },
    // always north up, without a globe, and MapLibre stops drawing by itself when nothing moves
    turned: () => 0, north: none, fixed: none, toSpace: async () => undefined, turnTo: none, under: () => null, pins: none, pan: none, drive: none, look: none, fling: none, swing: none, pinch: none, rest: none, resize: none, again: none, empty: () => false, stop: none,
  }));
  useEffect(() => { tiles.recount(); onStart(scene); return () => onStart(null); }, []);
  useEffect(() => { letters().then(setFonts, (e) => { console.warn('map: no letters', e); setFonts(folder()); }); }, []); // then without names
  useEffect(() => tell.current.onDark(dark), [dark]);

  // --- what lies on the phone ---
  const have = useMemo(() => new Set(held), [held]);
  useEffect(() => {
    if (!lands.length) return;
    let shown = 0;
    void tiles.lay(lands.map((m) => ({ cc: m.country, archives: (m.flat?.archives ?? []).filter((a) => have.has(a.sha256)) })), (whole) => {
      // each time the map is drawn anew, so not with every single file
      if (!whole && Date.now() - shown < 4_000) return;
      shown = Date.now();
      setLaid((n) => n + 1);
    });
  }, [lands, have]);
  const inSight = (c: Camera, m: Manifest) => {
    const { width, height } = kept.size, corner = (x: number, y: number) => { const p = unweb(...under(x, y, c, { width, height })); return project(m.origin, p.lon, p.lat); };
    const [w, n] = corner(0, 0), [e, s] = corner(width, height);
    return pieces(m, [w, s, e, n], c.zoom) as Archive<FlatLod>[];
  };
  // only the countries in sight, as each one means more to draw
  const drawn = lands.filter((m, i) => m.flat && (!i || (camera && inSight(camera, m).length))).map((m) => ({ cc: m.country, zooms: m.flat!.zooms }));
  const style = useMemo(() => (fonts ? flatStyle(dark, `${folder()}${'/.'.repeat(laid % 4)}`, fonts, drawn) : null), [dark, fonts, laid, JSON.stringify(drawn)]); // another way to write the same folder, so that it is read again; four of them, as two steps can come at once

  // --- moving ---
  function moved({ center, zoom, userInteraction }: ViewStateChangeEvent, rests: boolean) {
    const m = kept.base;
    if (!m) return;
    const [x, y] = web({ lon: center[0], lat: center[1] }), c = { x, y, zoom };
    kept.now = c;
    if (userInteraction) {
      tell.current.onHands();
      const at = unweb(x, y - kept.lift / world(zoom)), [gx, gy] = project(m.origin, at.lon, at.lat);
      kept.goal = { x: gx, y: gy, distance: distanceAt(zoom, kept.size.height, m.origin) };
    }
    if (rests || !camera || Math.abs(camera.zoom - zoom) > REGROUP) setCamera(c);
  }
  // it rests: what is in sight, and what of that is still to be fetched
  useEffect(() => {
    if (!camera || !base) return;
    const { x, y, distance } = kept.goal, at = lonLat(base, kept.goal), there = countryAt(at)?.code;
    if (tell.current.closed(at)) tell.current.onEdge(at);
    tell.current.onView({
      x, y, distance, cc: lands.find((m) => m.country === there)?.country ?? base.country,
      parts: lands.flatMap((m) => {
        const all = inSight(camera, m);
        return all.length ? [{ cc: m.country, missing: all.filter((a) => !have.has(a.sha256)).map((a) => a.file), seen: new Set(all.filter((a) => have.has(a.sha256)).map((a) => a.file)) }] : [];
      }),
    });
  }, [camera, lands, have]);

  // --- who and what stands on it ---
  const stand = useMemo(() => {
    if (!camera || !base || !size) return { people: [], placed: [], shots: [] };
    const spots = crowd.map((o) => (o.id === play?.id ? { ...o, x: play.x, y: play.y } : o)).map((o) => ({ o, at: lonLat(base, o), size: o.picked || o.sos ? 1.3 : 1 })).map((s) => ({ ...s, ...onScreen(s.at, camera, size), id: s.o.id }));
    const rows = group(spots.map(({ id, x, y }) => ({ id, x, y })), 0.6 * WIDE).map((row) => row.map((r, i) => ({ ...spots.find((s) => s.id === r.id)!, aside: (i - (row.length - 1) / 2) * APART })));
    const placed = rows.map((row): Placed => {
      const big = Math.max(...row.map((s) => s.size));
      return { ids: row.map((s) => s.id), x: row.reduce((n, s) => n + s.x + s.aside, 0) / row.length, y: row[0]!.y - HIGH * big * (TIP - FACE.y), half: ((row.length - 1) * APART + WIDE * big) / 2 };
    });
    const pics = photos.map((p) => ({ id: p.id, ...onScreen(lonLat(base, p), camera, size), d: 0 }));
    const shots = prints(pics, placed, SIDE).filter((g) => g.x > -size.width && g.x < 2 * size.width && g.y > -size.height && g.y < 2 * size.height).sort((a, b) => a.y - b.y);
    return { people: rows.flat().sort((a, b) => a.y - b.y || (a.id < b.id ? -1 : 1)), placed, shots };
  }, [camera, base, size, crowd, photos, play]);
  kept.people = stand.people.map((s) => ({ id: s.id, x: s.x + s.aside, y: s.y, size: s.size }));
  kept.shots = stand.shots;
  useEffect(() => tell.current.onPlaced(stand.placed), [stand]);
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const asked = useRef(new Map<string, number>()).current;
  useEffect(() => {
    for (const g of stand.shots) {
      if (pictures[g.id] || Date.now() - (asked.get(g.id) ?? 0) < 30_000) continue;
      asked.set(g.id, Date.now());
      photos.find((p) => p.id === g.id)?.load().then((uri) => { if (uri) setPictures((all) => ({ ...all, [g.id]: uri })); }, (e) => console.warn('map: no photo', (e as Error).message));
    }
  }, [stand.shots]);

  // the buses on their way: once a second is enough at the pace they have here
  useEffect(() => {
    const beat = setInterval(() => { if (fleet.moving(Date.now())) setDrove((n) => n + 1); else clearInterval(beat); }, 1_000);
    return () => clearInterval(beat);
  }, [posts]);

  // names beside them: laid out while the map rests, and then the map carries them along
  const all = [...stand.placed, ...stand.shots.filter((g) => pictures[g.id]).map((g): Placed => ({ ids: g.ids.map((id) => SHOT + id), x: g.x, y: g.y - POINT - SIDE / 2, half: SIDE / 2 }))];
  const said = quiet || !camera || !size ? [] : all.flatMap((p) => { const s = naming(p.ids); return s ? [{ p, s, key: p.ids.join() }] : []; });
  const names = labels(said.map(({ p, s, key }) => ({ key, x: p.x, y: p.y, half: p.half, width: kept.wide.get(`${s.title}|${s.note}`) ?? guessed(s) })), area(), all.filter((p) => !said.some((s) => s.p === p)), kept.side);
  kept.side = new Map(names.map((l) => [l.key, l.side]));

  const data = useMemo(() => {
    const at = (p: { x: number; y: number }) => { const { lon, lat } = lonLat(base!, p); return [lon, lat]; };
    const points = (list: (GeoJSON.GeoJsonProperties & { x: number; y: number })[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: base ? list.map(({ x, y, ...properties }) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: at({ x, y }) } })) : [] });
    return {
      signs: points(posts.flatMap((s) => { const n = ORDER.indexOf(s.kind as 'stop'); return n < 0 ? [] : [{ x: s.x, y: s.y, icon: s.kind, size: SIZE[ORDER[n]!] / CELL, order: n, name: written(s) }]; })),
      buses: points(fleet.spots(Date.now()).map(({ it, x, y, dx, dy }) => ({ x, y, icon: `bus${it.paint.toString(16)}${it.deck === 2 ? '-2' : ''}`, turn: (Math.atan2(dx, dy) * 180) / Math.PI, name: written(it) }))),
      rings: points(crowd.filter((o) => o.picked || o.sos).map((o) => ({ x: o.x, y: o.y, sos: o.sos }))),
    };
  }, [base, posts, crowd, drove]);
  // the way, and what of it has been played
  const road = useMemo(() => coloured(base, way.points, way.done), [base, way]);
  const trail = useMemo(() => coloured(base, play?.trail ?? [], Infinity), [base, play]);

  const lines = useMemo((): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection', features: base ? bands.bands.map((b) => ({ type: 'Feature', properties: { tint: b.colour }, geometry: { type: 'LineString', coordinates: b.points.map((p) => { const { lon, lat } = lonLat(base, p); return [lon, lat]; }) } })) : [],
  }), [base, bands]);
  const dots = useMemo((): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection', features: base ? bands.dots.map((p) => { const { lon, lat } = lonLat(base, p); return { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lon, lat] } }; }) : [],
  }), [base, bands]);

  return (
    <View style={StyleSheet.absoluteFill} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (!width || !height) return; kept.size = { width, height }; setSize({ width, height }); go({}, 0); }}>
      {!!style && !!first && !!base && !!size && (
        <MapLibre style={StyleSheet.absoluteFill} mapStyle={style} touchRotate={false} touchPitch={false} attribution={false} logo={false} compass={false}
          onDidFinishLoadingMap={() => { if (kept.ready) return; kept.ready = true; go({}, 0); }}
          onRegionIsChanging={(e) => moved(e.nativeEvent, false)} onRegionDidChange={(e) => moved(e.nativeEvent, true)}
          onPress={(e) => tell.current.onTap(...e.nativeEvent.point)} onLongPress={(e) => tell.current.onHold(...e.nativeEvent.point)}>
          <Eye ref={eye} initialViewState={stop(aimed(base, kept.goal), 0)} minZoom={base.flat?.zooms.wide[0] ?? 8} maxZoom={CLOSEST} />
          <Images images={SIGNS} />
          <GeoJSONSource id="rails" data={lines}>
            <Layer id="rail-edge" type="line" beforeId={WAY_UNDER} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#FFFFFF', 'line-width': 6.5, 'line-opacity': STEPS_BACK }} />
            <Layer id="rail-line" type="line" beforeId={WAY_UNDER} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': ['get', 'tint'], 'line-width': 4, 'line-opacity': STEPS_BACK }} />
          </GeoJSONSource>
          <GeoJSONSource id="platforms" data={dots}>
            <Layer id="platform" type="circle" beforeId={WAY_UNDER} paint={{ 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 14, 5], 'circle-color': '#FFFFFF', 'circle-stroke-color': '#15161D', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 14, 2.2] }} />
          </GeoJSONSource>
          <GeoJSONSource id="way" data={road}>
            <Layer id="way-edge" type="line" beforeId={WAY_UNDER} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#FFFFFF', 'line-width': 9, 'line-opacity': play ? PALE : 1 }} />
            <Layer id="way-line" type="line" beforeId={WAY_UNDER} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': ['get', 'tint'], 'line-width': 5.5, 'line-opacity': play ? PALE : 1 }} />
          </GeoJSONSource>
          <GeoJSONSource id="trail" data={trail}>
            <Layer id="trail-edge" type="line" beforeId={WAY_UNDER} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#FFFFFF', 'line-width': 9 }} />
            <Layer id="trail-line" type="line" beforeId={WAY_UNDER} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': ['get', 'tint'], 'line-width': 5.5 }} />
          </GeoJSONSource>
          <GeoJSONSource id="rings" data={data.rings}>
            <Layer id="ring" type="circle" paint={{ 'circle-radius': ['case', ['get', 'sos'], 48, 30], 'circle-color': ['case', ['get', 'sos'], '#FF3B3F', '#FFB86B'], 'circle-opacity': 0.25, 'circle-stroke-width': 4, 'circle-stroke-color': ['case', ['get', 'sos'], '#FF3B3F', '#FFB86B'] }} />
          </GeoJSONSource>
          <GeoJSONSource id="signs" data={data.signs}>
            <Layer id="sign" type="symbol" layout={{
              'icon-image': ['get', 'icon'], 'icon-size': ['get', 'size'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'order'],
              'text-field': ['get', 'name'], 'text-font': ['ZiaBold'], 'text-size': 13, 'text-anchor': 'left', 'text-justify': 'left', 'text-offset': [1.7, 0], 'text-optional': true,
            }} paint={{ 'text-color': dark ? '#D5D7E2' : '#15161D', 'text-halo-color': dark ? '#121423' : '#FFFFFF', 'text-halo-width': 1.8 }} />
          </GeoJSONSource>
          <GeoJSONSource id="buses" data={data.buses}>
            <Layer id="bus" type="symbol" layout={{
              'icon-image': ['get', 'icon'], 'icon-size': BUS, 'icon-rotate': ['get', 'turn'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
              'text-field': ['get', 'name'], 'text-font': ['ZiaBold'], 'text-size': 13, 'text-anchor': 'left', 'text-justify': 'left', 'text-offset': [2, 0], 'text-allow-overlap': true,
            }} paint={{ 'text-color': dark ? '#D5D7E2' : '#15161D', 'text-halo-color': dark ? '#121423' : '#FFFFFF', 'text-halo-width': 1.8 }} />
          </GeoJSONSource>
          {stand.shots.filter((g) => pictures[g.id]).map((g) => {
            const { lon, lat } = lonLat(base, photos.find((p) => p.id === g.id)!);
            return <Marker key={`shot-${g.id}`} lngLat={[lon, lat]} anchor="bottom" offset={[g.aside, 0]} onPress={(e) => tell.current.onTap(...e.nativeEvent.point)}><Shot uri={pictures[g.id]!} /></Marker>;
          })}
          {stand.people.map(({ o, at, size: by, aside }) => (
            <Marker key={o.id} lngLat={[at.lon, at.lat]} anchor="bottom" offset={[aside, (1 - TIP) * HIGH * by]} style={{ zIndex: o.sos ? 3 : o.picked ? 2 : 1 }} onPress={(e) => tell.current.onTap(...e.nativeEvent.point)}><Beacon one={o} by={by} /></Marker>
          ))}
          {names.map((l) => {
            const { p, s, key } = said.find((x) => x.key === l.key)!, here = unweb(...under(p.x, p.y, camera!, size));
            return (
              <Marker key={`name-${key}`} lngLat={[here.lon, here.lat]} anchor={l.side ? 'right' : 'left'} offset={[l.side ? -p.half - 4 : p.half + 4, 0]} style={{ zIndex: 4 }} onPress={() => tell.current.onTap(p.x, p.y)}>
                <Tag said={s} onWide={(width) => { const k = `${s.title}|${s.note}`; if (kept.wide.get(k) !== width) { kept.wide.set(k, width); setWider((n) => n + 1); } }} />
              </Marker>
            );
          })}
        </MapLibre>
      )}
    </View>
  );
}

// A line in the colours of its parts; `done`: up to which point it has been driven
function coloured(base: Manifest | null, points: Point[], done: number): GeoJSON.FeatureCollection {
  const parts: { tint: string; line: number[][] }[] = [];
  const at = (p: Point) => unproject(base!.origin, p.x, p.y) as number[];
  if (base) points.forEach((p, i) => {
    const before = points[i - 1];
    if (!before) return;
    const tint = p.tint ?? (i <= done ? DRIVEN : AHEAD), last = parts.at(-1);
    if (last?.tint === tint) last.line.push(at(p)); else parts.push({ tint, line: [at(before), at(p)] });
  });
  return { type: 'FeatureCollection', features: parts.map(({ tint, line }) => ({ type: 'Feature', properties: { tint }, geometry: { type: 'LineString', coordinates: line } })) };
}

// The glass beacon with someone's picture. Its picture has two halves: as usual, and grey for a place that is old
function Beacon({ one, by }: { one: One; by: number }) {
  const [w, h] = [WIDE * by, HIGH * by], face = FACE.size * w;
  return (
    <View style={{ width: w, height: h, overflow: 'hidden' }}>
      <Image source={require('../../assets/map/beacon.webp') as number} style={{ position: 'absolute', left: one.old ? -w : 0, top: 0, width: 2 * w, height: h }} resizeMode="stretch" />
      <View style={{ position: 'absolute', left: FACE.x * w - face / 2, top: FACE.y * h - face / 2, opacity: one.old ? 0.55 : 1 }}><Face id={one.avatar} size={face} /></View>
    </View>
  );
}

function Shot({ uri }: { uri: string }) {
  return (
    <View style={{ width: SIDE, height: SIDE + POINT, alignItems: 'center' }}>
      <Svg width={22} height={POINT + 4} viewBox="0 0 22 14" style={{ position: 'absolute', bottom: 0 }}><Path d="M0 0h22L11 14z" fill="#FFFFFF" /></Svg>
      <View style={{ width: SIDE, height: SIDE, borderRadius: 14, backgroundColor: '#FFFFFF', padding: 3.5 }}><Image source={{ uri }} style={{ flex: 1, borderRadius: 10.5 }} /></View>
    </View>
  );
}
