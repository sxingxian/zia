// Someone else's SOS: the red card at the top of the map, what can be done about it at the bottom, and a strip over every
// other screen. Without a map on this phone the same two cards stand on a page of their own.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, Vibration, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LonLat } from '@zia/shared';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { clock, far, list, nameOf } from '../family/say';
import { useFamily, useNow } from '../family/store';
import { otherApp, Panel } from '../map/FamilySheets';
import { useTheme } from '../theme';
import { ErrorText, TextButton } from '../ui';
import { Big, dial, Ic, PATHS, PersonLine, st } from './parts';
import { quiet, type Alarm } from './sos';
import { own, putAway, reply, useAlarms, useOwn, usePractices } from './store';

const since = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 5 ? 'just now' : s < 60 ? `${s} seconds ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`; };

export function SosTop({ alarm }: { alarm: Alarm<Person> }) {
  const { c, fonts } = useTheme();
  const { person: p, sos } = alarm;
  const now = useNow(5_000);
  return (
    <View accessible accessibilityRole="alert" accessibilityLiveRegion="assertive"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.danger, borderRadius: 24, paddingVertical: 14, paddingHorizontal: 18, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      <Face id={avatarOf(p)} size={50} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 21 }}>{nameOf(p)} needs help</Text>
        <Text style={{ color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>Sent {clock(sos.at)}. {p.place ? `Place from ${since(now - p.place.at)}.` : 'No place yet.'}</Text>
      </View>
    </View>
  );
}

// onWay: the way there on this map; without it, or where the phone has no roads, in the phone's own map app
export function SosSheet({ alarm, people, me, from, guardian, near, onWay, onClose }: { alarm: Alarm<Person>; people: Person[]; me: string | null; from: LonLat | null; guardian: boolean; near?: string; onWay?: (() => void) | null; onClose?: () => void }) {
  const { c, fonts } = useTheme();
  const { person: p, sos } = alarm;
  const name = nameOf(p);
  const [busy, setBusy] = useState<'coming' | 'end' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const mine = me ? sos.answers[me]?.state : undefined;
  const over = sos.ended !== null;
  useEffect(() => {
    if (over || mine === 'seen' || mine === 'coming') return;
    void reply(sos.id, 'seen').catch(() => undefined); // said again whenever this opens
  }, [sos.id, over]);

  async function say(what: 'coming' | 'end') {
    setBusy(what); setError(null);
    try { await reply(sos.id, what); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(null); setAsking(false); }
  }
  const way = () => { if (onWay) onWay(); else if (p.place) otherApp(p.place); };

  const call = p.number && <Big look="ghost" icon={PATHS.call} title={`Call ${name}`} onPress={() => dial(p.number!)} />;

  if (over) {
    const by = people.find((x) => x.id === sos.by);
    const safe = sos.by === p.id;
    return (
      <Panel>
        <View style={{ paddingTop: 8 }}>
          <PersonLine first face={<Face id={avatarOf(p)} size={54} />} title={safe ? `${name} is safe` : sos.by ? `The SOS from ${name} is over` : `The SOS from ${name} ran out`}
            note={sos.by ? `${safe ? name : by?.id === me ? 'You' : by ? nameOf(by) : 'Someone'} ended the SOS at ${clock(sos.ended!)}. Sharing is back to how it was before.` : `Nobody said that ${name} is safe. Please check.`} />
        </View>
        <View style={st.two}>{call}<Big title="Done" onPress={() => { putAway(sos.id); onClose?.(); }} /></View>
      </Panel>
    );
  }
  const others = people.filter((x) => x.id !== p.id && x.id !== me);
  const [on, seen] = (['coming', 'seen'] as const).map((s) => others.filter((x) => sos.answers[x.id]?.state === s));
  return (
    <Panel>
      <View style={{ paddingTop: 4 }}>
        <PersonLine first face={<Ic path={PATHS.way} color={c.accentText} />} title={near ?? (p.place && from ? `${far(from, p.place)} from you` : p.place ? 'On the map' : 'No place yet')}
          note={p.place ? [near && from && `${far(from, p.place)} from you.`, p.place.battery !== null && `Battery ${p.place.battery}%.`].filter(Boolean).join(' ') : `${name}’s phone has not said where it is.`} />
        {others.length > 0 && <PersonLine face={<Face id={avatarOf((on![0] ?? seen![0] ?? others[0])!)} size={34} />}
          title={on!.length ? `${list(on!.map(nameOf))} ${on!.length > 1 ? 'are' : 'is'} on the way` : seen!.length ? `${list(seen!.map(nameOf))} ${seen!.length > 1 ? 'have' : 'has'} seen it` : 'Nobody else has seen it yet'}
          note={mine === 'coming' ? 'You are on the way' : on!.length ? (on!.length && seen!.length ? `${list(seen!.map(nameOf))} ${seen!.length > 1 ? 'have' : 'has'} seen it` : '') : 'Nobody is on the way yet'} />}
      </View>
      <ErrorText>{error}</ErrorText>
      {asking ? (
        <View style={st.two}>
          <Big look="ghost" title="Not yet" onPress={() => setAsking(false)} />
          <Big grow={1.4} disabled={!!busy} title={`Yes, ${name} is safe`} onPress={() => void say('end')} />
        </View>
      ) : (
        <View style={st.two}>
          {call}
          {mine === 'coming' ? <Big look="ghost" icon={PATHS.way} title={p.place ? 'Show me the way' : 'You said you are coming'} disabled={!p.place} onPress={way} />
            : <Big icon={PATHS.way} title="I’m coming" disabled={!!busy} onPress={() => void say('coming').then((ok) => { if (ok && p.place) way(); })} />}
        </View>
      )}
      {mine !== 'coming' && !asking && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>“I’m coming” tells everyone, then shows you the way.</Text>}
      {guardian && p.role === 'child' && !asking && <View style={{ alignItems: 'center' }}><TextButton plain title={`${name} is safe, end the SOS`} onPress={() => setAsking(true)} /></View>}
    </Panel>
  );
}

