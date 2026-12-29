// The names beside the beacons. They are the phone's own text over the 3D picture, so every picture drawn moves them too,
// without drawing the whole screen again: only a name that comes or goes does that.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { inkOn, labels, type Label } from './labels';
import type { Placed } from './people';
import { labelAt } from './taps';

export type Moved = (placed: Placed[]) => void;
export type Said = { title: string; note: string; codes?: [code: string, colour: string][]; first?: boolean; loose?: boolean }; // codes: of the lines at a station; loose: a station; first: gets its room before the others, and is always written

export function Names({ moved, under, naming, area }: { moved: RefObject<Moved | null>; under: RefObject<((x: number, y: number) => string | undefined) | null>; naming: (ids: string[]) => Said | null; area: () => { width: number; top: number; bottom: number; tools: number } }) {
  const { c, radius } = useTheme();
  const [shown, setShown] = useState<(Said & { key: string })[]>([]);
  const kept = useRef({ last: [] as Placed[], now: [] as Label[], shows: '', at: new Map<string, Animated.ValueXY>(), side: new Map<string, Label['side']>(), wide: new Map<string, number>() }).current;

  function follow(placed: Placed[]) {
    kept.last = placed;
    const said = new Map<string, Said>();
    const wants = placed.flatMap((g) => {
      const s = naming(g.ids);
      if (!s) return [];
      const key = g.ids.join();
      said.set(key, s);
      // as wide as it was drawn; a guess until then
      return [{ key, x: g.x, y: g.y, half: g.half, width: kept.wide.get(`${s.title}|${s.note}`) ?? guessed(s), must: s.first, loose: s.loose }];
    });
    const turn = (w: { key: string; must?: boolean; loose?: boolean }) => (w.must ? 0 : !w.loose ? 1 : kept.side.has(w.key) ? 2 : 3); // the family before the stations, and names that are there before new ones
    wants.sort((a, b) => turn(a) - turn(b));
    const now = labels(wants, area(), placed.filter((g) => !said.has(g.ids.join())), kept.side);
    kept.now = now;
    kept.side = new Map(now.map((l) => [l.key, l.side]));
    for (const l of now) {
      const at = kept.at.get(l.key);
      if (at) at.setValue({ x: l.left, y: l.top }); else kept.at.set(l.key, new Animated.ValueXY({ x: l.left, y: l.top }));
    }
    const next = now.map((l) => ({ key: l.key, ...said.get(l.key)! }));
    const shows = JSON.stringify(next);
    if (shows !== kept.shows) { kept.shows = shows; setShown(next); }
  }
  const latest = useRef(follow);
  latest.current = follow;
  useEffect(() => { moved.current = (p) => latest.current(p); under.current = (x, y) => labelAt(kept.now, x, y); return () => { moved.current = null; under.current = null; }; }, [moved, under]);
  useLayoutEffect(() => latest.current(kept.last)); // someone picked, a new note, or a card that opened below

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {shown.map((t) => (
        <Animated.View key={t.key} style={[s1.tag, { backgroundColor: c.card, borderColor: c.line, borderRadius: radius.md, transform: kept.at.get(t.key)!.getTranslateTransform() }]}
          onLayout={(e) => { const { width } = e.nativeEvent.layout; const k = `${t.title}|${t.note}`; if (kept.wide.get(k) !== width) { kept.wide.set(k, width); latest.current(kept.last); } }}>
          <Words {...t} />
        </Animated.View>
      ))}
    </View>
  );
}

function Words({ title, note, codes }: Said) {
  const { c, fonts } = useTheme();
  return (
    <>
      <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 13 }}>{title}</Text>
      {!!codes?.length && (
        <View style={{ flexDirection: 'row', gap: 4, marginTop: 1 }}>
          {codes.map(([code, colour]) => <Text key={code} style={{ color: inkOn(colour), backgroundColor: colour, borderRadius: 4, overflow: 'hidden', paddingHorizontal: 5, fontFamily: fonts.bold, fontSize: 11 }}>{code}</Text>)}
        </View>
      )}
      {!!note && <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 12 }}>{note}</Text>}
    </>
  );
}

// The same name where the map itself moves it along: beside a person on the 2D map
export function Tag({ said, onWide }: { said: Said; onWide: (width: number) => void }) {
  const { c, radius } = useTheme();
  return <View style={[s1.tag, { position: 'relative', backgroundColor: c.card, borderColor: c.line, borderRadius: radius.md }]} onLayout={(e) => onWide(e.nativeEvent.layout.width)}><Words {...said} /></View>;
}
export const guessed = (s: Said) => Math.min(190, 26 + 8 * Math.max(s.title.length, s.note.length, 5 * (s.codes?.length ?? 0))); // how wide, until it was drawn

const s1 = StyleSheet.create({ tag: { position: 'absolute', left: 0, top: 0, maxWidth: 190, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4 } });
