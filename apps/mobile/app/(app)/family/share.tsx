import { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { avatarOf } from '../../../src/family/avatars';
import { Beacon } from '../../../src/family/Beacon';
import { list, nameOf } from '../../../src/family/say';
import { family, useFamily } from '../../../src/family/store';
import { useTheme } from '../../../src/theme';
import { Button, Card, ErrorText, Label, Screen, Tick, Title } from '../../../src/ui';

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
  if (!space || !me) return <Redirect href="/home" />;
  const others = (f.people[id] ?? []).filter((p) => p !== me).map(nameOf);
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  async function yes() {
    setBusy(true); setError(null);
    try {
      if (await family.share(id)) return leave();
      setRefused(true);
      setError('Your phone does not let Zia see your location yet. Allow it in the settings, then come back.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const point = (title: string, note: string) => (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ paddingTop: 3 }}><Tick color={c.accentText} size={18} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{title}</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>{note}</Text>
      </View>
    </View>
  );
  return (
    <Screen footer={<><Button ghost grow={1} title="Not now" onPress={leave} /><Button grow={1.6} busy={busy} title="Turn on location" onPress={() => void yes()} /></>}>
      <Label>{space.name}</Label>
      <Title>{`Share where you are with ${space.name}`}</Title>
      <Beacon id={avatarOf(me)} size={128} />
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 16, lineHeight: 25 }}>
        Zia shares your <Text style={{ color: c.ink, fontFamily: fonts.bold }}>location while Zia is open</Text>, to show you on your family’s map.
      </Text>
      <Card>
        {point('Only this family sees it', others.length ? `${list(others)}. Nobody else, and it is never sold.` : 'Only people you invite. Nobody else, and it is never sold.')}
        {point('Only your latest place', 'Zia does not keep a history of where you were.')}
        {me.pauseLocked ? point('A guardian keeps it on', 'Ask them if you need a break.') : point('Pause when you like', 'Up to 8 hours. Your family sees that you paused.')}
      </Card>
      <ErrorText>{error}</ErrorText>
      {refused && Platform.OS !== 'web' && <Button ghost title="Open settings" onPress={() => void Linking.openSettings()} />}
    </Screen>
  );
}
