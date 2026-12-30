// The names beside the beacons: which there are and where. The 3D map draws them itself (cards.ts), so that they move with it. Only a
// name in letters that it does not have is the phone's own text over the picture.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import type { Card } from './cards';
import { inkOn, labels, TALL, type Box, type Label } from './labels';
import type { Placed } from './people';
import { labelAt } from './taps';

export type Moved = (placed: Placed[], across: Across, stations: Box[]) => Card[];
type Across = (w: { title: string; note: string }) => number | null;
export type Said = { title: string; note: string; codes?: [code: string, colour: string][]; first?: boolean }; // codes: of the lines at a station; first: gets its room before the others, and is always written

const drawnOf = (cards: Card[]) => cards.map((c) => [c.key, c.title, c.note, Math.round(c.dx), Math.round(c.dy)].join('|')).join('\n');

export function Names({ moved, under, naming, area, again }: { again: () => void; moved: RefObject<Moved | null>; under: RefObject<((x: number, y: number) => string | undefined) | null>; naming: (ids: string[]) => Said | null; area: () => { width: number; top: number; bottom: number; tools: number } }) {
  const { c, radius } = useTheme();
  const [shown, setShown] = useState<(Said & { key: string })[]>([]);
  const kept = useRef({ last: [] as Placed[], across: (() => null) as Across, stations: [] as Box[], drawn: '', now: [] as Label[], shows: '', at: new Map<string, Animated.ValueXY>(), side: new Map<string, Label['side']>(), wide: new Map<string, number>() }).current;

  function follow(placed: Placed[], across: Across, stations: Box[]): Card[] {
    kept.last = placed;
    Object.assign(kept, { across, stations });
    const said = new Map<string, Said & { x: number; y: number; drawn: boolean }>();
    const wants = placed.flatMap((g) => {
      const s = naming(g.ids);
      if (!s) return [];
      const key = g.ids.join();
      const drawn = s.codes?.length ? null : across(s);
      said.set(key, { ...s, x: g.x, y: g.y, drawn: drawn !== null });
      // as wide as it was drawn; a guess until then
      return [{ key, x: g.x, y: g.y, half: g.half, width: drawn ?? kept.wide.get(`${s.title}|${s.note}`) ?? guessed(s), must: s.first }];
    });
    const rank = (key: string) => (said.get(key)!.first ? 2 : 0) + (kept.side.has(key) ? 1 : 0); // those that are there keep their place
    wants.sort((a, b) => rank(b.key) - rank(a.key));
    const now = labels(wants, area(), placed.filter((g) => !said.has(g.ids.join())), kept.side, stations);
    kept.now = now;
    kept.side = new Map(now.map((l) => [l.key, l.side]));
    const own = now.filter((l) => !said.get(l.key)!.drawn);
    for (const l of own) {
      const at = kept.at.get(l.key);
      if (at) at.setValue({ x: l.left, y: l.top }); else kept.at.set(l.key, new Animated.ValueXY({ x: l.left, y: l.top }));
    }
    const next = own.map((l) => { const { title, note, codes } = said.get(l.key)!; return { key: l.key, title, note, codes }; });
    const shows = JSON.stringify(next);
    if (shows !== kept.shows) { kept.shows = shows; setShown(next); }
    const cards = now.flatMap((l) => { const s = said.get(l.key)!; return s.drawn ? [{ key: l.key, title: s.title, note: s.note, x: s.x, y: s.y, dx: l.left + l.width / 2 - s.x, dy: l.top + TALL / 2 - s.y }] : []; });
    kept.drawn = drawnOf(cards);
    return cards;
  }
  const latest = useRef(follow);
  latest.current = follow;
  useEffect(() => { moved.current = (...all) => latest.current(...all); under.current = (x, y) => labelAt(kept.now, x, y); return () => { moved.current = null; under.current = null; }; }, [moved, under]);
  // Someone picked, a new note, or a card that opened below: when the map's own screen is drawn again. Never after a name came or went
  // here, as one layout could then lead to another without an end, and that closes the app.
  useLayoutEffect(() => { const was = kept.drawn; if (kept.last.length && drawnOf(latest.current(kept.last, kept.across, kept.stations)) !== was) again(); }, [naming, area]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {shown.map((t) => (
        <Animated.View key={t.key} style={[s1.tag, { backgroundColor: c.card, borderColor: c.line, borderRadius: radius.md, transform: kept.at.get(t.key)!.getTranslateTransform() }]}
          onLayout={(e) => { const { width } = e.nativeEvent.layout; const k = `${t.title}|${t.note}`; if (kept.wide.get(k) !== width) { kept.wide.set(k, width); latest.current(kept.last, kept.across, kept.stations); } }}>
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
