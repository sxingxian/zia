import { useEffect, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { Redirect, router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dayAt } from '@zia/shared';
import { useOver } from '../../../src/events/store';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { clock, nameOf } from '../../../src/family/say';
import { guards, useFamily, useNow } from '../../../src/family/store';
import { Drawing, Paper, Written } from '../../../src/notes/Paper';
import { notes, useNotes } from '../../../src/notes/store';
import { Over } from '../../../src/Over';
import { Head, HEAD, Line, Lines, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { dayNamed } from '../../../src/plans/plans';
import { here } from '../../../src/plans/store';
import { mayChat } from '../../../src/things/chat';
import { Report } from '../../../src/things/MessageMenu';
import { useChat } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';
import { Body, Button, Title } from '../../../src/ui';

export default function NotePage() {
  const { c, fonts } = useTheme();
  const { id, space } = useLocalSearchParams<{ id: string; space: string }>();
  const f = useFamily(), all = useNotes(space), chat = useChat(space), now = useNow(), bottom = useSafeAreaInsets().bottom, side = Math.min(useWindowDimensions().width - 40, 480);
  const [sheet, setSheet] = useState<'more' | 'delete' | 'report' | null>(null);
  const x = all.all.find((n) => n.id === id), role = f.spaces.find((s) => s.id === space)?.role;
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/notes'));
  const front = useIsFocused(), over = useOver(f.spaces.find((s) => s.id === space));
  useEffect(() => { if (front && all.ready && !x) back(); }, [front, all.ready, !x]); // not while it is being changed: that screen lies on top
  if (f.ready && !mayChat(role, chat, f.me)) return <Redirect href="/chat" />;
  if (!x) return <View style={{ flex: 1, backgroundColor: c.bg }}><Head title="" onBack={back} /></View>;
  const by = (f.people[space] ?? []).find((p) => p.id === x.by), mine = x.by === f.me, last = (f.people[space] ?? []).find((p) => p.id === x.last), other = last ? nameOf(last) : 'Someone', zone = here();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title="" onBack={back} end={(x.last !== f.me || mine || guards(role)) && <Round size={HEAD} path={P.more} label="More" onPress={() => setSheet('more')} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: bottom + 24, gap: 22, alignItems: 'center' }}>
        <Paper paper={x.note.paper} width={side}>
          {x.note.ink ? <Drawing ink={x.note.ink} size={side} /> : <View style={{ padding: 24, minHeight: side }}><Written note={x.note} done={x.done} size={34} onTick={(line, on) => notes.tick(space, x.id, line, on)} /></View>}
        </Paper>
        <View style={{ width: side, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Face id={avatarOf(by ?? { id: x.by, avatar: null })} size={44} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 21 }}>{mine ? 'You' : by ? nameOf(by) : 'Someone'}</Text>
            <Text style={{ color: x.state === 'failed' ? c.dangerText : c.mute, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{x.state === 'waiting' ? 'Waiting for internet' : x.state === 'failed' ? 'Not sent. The door may be full.' : `${dayNamed(dayAt(x.at, zone), dayAt(now, zone))}, ${clock(x.at)}${x.last === x.by ? '' : `. Changed by ${x.last === f.me ? 'you' : other}`}`}</Text>
          </View>
          {x.state === 'failed' && <Button small title="Try again" onPress={() => notes.again(space, x.id)} />}
        </View>
      </ScrollView>
      {!over && <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: Math.max(bottom, 8) + 8, width: '100%', maxWidth: 520, alignSelf: 'center' }}><Button title="Change" onPress={() => router.push(`/notes/edit?id=${x.id}`)} /></View>}
      {sheet === 'more' && (
        <Over onClose={() => setSheet(null)}>
          <Lines>
            {x.last !== f.me && <Line icon={P.flag} title="Report" onPress={() => setSheet('report')} />}
            {(mine || guards(role)) && <Line danger icon={P.bin} title="Delete" onPress={() => setSheet('delete')} />}
          </Lines>
        </Over>
      )}
      {sheet === 'delete' && (
        <Over onClose={() => setSheet(null)}>
          <View style={{ gap: 4 }}><Title>Take this note down?</Title><Body mute>It goes away for everyone.</Body></View>
          <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Keep it" onPress={() => setSheet(null)} /><Button danger grow={1.4} title="Delete" onPress={() => { setSheet(null); notes.remove(space, x.id); }} /></View>
        </Over>
      )}
      {sheet === 'report' && <Report what="note" space={space} m={{ id: x.id, by: x.last }} name={last ? other : 'This person'} onClose={() => setSheet(null)} />}
    </View>
  );
}
