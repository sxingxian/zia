// Makes the film, one picture after the other, and shows each as it is made
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import type { LonLat, Space } from '@zia/shared';
import { views } from '../invite/picture';
import { unpack } from '../map/unpack';
import { startScene, type Scene } from '../map/scene';
import { byCode } from '../maps/countries';
import { maps, net } from '../maps/maps';
import { project } from '../maps/pack';
import { picture } from '../moments/store';
import type { Shot } from '../moments/moments';
import { TRIAL } from '../trial';
import { blur, camera, clock, FILM, layers, reachable, script } from './film';
import { film as native, filmUri, png } from './files';
import { makeTop } from './top';
import { month } from './words';
import { Words, type Said } from './Words';

const AWAKE = 'year', PATIENCE = 60_000, ONE = 4_000; // ms: for the map from our server, and for one picture
let before: Promise<unknown> = Promise.resolve(); // one film at a time: one that was cancelled first puts its things away
type Props = { space: Space; home: LonLat | null; cc: string; year: number; count: number; shots: Shot[]; fps?: number; hold: () => boolean; onPart: (part: number) => void; onDone: (uri: string | null) => void };

export function Make({ space, home, cc, year, count, shots, fps = FILM.fps, hold, onPart, onDone }: Props) {
  const canvas = useRef<CanvasRef>(null), now = useRef({ hold, onPart, onDone });
  now.current = { hold, onPart, onDone };
  const [said] = useState<Said>(() => ({ family: space.name, year, count, stops: shots.map((s) => ({ month: month(s.taken), text: s.text })) }));
  const [words, setWords] = useState<Parameters<Parameters<typeof Words>[0]['onMade']>[0] | null>(null), keep = useCallback(setWords, []);
  const [laid, setLaid] = useState(false);
  useEffect(() => { // a phone that can't draw them says so too
    const late = words ? undefined : setTimeout(() => { console.warn('year: no words'); now.current.onDone(null); }, PATIENCE);
    return () => clearTimeout(late);
  }, [words]);
  useEffect(() => {
    if (!words || !laid || !native) return;
    let gone = false, scene: Scene | undefined, top: Awaited<ReturnType<typeof makeTop>> | undefined, off = () => {};
    const stop = () => { const s = scene; scene = undefined; off(); try { top?.dispose(); s?.stop(); } catch (e) { console.warn('year:', e); } };
    const rest = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
    const waited = async () => { while (!gone && (AppState.currentState !== 'active' || now.current.hold())) await rest(500); if (gone) throw new Error('left'); }; // an SOS has the phone to itself
    before = before.then(async () => {
      await waited();
      void activateKeepAwakeAsync(AWAKE).catch(() => undefined);
      const context = canvas.current?.getContext('webgpu'), m = await maps.manifest(cc);
      if (!context || !m) throw new Error('no map');
      const middle = views(byCode.get(cc)?.towns ?? [], home).find((v) => v.label === 'Our city')?.at ?? { lon: m.origin[0], lat: m.origin[1] };
      const xy = (p: LonLat) => { const [x, y] = project(m.origin, p.lon, p.lat); return { x, y }; };
      const plan = script(shots.map((s) => { const at = blur(s.at, home); return at && reachable(at, middle) ? xy(at) : null; }), xy(middle));
      const photos = await Promise.all(shots.map((s) => picture(space.id, s.id, 'big')));
      if (photos.some((p) => !p)) throw new Error('no photo');
      const { mobile } = await net(), nothing = () => undefined, held = () => Object.keys(maps.get().blocks);
      let t = 0;
      await waited();
      scene = await startScene(context, {
        read: (a) => maps.read(a.sha256), unpack, bare: true, light: maps.get().prefs.look === 'light', clock: (at) => clock(plan, t, at.lon, year),
        onView: (v) => { if (!mobile) for (const p of v.parts) if (p.missing.length) void maps.look(p.cc, p.missing); }, // never on mobile data
        closed: () => false, owns: () => true, onLeave: nothing, onLand: nothing, onEdge: nothing, onDark: nothing, onGlobe: nothing, onMoved: nothing, onPlaced: nothing,
      });
      off = maps.subscribe(() => scene?.have(held()));
      const at = xy(middle);
      scene.open(m, at.x, at.y, held());
      top = await makeTop({ title: png('title', words.title), end: png('end', words.end), stops: shots.map((s, i) => ({ photo: photos[i]!, w: s.w, h: s.h, words: png(`words${i}`, words.words[i]!) })) });
      const run = scene.film(FILM.wide, FILM.high, top.scene), total = Math.round(plan.ends * fps), end = Date.now() + PATIENCE;
      if (!mobile) for (let i = 0; i < total; i += Math.ceil(fps / 3)) while (run.lacks(camera(plan, i / fps)) && Date.now() < end) { await rest(300); await waited(); }
      const uri = filmUri(year), began = Date.now();
      let late = 0; // pictures that went without a part of the map that is on the phone
      await native!.start(uri, FILM.wide, FILM.high, fps);
      for (let i = 0; i < total; i++) {
        await waited();
        t = i / fps;
        top.set(layers(plan, t));
        const from = Date.now(), dots = await run.shoot(camera(plan, t), ONE);
        if (Date.now() - from > ONE) late++;
        await native!.add(dots);
        if (i % 6 === 0 && !gone) now.current.onPart(i / total);
      }
      await native!.finish();
      if (TRIAL) console.log('film:', total, 'pictures in', Math.round((Date.now() - began) / 1000), 's,', late, 'late');
      run.end(); stop();
      if (!gone) now.current.onDone(uri);
    }).catch(async (e) => { console.warn('year:', (e as Error).message); await native!.drop().catch(() => undefined); stop(); if (!gone) now.current.onDone(null); }).finally(() => void deactivateKeepAwake(AWAKE).catch(() => undefined));
    return () => { gone = true; };
  }, [words, laid]);
  return (
    <View style={StyleSheet.absoluteFill} onLayout={() => setLaid(true)}>
      {!words && <Words said={said} onMade={keep} />}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: '#0B1522' }]} />
      <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
    </View>
  );
}
