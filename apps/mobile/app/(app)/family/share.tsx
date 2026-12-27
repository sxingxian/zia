import { useState } from 'react';
import { Linking, Platform, Text } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { BACKGROUND } from '../../../src/background';
import { avatarOf } from '../../../src/family/avatars';
import { Beacon } from '../../../src/family/Beacon';
import { Points } from '../../../src/family/Points';
import { family, useFamily } from '../../../src/family/store';
import { useTheme } from '../../../src/theme';
import { Button, ErrorText, Label, Screen, Title } from '../../../src/ui';

// The clear yes, before the phone's own question. Without it nothing is read or sent.
export default function Share() {
  const { c, fonts } = useTheme();
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const f = useFamily();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const space = f.spaces.find((s) => s.id === id);
  const me = f.people[id]?.find((p) => p.id === f.me);
  if (!f.ready) return null;
  if (!space || !me) return <Redirect href="/map" />;
  const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/map'));

  async function yes() {
    setBusy(true); setError(null);
    try {
      if (await family.share(id)) return BACKGROUND ? router.replace(`/family/closed?space=${id}`) : leave();
      setRefused(true);
      setError('Your phone does not let Zia see your location yet. Allow it in the settings, then come back.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen footer={<><Button ghost grow={1} title="Not now" onPress={leave} /><Button grow={1.6} busy={busy} title="Turn on location" onPress={() => void yes()} /></>}>
      <Label>{space.name}</Label>
      <Title>{space.ends ? `Show where you are at ${space.name}` : `Share where you are with ${space.name}`}</Title>
      <Beacon id={avatarOf(me)} size={128} />
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 16, lineHeight: 25 }}>
        Zia shares your <Text style={{ color: c.ink, fontFamily: fonts.bold }}>location while Zia is open</Text>, to show you on {space.ends ? 'the event’s' : 'your family’s'} map.
      </Text>
      <Points me={me} people={f.people[id]!} ends={space.ends} />
      <ErrorText>{error}</ErrorText>
      {refused && Platform.OS !== 'web' && <Button ghost title="Open settings" onPress={() => void Linking.openSettings()} />}
    </Screen>
  );
}
