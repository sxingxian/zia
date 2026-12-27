import { ScrollView, Pressable, useWindowDimensions, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { nameOf } from '../../../src/family/say';
import { useOver } from '../../../src/events/store';
import { useFamily, useLate, useSpace } from '../../../src/family/store';
import { columns, inWords, tilt, type Put1 } from '../../../src/notes/notes';
import { Drawing, Paper, Written } from '../../../src/notes/Paper';
import { useNotes } from '../../../src/notes/store';
import { Banner, Head, HEAD, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { mayChat } from '../../../src/things/chat';
import { useSafe } from '../../../src/things/SafeFirst';
import { useChat } from '../../../src/things/store';
import { Body, Button } from '../../../src/ui';

const GAP = 14, LINES = 6;

export default function FridgeDoor() {
  const { c } = useTheme();
  const f = useFamily(), space = useSpace(), all = useNotes(space?.id), chat = useChat(space?.id), safe = useSafe(f.me), late = useLate(space?.id), over = useOver(space), bottom = useSafeAreaInsets().bottom;
  const inner = Math.min(useWindowDimensions().width, 760) - 40, n = inner > 560 ? 3 : 2, side = Math.floor((inner - GAP * (n - 1)) / n);
  if (!f.ready) return null;
  if (!space || !mayChat(space.role, chat, f.me) || (space.role === 'child' && safe.read === false)) return <Redirect href="/chat" />; // it says why
  const people = f.people[space.id] ?? [], add = () => router.push('/notes/edit');
  const tile = (x: Put1) => {
    const by = people.find((p) => p.id === x.by), name = x.by === f.me ? 'You' : by ? nameOf(by) : 'Someone';
    return (
      <Pressable key={x.id} accessibilityRole="button" accessibilityLabel={[`${name}: ${inWords(x.note)}`, x.state === 'waiting' ? 'Waiting for internet' : x.state === 'failed' && 'Not sent'].filter(Boolean).join(', ')} onPress={() => router.push(`/notes/${x.id}?space=${space.id}`)} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }] })}>
        <Paper paper={x.note.paper} width={side} turn={tilt(x.id)}>
          {x.note.ink ? <Drawing ink={x.note.ink} size={side} /> : <View style={{ flex: 1, padding: 14, paddingBottom: 46 }}><Written note={x.note} done={x.done} size={22} most={LINES} /></View>}
          <View style={{ position: 'absolute', left: 10, bottom: 10 }}><Face id={avatarOf(by ?? { id: x.by, avatar: null })} size={28} /></View>
          {x.state !== 'sent' && <View style={{ position: 'absolute', right: 12, bottom: 12, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(10,11,18,0.72)', alignItems: 'center', justifyContent: 'center' }}><Ic path={x.state === 'failed' ? P.close : P.clock} color="#FFB86B" size={16} /></View>}
        </Paper>
      </Pressable>
    );
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title="Fridge door" note={space.name} onBack={() => (router.canGoBack() ? router.back() : router.dismissTo('/family'))} end={!over && <Round main size={HEAD} path={P.plus} label="New note" onPress={add} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: bottom + 24, gap: 18, width: '100%', maxWidth: 760, alignSelf: 'center', flexGrow: 1 }}>
        {late && <Banner icon={P.off}>No internet. New notes go out by themselves when it is back.</Banner>}
        {all.ready && !all.all.length ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 }}><Body mute>{over ? 'No notes' : space.ends ? 'Leave something for everyone here' : 'Leave something for your family'}</Body>{!over && <Button small title="  Write the first note  " onPress={add} />}</View>
          : <View style={{ flexDirection: 'row', gap: GAP }}>{columns(all.all, (x) => Math.max(side, 60 + 27 * ((x.note.text ? 1 : 0) + Math.min(LINES, x.note.list?.length ?? 0))), n).map((some, i) => <View key={i} style={{ width: side, gap: GAP + 4 }}>{some.map(tile)}</View>)}</View>}
      </ScrollView>
    </View>
  );
}
