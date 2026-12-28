import { useState } from 'react';
import { Image, Platform, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFamily } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { files } from '../../../src/moments/files';
import { Glass, NIGHT } from '../../../src/moments/Glass';
import { letter, sendLetter } from '../../../src/moments/store';
import { Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { useMention } from '../../../src/things/Mention';
import { useTheme } from '../../../src/theme';

const WORDS = 500;

// A photo before it goes into the chat, with a few words if one likes
export default function SendPhoto() {
  const { fonts } = useTheme();
  const { re } = useLocalSearchParams<{ re?: string }>();
  const [l] = useState(letter.now), [text, setText] = useState(''), [gone, setGone] = useState(false);
  const f = useFamily(), keyboard = useKeyboard(), inset = useSafeAreaInsets(), { width } = useWindowDimensions();
  const space = f.spaces.find((s) => s.id === l?.space);
  const mention = useMention(space?.id, text, setText);
  if (!l || !space) return <Redirect href="/chat" />;
  const uri = files.find(l.id, 'big');
  const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/chat'));
  const send = () => { if (gone) return; setGone(true); sendLetter(l, text, re || undefined); leave(); };
  return (
    <View style={{ flex: 1, backgroundColor: NIGHT, paddingBottom: keyboard }}>
      <StatusBar style="light" />
      <View style={{ paddingTop: inset.top + 12, paddingHorizontal: 20, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Glass path={P.close} label="Do not send it" onPress={() => { letter.now = null; leave(); }} />
        <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 18, lineHeight: 24 }}>To {space.name}</Text>
      </View>
      <View style={{ flex: 1, width }}>{uri && <Image source={{ uri }} accessibilityLabel="Your photo" resizeMode="contain" style={{ width: '100%', height: '100%' }} />}</View>
      {mention.list && <View style={{ paddingHorizontal: 16, paddingTop: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }}>{mention.list}</View>}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: keyboard ? 10 : Math.max(inset.bottom, 8) + 10, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <TextInput {...mention.box} value={text} onChangeText={setText} multiline maxLength={WORDS} placeholder="Add a few words" placeholderTextColor="rgba(255,255,255,0.72)" accessibilityLabel="A few words"
          {...(Platform.OS === 'web' && { rows: Math.min(4, text.split('\n').length) })}
          style={{ flex: 1, minHeight: 48, maxHeight: 120, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12, color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 }} />
        <Round main size={48} path={P.up} label="Send" onPress={send} />
      </View>
    </View>
  );
}
