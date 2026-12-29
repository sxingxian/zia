import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useNow } from '../../../src/family/store';
import { Place } from '../../../src/parts';
import { entry, rhythm, station, stopsOf, toOf } from '../../../src/rails/rails';
import { Badge, Badges, Planners } from '../../../src/rails/Station';
import { rails, useRails, useTimetable } from '../../../src/rails/store';
import { credits, nextAt, ofPlatform, say } from '../../../src/rails/times';
import { useTheme } from '../../../src/theme';
import { Body } from '../../../src/ui';

// One line: its stops, how long to each, and where to change
export default function OneLine() {
  const { c, fonts, radius } = useTheme();
  const { line, way, from } = useLocalSearchParams<{ line: string; way?: string; from?: string }>();
  const { rails: r, cc } = useRails();
  const [picked, setPicked] = useState(way), plan = useTimetable(), now = useNow(10_000);
  const e = r && entry(r, Number(line));
  if (!r || !e) return <Place title="Trains" back="/trains"><Body mute>This line isn’t here any more.</Body></Place>;
  const w = e.ways.find((x) => x.id === picked) ?? e.ways[0]!;
  const start = from !== undefined && w.stops.includes(Number(from)) ? Number(from) : null;
  const stops = stopsOf(r, w, start), trains = nextAt(r, plan, start ?? w.stops[0]!, now), next = ofPlatform(trains, { ways: [w.id] });
  const { first, then } = next ? say(next) : { first: '', then: '' }, said = !next ? rhythm(w) : `${start === null ? `From ${stops[0]!.name}` : 'Next'}: ${[first, then].filter(Boolean).join(', ')}`;
  return (
    <Place title={e.name} back="/trains">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Badge mark={e} />
        <Text style={{ flex: 1, color: c.mute, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 }}>{said || 'No times for this line yet'}</Text>
      </View>
      {e.ways.length > 1 && (
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {e.ways.map((x) => (
            <Pressable key={x.id} accessibilityRole="radio" accessibilityState={{ checked: x === w }} onPress={() => setPicked(x.id)}
              style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: x === w ? c.accent : c.line, backgroundColor: x === w ? c.accent : c.card, opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ color: x === w ? c.accentInk : c.ink, fontFamily: fonts.bold, fontSize: 14 }}>{toOf(r, x)}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 16, paddingVertical: 8 }}>
        {stops.map((s, n) => (
          <Pressable key={n} accessibilityRole="button" accessibilityLabel={[s.name, s.here ? 'you chose this stop' : s.minutes !== null && `${s.minutes} minutes`, s.others.length && `change to ${s.others.map((m) => m.no || m.name).join(', ')}`].filter(Boolean).join(', ')}
            onPress={() => { const { lon, lat, name } = station(r, s.i); rails.pick({ cc: cc!, name, lon, lat }); router.dismissTo('/map'); }}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 46, opacity: pressed ? 0.6 : s.before ? 0.5 : 1 })}>
            <View style={{ width: 16, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ position: 'absolute', width: 4, top: n ? 0 : '50%', bottom: n === stops.length - 1 ? '50%' : 0, backgroundColor: w.colour }} />
              <View style={{ width: s.here ? 16 : 12, height: s.here ? 16 : 12, borderRadius: 8, borderWidth: 3, borderColor: w.colour, backgroundColor: s.here ? c.glow : '#FFFFFF' }} />
            </View>
            <Text numberOfLines={2} style={{ flex: 1, color: c.ink, fontFamily: s.here ? fonts.bold : fonts.medium, fontSize: 15 }}>{s.name}</Text>
            <Badges marks={s.others} most={2} />
            {start !== null && <Text style={{ minWidth: 46, textAlign: 'right', color: c.mute, fontFamily: fonts.medium, fontSize: 13, fontVariant: ['tabular-nums'] }}>{s.minutes === null ? '' : `${s.minutes} min`}</Text>}
          </Pressable>
        ))}
      </View>
      <Planners all={next ? credits(plan, [next]) : []} />
    </Place>
  );
}
