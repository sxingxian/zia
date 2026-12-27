import { useMemo, useState } from 'react';
import { FlatList, Image, Pressable, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { dayAt } from '@zia/shared';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { goneOn } from '../../../src/events/events';
import { useOver } from '../../../src/events/store';
import { NoLine } from '../../../src/family/NoLine';
import { nameOf } from '../../../src/family/say';
import { useFamily, useLate, useNow, useSpace } from '../../../src/family/store';
import { AddPhoto } from '../../../src/moments/AddPhoto';
import { byDay, type Shot } from '../../../src/moments/moments';
import { choose, useMoments, usePicture } from '../../../src/moments/store';
import { Above, Banner, Head, HEAD, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { dayNamed } from '../../../src/plans/plans';
import { here } from '../../../src/plans/store';
import { Ic } from '../../../src/sos/parts';
import { useBar } from '../../../src/TabBar';
import { useTheme } from '../../../src/theme';
import { mayChat } from '../../../src/things/chat';
import { SafeFirst, useSafe } from '../../../src/things/SafeFirst';
import { useChat } from '../../../src/things/store';
import { Body, Button, Title } from '../../../src/ui';
import { YearTile } from '../../../src/year/Tile';

const GAP = 6, SIDE = 16;
type Row = { day: string } | { shots: Shot[]; key: string };

export default function MomentsTab() {
  const { c } = useTheme(), bar = useBar();
  const f = useFamily(), space = useSpace(), all = useMoments(space?.id), chat = useChat(space?.id), safe = useSafe(f.me), late = useLate(space?.id), over = useOver(space), today = dayAt(useNow(), here());
  const { width } = useWindowDimensions();
  const [adding, setAdding] = useState(false);
  const inner = Math.min(width, 640) - 2 * SIDE, columns = inner > 460 ? 4 : 3, side = Math.floor((inner - GAP * (columns - 1)) / columns);
  const rows = useMemo(() => byDay(all.all).flatMap(({ day, shots }): Row[] => [{ day }, ...Array.from({ length: Math.ceil(shots.length / columns) }, (_, i) => { const some = shots.slice(i * columns, (i + 1) * columns); return { shots: some, key: some[0]!.id }; })]), [all, columns]);
  if (!space) return <View style={{ flex: 1, backgroundColor: c.bg }}><Head title="Moments" /><View style={{ padding: 20, gap: 14 }}><NoLine /></View></View>;
  const people = f.people[space.id] ?? [], who = (id: string) => people.find((p) => p.id === id);
  if (!mayChat(space.role, chat, f.me)) return (
    <View style={{ flex: 1, backgroundColor: c.bg }}><Head title="Moments" note={space.name} /><View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 }}><Title>{chat.ready ? 'Moments are off for you' : 'One moment'}</Title>{chat.ready && <Body mute>{space.ends ? 'At an event, children only see the map.' : 'A guardian can turn them on.'}</Body>}</View></View>
  );
  if (space.role === 'child' && safe.read === false) return <SafeFirst me={who(f.me ?? '')} onDone={safe.done} />;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title="Moments" note={over ? `Until ${goneOn(space)}, then deleted` : space.name} end={!over && <Round main size={HEAD} path={P.plus} label="Add a moment" onPress={() => setAdding(true)} />} />
      <FlatList data={rows} keyExtractor={(r) => ('day' in r ? r.day : r.key)} contentContainerStyle={{ paddingHorizontal: SIDE, paddingBottom: bar + 10, width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1 }}
        ListHeaderComponent={late ? <View style={{ paddingTop: 4 }}><Banner icon={P.off}>No internet. New moments go out by themselves when it is back.</Banner></View> : <YearTile space={space} all={all.all} />}
        ListEmptyComponent={all.ready ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 }}><Body mute mid>{over ? 'No photos' : space.ends ? 'Photos of the day, where they happened' : 'Photos of your family, where they happened'}</Body>{!over && <Button small title="  Add the first  " onPress={() => setAdding(true)} />}</View> : <></>}
        renderItem={({ item }) => ('day' in item ? <View style={{ paddingTop: 16, paddingBottom: 12 }}><Above>{dayNamed(item.day, today)}</Above></View>
          : <View style={{ flexDirection: 'row', gap: GAP, marginBottom: GAP }}>{item.shots.map((s) => <Tile key={s.id} space={space.id} s={s} side={side} avatar={avatarOf(who(s.by) ?? { id: s.by, avatar: null })} name={s.by === f.me ? 'You' : who(s.by) ? nameOf(who(s.by)!) : 'Someone'} />)}</View>)} />
      {adding && <AddPhoto title="Add a moment" choose={(from) => choose(space.id, from === 'camera' ? from : 'photos', f.here ?? who(f.me ?? '')?.place ?? null)} onDone={() => router.push('/moments/new')} onClose={() => setAdding(false)} />}
    </View>
  );
}

function Tile({ space, s, side, avatar, name }: { space: string; s: Shot; side: number; avatar: string; name: string }) {
  const { c } = useTheme();
  const uri = usePicture(space, s.id, 'small');
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={[`Photo from ${name}`, s.text, s.state === 'waiting' ? 'Waiting for internet' : s.state !== 'sent' && 'Not sent'].filter(Boolean).join(', ')} onPress={() => router.push(`/moments/${s.id}?space=${space}`)}
      style={({ pressed }) => ({ width: side, height: side, borderRadius: 16, overflow: 'hidden', backgroundColor: c.line, opacity: pressed ? 0.7 : 1 })}>
      {uri && <Image source={{ uri }} style={{ width: side, height: side }} fadeDuration={150} />}
      <View style={{ position: 'absolute', left: 6, bottom: 6, borderRadius: 16, borderWidth: 2, borderColor: '#FFFFFF' }}><Face id={avatar} size={24} /></View>
      {s.state !== 'sent' && <View style={{ position: 'absolute', right: 6, top: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(10,11,18,0.72)', alignItems: 'center', justifyContent: 'center' }}><Ic path={s.state === 'waiting' ? P.clock : P.close} color="#FFB86B" size={16} /></View>}
    </Pressable>
  );
}
