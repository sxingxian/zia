// The way on the whole map, played as a little film: the camera goes from part to part while the person's own marker walks,
// rides and drives along it. A finger on the map keeps the camera where it was put.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, View } from 'react-native';
import type { LonLat } from '@zia/shared';
import { byBus, upper } from '../family/say';
import { P } from '../paths';
import { eased, parts } from '../roads/play';
import { drawn } from '../roads/rides';
import { trip, useTrip } from '../roads/store';
import { metres, minutes, part, point } from '../roads/way';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { Button } from '../ui';
import { Badge, Dot, Head, onFoot, placeOf } from './DirectionSheets';
import { Panel } from './FamilySheets';
import type { MapScene } from './scene';

const OPENS = 1_300, TURNS = 900, BEAT = 40; // ms: all of the way first; to the next part; between two pictures
const NEAREST = 260; // metres from the ground

// spot: a place in the map's metres; look: brings these points into view; covered: by the card, so the view fits again when that changes
export function PlayWay({ me, scene, spot, look, covered, hands, onClose }: {
  me: string; scene: MapScene | null; spot: (p: LonLat) => [number, number]; look: (points: LonLat[], least: number) => void; covered: number; hands: () => number; onClose: () => void;
}) {
  const t = useTrip(), { c } = useTheme();
  const way = t.ways[t.mode]!, all = useMemo(() => parts(way), [way]);
  const [now, setNow] = useState(-1); // which part; -1: all of it, before the first and after the last
  const [runs, setRuns] = useState(true), [over, setOver] = useState(false);
  const bars = useMemo(() => all.map(() => new Animated.Value(0)), [all]);
  const at = useRef({ part: -1, ms: 0, since: Date.now() }).current; // ms: into this part, with the camera's way there
  const with_ = useRef({ scene, spot, look, hands }); with_.current = { scene, spot, look, hands };

  const line = way.line ?? way;
  const aim = (n: number) => { if (with_.current.hands() < at.since) with_.current.look(n < 0 ? way.points : part(line, all[n]!.from, all[n]!.to), NEAREST); };
  const stand = (along: number) => {
    const [x, y] = with_.current.spot(point(line, along));
    with_.current.scene?.play({ id: me, x, y, share: along / way.metres, trail: () => (along > 0 ? drawn(way, 0, along).map((p) => { const [x1, y1] = with_.current.spot(p); return { x: x1, y: y1, tint: p.tint }; }) : []) });
  };
  function begin() { Object.assign(at, { part: -1, ms: 0, since: Date.now() }); for (const b of bars) b.setValue(0); setNow(-1); setOver(false); setRuns(true); stand(0); aim(-1); }

  useEffect(begin, [way, scene]);
  useEffect(() => () => with_.current.scene?.play(null), [scene]);
  useEffect(() => aim(over ? -1 : at.part), [covered]);
  useEffect(() => {
    if (!runs || over) return;
    let last = Date.now(), still = false, timer: ReturnType<typeof setTimeout>;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { still = v; }, () => undefined);
    const beat = () => {
      const time = Date.now(), p = all[at.part];
      at.ms += Math.min(250, time - last); last = time; // behind another app the film waits
      if (!p ? at.ms > OPENS : at.ms > TURNS + p.ms) {
        if (p) { bars[at.part]!.setValue(1); stand(p.to); }
        if (at.part === all.length - 1) { at.part = -1; stand(way.metres); setNow(-1); setOver(true); aim(-1); return; }
        at.part++; at.ms = 0; setNow(at.part); aim(at.part);
      } else if (p && at.ms > TURNS) {
        const f = still ? 1 : eased((at.ms - TURNS) / p.ms); // for who wants less motion: each part at once
        bars[at.part]!.setValue(f); stand(p.from + (p.to - p.from) * f);
      }
      timer = setTimeout(beat, BEAT);
    };
    beat();
    return () => clearTimeout(timer);
  }, [runs, over, way, scene]);

  const p = all[now], ride = p && p.leg % 2 ? way.rides![p.leg >> 1]! : null, last = !p || p.leg === (way.rides?.length ?? 0) * 2;
  const next = p && !last && !ride ? way.rides![p.leg >> 1]! : null;
  const by = way.rides ? 'walk' : t.mode === 'drive' ? 'drive' : 'walk';
  const [title, note] = !p ? [t.goal!.name, way.rides ? (way.rides.length === 1 ? 'No change' : `${way.rides.length - 1} ${way.rides.length === 2 ? 'change' : 'changes'}`) : metres(way.metres)]
    : ride ? [`${ride.train?.name ?? upper(byBus(ride.no))} to ${ride.stops.at(-1)!.name}`, `${ride.stops.length - 1} ${ride.stops.length === 2 ? 'stop' : 'stops'}, ${minutes(ride.secs.at(-1)!)}`]
    : [`${by === 'drive' ? 'Drive' : 'Walk'} to ${next ? (next.train ? placeOf(next.stops[0]!.name, next.train.exits[0]) : next.stops[0]!.name) : t.goal!.name}`, `${metres(p.to - p.from)}, ${minutes(way.rides ? onFoot(way, p.leg).seconds : way.seconds)}`];
  const label = over ? 'Play again' : runs ? 'Pause' : 'Play';
  return (
    <Panel onClose={onClose}>
      <Head face={ride ? <View style={{ width: 54, alignItems: 'center' }}><Badge ride={ride} /></View> : <Dot name={p ? by : 'pin'} />} title={title} note={note} />
      <View style={{ flexDirection: 'row', gap: 4 }} accessible={false} importantForAccessibility="no-hide-descendants">
        {all.map((x, i) => (
          <View key={i} style={{ flexGrow: x.ms, flexBasis: 0, height: 6, borderRadius: 3, backgroundColor: c.line, overflow: 'hidden' }}>
            <Animated.View style={{ height: 6, borderRadius: 3, backgroundColor: (x.leg % 2 && way.rides![x.leg >> 1]!.train?.colour) || c.accent, width: bars[i]!.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => (over ? begin() : setRuns(!runs))}
          style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Ic path={over ? P.again : runs ? P.pause : P.play} color={c.ink} size={24} />
        </Pressable>
        <Button ghost grow={1} title="All ways" onPress={onClose} />
        <Button grow={1.3} title="Start" onPress={() => trip.start()} />
      </View>
    </Panel>
  );
}
