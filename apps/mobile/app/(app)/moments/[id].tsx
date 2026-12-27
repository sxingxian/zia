import { useEffect, useRef, useState } from 'react';
import { FlatList, Image, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import { dayAt } from '@zia/shared';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { clock, nameOf } from '../../../src/family/say';
import { guards, useFamily, useNow } from '../../../src/family/store';
import type { Shot } from '../../../src/moments/moments';
import { again, picture, remove, useMoments, usePicture } from '../../../src/moments/store';
import { Over } from '../../../src/Over';
import { Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { dayNamed } from '../../../src/plans/plans';
import { here } from '../../../src/plans/store';
import { Ic } from '../../../src/sos/parts';
import { SosButton } from '../../../src/sos/SosButton';
import { Report } from '../../../src/things/MessageMenu';
import { chat } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';
import { Body, Button, Title } from '../../../src/ui';

const GLASS = 'rgba(255,255,255,0.14)', HEART = '❤️';

// One photo on the whole screen; a swipe goes on to the next
export default function MomentPage() {
  const { fonts } = useTheme();
  const { id, space, of } = useLocalSearchParams<{ id: string; space: string; of?: string }>();
  const f = useFamily(), moments = useMoments(space), now = useNow(), inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const some = of?.split(','), all = some ? moments.all.filter((s) => some.includes(s.id)) : moments.all;
  const [on, setOn] = useState(id), [sheet, setSheet] = useState<'more' | 'delete' | 'report' | null>(null);
  const list = useRef<FlatList>(null), last = useRef(0);
  const at = Math.max(0, all.findIndex((s) => s.id === on)), s = all.find((x) => x.id === on) ?? all[Math.min(last.current, all.length - 1)];
  useEffect(() => { last.current = at; }, [at]);
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/moments'));
  useEffect(() => { if (moments.ready && !s) back(); }, [moments.ready, !s]);
  if (!s) return <View style={{ flex: 1, backgroundColor: '#0B0C12' }} />;
  const people = f.people[space] ?? [], by = people.find((p) => p.id === s.by), mine = s.by === f.me, role = f.spaces.find((x) => x.id === space)?.role;
  const zone = here(), when = `${dayNamed(dayAt(s.taken, zone), dayAt(now, zone)).replace(/^(Today|Yesterday),.*/, '$1')}, ${clock(s.taken)}`;
  const loved = !!f.me && s.hearts.includes(f.me);
  const round = (path: string, label: string, press: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={press} hitSlop={4} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, backgroundColor: GLASS, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}><Ic path={path} color="#FFFFFF" size={22} width={path === P.more ? 3.5 : 2} /></Pressable>
  );
  const pass = async () => { setSheet(null); const uri = await picture(space, s.id, 'big'); if (uri) await Sharing.shareAsync(uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg' }).catch(() => undefined); };
  return (
    <View style={{ flex: 1, backgroundColor: '#0B0C12' }}>
      <StatusBar style="light" />
      <FlatList ref={list} key={width} horizontal pagingEnabled data={all} keyExtractor={(x) => x.id} showsHorizontalScrollIndicator={false} initialScrollIndex={at} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} windowSize={3} initialNumToRender={1}
        onMomentumScrollEnd={(e) => { const n = all[Math.round(e.nativeEvent.contentOffset.x / width)]; if (n) setOn(n.id); }}
        {...(Platform.OS === 'web' && { scrollEventThrottle: 60, onScroll: (e: { nativeEvent: { contentOffset: { x: number } } }) => { const i = e.nativeEvent.contentOffset.x / width, n = all[Math.round(i)]; if (n && Math.abs(i - Math.round(i)) < 0.05 && n.id !== on) setOn(n.id); } })}
        renderItem={({ item }) => <Big space={space} s={item} width={width} height={height} />} />
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: inset.top + 12, paddingHorizontal: 20, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        {round(P.back, 'Back', back)}
        <View style={{ flex: 1 }} />
        {round(P.more, 'More', () => setSheet('more'))}
        <SosButton size={48} />
      </View>
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingBottom: Math.max(inset.bottom, 12) + 12, paddingTop: 20, gap: 14, backgroundColor: 'rgba(11,12,18,0.6)' }}>
        {!!s.text && <Text style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 18, lineHeight: 25 }}>{s.text}</Text>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Face id={avatarOf(by ?? { id: s.by, avatar: null })} size={44} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 16, lineHeight: 21 }}>{mine ? 'You' : by ? nameOf(by) : 'Someone'}</Text>
            <Text numberOfLines={1} style={{ color: s.state === 'sent' ? '#C9CBD6' : '#FFB86B', fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{s.state === 'waiting' ? 'Waiting for internet' : s.state === 'failed' ? 'Not sent' : when}</Text>
          </View>
          {s.state === 'failed' ? <Button small title="Try again" onPress={() => again(space, s.id)} /> : s.state === 'sent' && (
            <Pressable accessibilityRole="button" accessibilityState={{ selected: loved }} accessibilityLabel={`${loved ? 'Take back your heart' : 'Send a heart'}${s.hearts.length ? `, ${s.hearts.length} so far` : ''}`} onPress={() => chat.react(space, s.id, loved ? null : HEART)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 7, height: 48, minWidth: 48, paddingHorizontal: 13, borderRadius: 24, backgroundColor: GLASS, justifyContent: 'center', transform: [{ scale: pressed ? 1.08 : 1 }] })}>
              <Ic path={P.heart} color={loved ? '#FF6B7A' : '#FFFFFF'} size={22} width={loved ? 3 : 2} />
              {s.hearts.length > 0 && <Text style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 16 }}>{s.hearts.length}</Text>}
            </Pressable>
          )}
          {s.at && round(P.map, 'See it on the map', () => router.dismissTo(`/map?at=${s.at!.lon},${s.at!.lat}&n=${Date.now()}`))}
        </View>
      </View>
      {sheet === 'more' && (
        <Over onClose={() => setSheet(null)}>
          <Lines>
            {Platform.OS !== 'web' && <Line icon={P.share} title="Save or send" onPress={() => void pass()} />}
            {!mine && s.state === 'sent' && <Line icon={P.flag} title="Report" onPress={() => setSheet('report')} />}
            {(mine || guards(role)) && <Line danger icon={P.bin} title="Delete" onPress={() => setSheet('delete')} />}
          </Lines>
        </Over>
      )}
      {sheet === 'delete' && (
        <Over onClose={() => setSheet(null)}>
          <View style={{ gap: 4 }}><Title>Delete this photo?</Title><Body mute>It goes away for everyone.</Body></View>
          <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Keep it" onPress={() => setSheet(null)} /><Button danger grow={1.4} title="Delete" onPress={() => { setSheet(null); remove(space, s.id); if (all.length < 2) back(); }} /></View>
        </Over>
      )}
      {sheet === 'report' && <Report what="photo" space={space} m={s} name={by ? nameOf(by) : 'This person'} onClose={() => setSheet(null)} />}
    </View>
  );
}

function Big({ space, s, width, height }: { space: string; s: Shot; width: number; height: number }) {
  const small = usePicture(space, s.id, 'small'), big = usePicture(space, s.id, 'big');
  const uri = big ?? small; // the small one until the other is here
  return <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>{uri && <Image source={{ uri }} accessibilityLabel={s.text || 'Photo'} resizeMode="contain" style={{ width, height: Math.min(height, (width * s.h) / s.w) }} />}</View>;
}
