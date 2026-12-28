import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dayAt, mayEdit, momentOf } from '@zia/shared';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { nameOf } from '../../../src/family/say';
import { pickSpace, useFamily, useNow } from '../../../src/family/store';
import { Above, Banner, Head, Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Over } from '../../../src/Over';
import { useOver } from '../../../src/events/store';
import { PlanIn } from '../../../src/plans/PlanIn';
import { mayChat } from '../../../src/things/chat';
import { lock } from '../../../src/things/lock';
import { chat, useChat } from '../../../src/things/store';
import { Which } from '../../../src/plans/Which';
import { partOf, whoSays } from '../../../src/plans/PlanRow';
import { after, changed, dayNow, dayOnly, everySays, inWords, remindSays, whenSays } from '../../../src/plans/plans';
import { change, here, newId, usePlans } from '../../../src/plans/store';
import { canRoute } from '../../../src/roads/store';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { Body, Button, Chevron, TextButton, Title } from '../../../src/ui';

export default function PlanPage() {
  const { c, fonts } = useTheme();
  const { id, space: of, day: asked } = useLocalSearchParams<{ id: string; space: string; day: string }>();
  const f = useFamily(), space = f.spaces.find((s) => s.id === of), plans = usePlans(of), now = useNow(), bottom = useSafeAreaInsets().bottom;
  const [asking, setAsking] = useState(false), [sending, setSending] = useState(false);
  const talk = useChat(of), over = useOver(space);
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/plans'));
  const x = plans.all.get(id), zone = here(), today = dayAt(now, zone);
  if (!space || !x) return (
    <View style={{ flex: 1, backgroundColor: c.bg }}><Head title="" onBack={back} />{(plans.ready || !space) && <View style={{ padding: 20 }}><Body mute>This plan is not there any more.</Body></View>}</View>
  );
  const { p } = x, day = dayNow(p, asked) ?? asked, people = f.people[of] ?? [], next = after(p, day), mine = !!f.me && mayEdit(p, x.by, f.me, space.role);
  const talks = !!lock && !over && mayChat(space.role, talk, f.me), can = people.filter((q) => mayEdit(p, x.by, q.id, q.role)).map((q) => q.id);
  // the plan's own clock, unless this phone stands under another one
  const away = p.from && p.zone !== zone && momentOf(day, p.from, p.zone) !== momentOf(day, p.from, zone);
  const by = people.find((q) => q.id === x.by);
  const remove = (only: boolean) => { change(of, changed(id, p, day, only, null, newId())); back(); };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title="" onBack={back} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={{ gap: 4 }}>
          <Title>{p.title}</Title>
          <Body mute>{whenSays(p, day, today)}</Body>
          {away && <Body mute>{`${new Date(momentOf(day, p.from!, p.zone)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} where you are`}</Body>}
        </View>
        {x.waiting && <Banner icon={P.clock}>Waiting for internet. It goes out by itself.</Banner>}
        {(p.every || p.place || p.remind !== null || p.note || talks || people.length > 1) && (
          <Lines>
            {talks && <Line icon={P.chat} title="Send to the chat" end={<Chevron />} onPress={() => setSending(true)} />}
            {p.every && <Line icon={P.again} title={everySays(p)} note={[next ? `Next: ${dayOnly(next, today)}` : 'This is the last one', next && p.until && `until ${dayOnly(p.until, today)}`].filter(Boolean).join(', ')} />}
            {!!p.place && <Line icon={P.pin} title={p.place} end={canRoute && <TextButton title="Find it" label={`Find ${p.place} on the map`} onPress={() => router.dismissTo(`/map?find=${encodeURIComponent(p.place!)}&n=${Date.now()}`)} />} />}
            {p.remind !== null && <Line icon={P.bell} title={`Reminds ${remindSays(p)[0]!.toLowerCase()}${remindSays(p).slice(1)}`} note={p.who.length ? whoSays(p.who, people, f.me) : 'Everyone'} />}
            {people.length > 1 && <Line icon={P.pen} title={can.length === people.length ? 'Everyone' : whoSays(can, people, f.me)} note="Can change it" />}
            {!!p.note && <View style={{ flexDirection: 'row', gap: 13, paddingVertical: 12, alignItems: 'center', minHeight: 60 }}><View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ic path={P.note} color={c.ink} size={20} /></View><Text selectable style={{ flex: 1, color: c.ink, fontFamily: fonts.medium, fontSize: 16, lineHeight: 23 }}>{p.note}</Text></View>}
          </Lines>
        )}
        <Above>Who</Above>
        {p.who.length ? <Lines>{partOf(p.who, people).map((q) => <Line key={q.id} face={<Face id={avatarOf(q)} size={40} />} title={q.id === f.me ? 'You' : nameOf(q)} />)}</Lines> : <Lines><Line icon={P.family} title="Everyone" /></Lines>}
        {by && <Body mute>{`Planned by ${by.id === f.me ? 'you' : nameOf(by)}`}</Body>}
      </ScrollView>
      {mine && (
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(bottom, 8) + 8, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          <Button ghost grow={1} title="Delete" onPress={() => setAsking(true)} />
          <Button grow={1.6} title="Change" onPress={() => router.push(`/plans/edit?space=${of}&id=${id}&day=${day}`)} />
        </View>
      )}
      {sending && (
        <Over onClose={() => setSending(false)}>
          <View style={{ gap: 4 }}><Title>Send to the chat?</Title><Body mute>{`Everyone in the chat of ${space.name} sees it, and later changes too.`}</Body></View>
          <View style={{ alignSelf: 'center', backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 }}><PlanIn space={of} plan={{ id, day }} text="" /></View>
          <Button title="Send" onPress={() => { setSending(false); chat.plan(of, inWords(p, day, today), { id, day }); pickSpace(of); router.dismissTo('/chat'); }} />
        </Over>
      )}
      {asking && <Which title={p.every ? 'Delete which?' : 'Delete this plan?'} day={p.every ? dayOnly(day, today) : null} yes="Delete" onPick={remove} onClose={() => setAsking(false)} />}
    </View>
  );
}
