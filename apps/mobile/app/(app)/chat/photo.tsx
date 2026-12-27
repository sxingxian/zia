import { useEffect, useState } from 'react';
import { Platform, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { clock, nameOf } from '../../../src/family/say';
import { useFamily } from '../../../src/family/store';
import { Glass, NIGHT, pass } from '../../../src/moments/Glass';
import { best, hasFull, usePicture } from '../../../src/moments/store';
import { Zoom } from '../../../src/moments/Zoom';
import { P } from '../../../src/paths';
import { SosButton } from '../../../src/sos/SosButton';
import { dayName } from '../../../src/things/chat';
import { useChat } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';

const OVER = 'rgba(11,12,18,0.6)'; // names stay readable over a bright photo

// A photo from the chat on the whole screen
export default function ChatPhoto() {
  const { fonts } = useTheme();
  const { id, space } = useLocalSearchParams<{ id: string; space: string }>();
  const f = useFamily(), all = useChat(space), inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const m = all.messages.find((x) => x.id === id), mine = m?.by === f.me;
  const big = usePicture(space, id, 'big'), full = usePicture(space, id, 'full', hasFull(space)), small = usePicture(space, id, 'small');
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/chat'));
  useEffect(() => { if (all.ready && !m) back(); }, [all.ready, !m]); // it was deleted
  if (!m?.pic) return <View style={{ flex: 1, backgroundColor: NIGHT }} />;
  const by = f.people[space]?.find((p) => p.id === m.by), words = { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 17, lineHeight: 22 } as const;
  const save = async () => { if (busy) return; setBusy(true); try { await pass(await best(space, id)); } finally { setBusy(false); } };
  return (
    <View style={{ flex: 1, backgroundColor: NIGHT }}>
      <StatusBar style="light" />
      <Zoom uri={full ?? big ?? small} label={m.text || 'Photo'} width={width} height={height} w={m.pic.w} h={m.pic.h} />
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, paddingTop: inset.top + 12, paddingBottom: 12, paddingHorizontal: 20, backgroundColor: OVER, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <Glass path={P.back} label="Back" onPress={back} />
        <View pointerEvents="none" style={{ flex: 1 }}>
          <Text numberOfLines={1} style={words}>{mine ? 'You' : by ? nameOf(by) : 'Someone who left'}</Text>
          <Text numberOfLines={1} style={{ color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{dayName(new Date(m.at).toDateString(), Date.now())}, {clock(m.at)}</Text>
        </View>
        {Platform.OS !== 'web' && <Glass path={P.share} label="Save or send" onPress={() => void save()} />}
        <SosButton size={48} />
      </View>
      {!!m.text && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 16, paddingBottom: Math.max(inset.bottom, 12) + 14, backgroundColor: OVER }}><Text numberOfLines={6} style={words}>{m.text}</Text></View>}
    </View>
  );
}
