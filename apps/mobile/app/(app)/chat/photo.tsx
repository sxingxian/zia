import { useEffect, useState } from 'react';
import { Platform, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { clock, nameOf } from '../../../src/family/say';
import { useFamily } from '../../../src/family/store';
import { Glass, NIGHT, pass } from '../../../src/moments/Glass';
import { best, useChatPicture } from '../../../src/moments/store';
import { Zoom } from '../../../src/moments/Zoom';
import { P } from '../../../src/paths';
import { SosButton } from '../../../src/sos/SosButton';
import { dayName, type Message } from '../../../src/things/chat';
import { papers } from '../../../src/papers/disk';
import { share } from '../../../src/papers/store';
import { Player } from '../../../src/videos/Player';
import { useChat } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';

const OVER = 'rgba(11,12,18,0.6)'; // names stay readable over a bright photo

// A photo from the chat on the whole screen
export default function ChatPhoto() {
  const { id, space } = useLocalSearchParams<{ id: string; space: string }>();
  const f = useFamily(), all = useChat(space), m = all.messages.find((x) => x.id === id);
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/chat'));
  useEffect(() => { if (all.ready && !m) back(); }, [all.ready, !m]); // it was deleted
  return m?.pic ? <Photo key={id} space={space} m={m} f={f} back={back} /> : <View style={{ flex: 1, backgroundColor: NIGHT }} />;
}

function Photo({ space, m, f, back }: { space: string; m: Message; f: ReturnType<typeof useFamily>; back: () => void }) {
  const { fonts } = useTheme();
  const inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const mine = m.by === f.me, { uri } = useChatPicture(m.id), pic = m.pic!, path = m.video && papers.find(m.id);
  const by = f.people[space]?.find((p) => p.id === m.by), words = { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 17, lineHeight: 22 } as const;
  const save = async () => { if (busy) return; setBusy(true); try { if (m.video) await share(m.id); else await pass(await best(space, m.id, { by: m.by, ...pic })); } finally { setBusy(false); } };
  return (
    <View style={{ flex: 1, backgroundColor: NIGHT }}>
      <StatusBar style="light" />
      {m.video && path ? <View style={{ position: 'absolute', left: 0, right: 0, top: inset.top + 72, bottom: Math.max(inset.bottom, 12) + (m.text ? 64 : 8) }}><Player uri={path} /></View> : <Zoom uri={uri} label={m.text || 'Photo'} width={width} height={height} w={pic.w} h={pic.h} />}
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, paddingTop: inset.top + 12, paddingBottom: 12, paddingHorizontal: 20, backgroundColor: OVER, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <Glass path={P.back} label="Back" onPress={back} />
        <View pointerEvents="none" style={{ flex: 1 }}>
          <Text numberOfLines={1} style={words}>{mine ? 'You' : by ? nameOf(by) : 'Someone who left'}</Text>
          <Text numberOfLines={1} style={{ color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{dayName(new Date(m.at).toDateString(), Date.now())}, {clock(m.at)}</Text>
        </View>
        {Platform.OS !== 'web' && <Glass path={P.share} label="Save or send" onPress={() => void save()} />}
        <SosButton head={48} />
      </View>
      {!!m.text && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 16, paddingBottom: Math.max(inset.bottom, 12) + 14, backgroundColor: OVER }}><Text numberOfLines={6} style={words}>{m.text}</Text></View>}
    </View>
  );
}
