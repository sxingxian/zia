// What a station says: its lines, where they go, and how sure the times are
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { LonLat } from '@zia/shared';
import { walk } from '../bus/say';
import { far } from '../family/say';
import { useNow } from '../family/store';
import { inkOn } from '../map/labels';
import { Panel } from '../map/FamilySheets';
import { km } from '../maps/pack';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { Button } from '../ui';
import { gap, going, often, station, type Mark } from './rails';
import { rails, useRails } from './store';

// A line by its number, in its own colour. A line without a number shows a train
export function Badge({ mark, small }: { mark: Mark; small?: boolean }) {
  const { fonts } = useTheme();
  const ink = inkOn(mark.colour);
  return (
    <View style={{ minWidth: small ? 34 : 48, minHeight: small ? 24 : 28, paddingHorizontal: small ? 6 : 8, borderRadius: small ? 8 : 9, alignItems: 'center', justifyContent: 'center', backgroundColor: mark.colour }}>
      {mark.no ? <Text numberOfLines={1} style={{ color: ink, fontFamily: fonts.heavy, fontSize: small ? 12 : 14 }}>{mark.no}</Text> : <Ic path={P.train} color={ink} size={small ? 15 : 18} />}
    </View>
  );
}
export function Badges({ marks, most = 3 }: { marks: Mark[]; most?: number }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {marks.slice(0, most).map((m) => <Badge key={m.line} mark={m} small />)}
      {marks.length > most && <Text style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 13 }}>+{marks.length - most}</Text>}
    </View>
  );
}

// `room`: how high the list may grow before it scrolls
export function StationSheet({ i, here, room, onWay, onClose }: { i: number; here: LonLat | null; room: number; onWay?: () => void; onClose: () => void }) {
  const { c, fonts } = useTheme();
  const { rails: r, cc } = useRails();
  const now = new Date(useNow(30_000));
  if (!r || !cc || !r.stations[i]) return null;
  const s = station(r, i), all = going(r, i), known = all.some((g) => g.way.every);
  const at = { cc, name: s.name, lon: s.lon, lat: s.lat }, saved = rails.isSaved(at);
  return (
    <Panel onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" numberOfLines={2} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>{s.name}</Text>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{here ? `${far(here, s)}, ${walk(km(here, s))}` : known ? 'How often trains usually come' : 'No times for this station yet'}</Text>
        </View>
        {known && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ic path={P.clock} color={c.mute} size={16} />
            <Text style={{ color: c.mute, fontFamily: fonts.bold, fontSize: 13 }}>Usual times</Text>
          </View>
        )}
      </View>
      <ScrollView style={{ maxHeight: room, flexGrow: 0 }}>
        {all.map((g, n) => {
          const how = often(gap(g.way, now));
          const to = g.loop ? `By ${g.next}` : `To ${g.to}`;
          const note = g.loop ? 'Goes in a circle' : g.next === g.to ? 'Last stop' : `Next stop ${g.next}`;
          return (
            <Pressable key={`${g.way.id} ${n}`} accessibilityRole="button" accessibilityLabel={[g.way.no || g.way.name, to, note, how].filter(Boolean).join(', ')} onPress={() => router.push(`/trains/${g.way.line}?way=${g.way.id}&from=${i}`)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 8, borderTopWidth: n ? 1 : 0, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
              <Badge mark={g.way} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{to}</Text>
                <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{note}</Text>
              </View>
              {how ? <Text style={{ color: how === 'Not now' ? c.mute : c.ink, fontFamily: fonts.bold, fontSize: 15, fontVariant: ['tabular-nums'] }}>{how}</Text> : <Ic path={P.next} color={c.mute} size={18} width={2.4} />}
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title={saved ? 'Saved' : 'Save'} onPress={() => rails.star(at)} />
        {onWay && <Button grow={1.4} title="Directions" onPress={onWay} />}
      </View>
    </Panel>
  );
}
