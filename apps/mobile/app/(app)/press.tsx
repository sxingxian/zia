// The SOS button alone, large: where the shortcut on the phone's home screen leads. Opening it sends nothing.
import { View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useFamily } from '../../src/family/store';
import { Calls } from '../../src/sos/parts';
import { SosButton } from '../../src/sos/SosButton';
import { useOwn, useWhere } from '../../src/sos/store';
import { Body, Button, Screen, Title } from '../../src/ui';

export default function Press() {
  const { ready, mine } = useOwn();
  const f = useFamily();
  const at = useWhere();
  if (!ready) return null;
  if (mine && !mine.ending) return <Redirect href="/sos" />;
  const alone = f.ready && !f.spaces.length;
  return (
    <Screen footer={<View style={{ flex: 1, gap: 10 }}><Calls at={at} /><Button ghost title="Not now" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} /></View>}>
      <View style={{ gap: 8, paddingTop: 12 }}>
        <Title>{alone ? 'Nobody to tell yet' : 'Do you need help?'}</Title>
        <Body mute>{alone ? 'You are not in a family on Zia. Please call for help.' : 'Hold the button for one second. Your family’s phones ring, and they see where you are.'}</Body>
      </View>
      <SosButton big />
    </Screen>
  );
}
