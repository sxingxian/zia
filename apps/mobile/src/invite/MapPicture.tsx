// Draws a place in 3D once and keeps the picture. No person, home or photo is given to this map, so none can be on it.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { unpack } from '../map/unpack';
import { startScene, type Scene } from '../map/scene';
import { maps, net } from '../maps/maps';
import { project } from '../maps/pack';
import { SIDE } from './Card';
import { keepMap } from './files';
import { afternoon, type View as Place } from './picture';

const PATIENCE = 15_000; // ms: then with what is on the phone

export function MapPicture({ cc, place, name, onMade }: { cc: string; place: Place; name: string; onMade: (uri: string | null) => void }) {
  const canvas = useRef<CanvasRef>(null), tell = useRef(onMade);
  tell.current = onMade;
  const [laid, setLaid] = useState(false);
  useEffect(() => {
    if (!laid) return;
    let gone = false, scene: Scene | undefined;
    const stop = () => { const s = scene; scene = undefined; try { s?.stop(); } catch (e) { console.warn('invite:', e); } }; // one that broke may not even stop
    const held = () => Object.keys(maps.get().blocks);
    const off = maps.subscribe(() => scene?.have(held()));
    (async () => {
      const context = canvas.current?.getContext('webgpu'), m = await maps.manifest(cc);
      if (!context || !m) throw new Error('no map');
      const { mobile } = await net();
      const nothing = () => undefined;
      scene = await startScene(context, {
        read: (a) => maps.read(a.sha256), unpack, bare: true, light: maps.get().prefs.look === 'light', clock: (at) => afternoon(at.lon, Date.now()),
        onView: (v) => { if (!mobile) for (const p of v.parts) if (p.missing.length) void maps.look(p.cc, p.missing); }, // never on mobile data, only for a picture
        closed: () => false, owns: () => true, onLeave: nothing, onLand: nothing, onEdge: nothing, onDark: nothing, onGlobe: nothing, onMoved: nothing, onPlaced: nothing,
      });
      if (gone) return stop();
      scene.open(m, ...project(m.origin, place.at.lon, place.at.lat), held());
      scene.fly({ distance: place.distance, turn: 0.6, tip: 0.16 });
      const dots = await scene.print(SIDE, PATIENCE, !mobile);
      stop();
      const uri = dots && await keepMap(dots, SIDE, name);
      if (!gone) tell.current(uri);
    })().catch((e) => { console.warn('invite:', e); stop(); if (!gone) tell.current(null); });
    return () => { gone = true; off(); stop(); };
  }, [laid, cc, place, name]);
  return (
    <View style={StyleSheet.absoluteFill} onLayout={() => setLaid(true)}>
      <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B152259' }]}><ActivityIndicator color="#FFFFFF" size="large" /></View>
    </View>
  );
}