// No map of any country on this phone
export function AlarmPage({ alarm }: { alarm: Alarm<Person> }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const f = useFamily();
  const role = f.spaces.find((s) => s.id === alarm.space)?.role;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: inset.top + 12, paddingBottom: inset.bottom + 12 }}>
      <SosTop alarm={alarm} />
      <View style={{ gap: 12 }}>
        <SosSheet alarm={alarm} people={f.people[alarm.space] ?? []} me={f.me} from={f.here} guardian={role === 'owner' || role === 'guardian'} />
        <View style={{ alignItems: 'center' }}><TextButton plain title="Back" onPress={() => router.replace('/home')} /></View>
      </View>
    </View>
  );
}

// Over every screen but the ones that show it already
export function SosBar() {
  const { c, fonts } = useTheme();
  const top = useSafeAreaInsets().top + 8;
  const path = usePathname();
  const f = useFamily();
  const all = useAlarms().filter((a) => !quiet(f.people[a.space], f.me));
  const [practice] = usePractices();
  const { mine, trouble } = useOwn();
  const alarm = all.find((a) => a.sos.ended === null);
  const rung = useRef(new Set<string>());
  useEffect(() => { // also felt where no alarm can ring
    if (!alarm || rung.current.has(alarm.sos.id)) return;
    rung.current.add(alarm.sos.id);
    Vibration.vibrate([0, 600, 250, 600, 250, 600]);
  }, [alarm?.sos.id]);
  const [thanks, setThanks] = useState<string | null>(null); // answered here, before the room has said so
  const slow = !!mine?.ending && !!trouble;
  const [title, note, go] = slow ? ['Your family has not heard yet', 'Zia keeps trying to tell them that you are safe.', () => void own.go()]
    : alarm && path !== '/map' && path !== '/sos' ? [`${nameOf(alarm.person)} needs help`, 'Tap to see where', () => router.navigate(`/map?space=${alarm.space}&sos=${alarm.person.id}`)]
    : mine && !mine.ending && !['/sos', '/map', '/home'].includes(path) ? ['Your SOS is on', 'Tap to see who is coming', () => router.navigate('/sos')]
    : practice && practice.sos.id !== thanks ? [`Practice SOS from ${nameOf(practice.person)}`, 'Nobody needs help. Tap if it rang.', () => { setThanks(practice.sos.id); void reply(practice.sos.id, 'seen').catch(() => setThanks(null)); }] : [];
  const calm = title?.startsWith('Practice');
  if (!title) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${note}`} accessibilityLiveRegion="assertive" onPress={go}
      style={{ position: 'absolute', top, left: 16, right: 16, maxWidth: 480, alignSelf: 'center', backgroundColor: calm ? c.accent : c.danger, borderRadius: 20, paddingVertical: 12, paddingHorizontal: 18 }}>
      <Text style={{ color: calm ? c.accentInk : '#FFFFFF', fontFamily: fonts.bold, fontSize: 17 }}>{title}</Text>
      <Text style={{ color: calm ? c.accentInk : '#FFFFFF', fontFamily: fonts.medium, fontSize: 14 }}>{note}</Text>
    </Pressable>
  );
}
