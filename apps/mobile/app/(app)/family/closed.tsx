import { useState, type ReactNode } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { avatarOf } from '../../../src/family/avatars';
import { Beacon } from '../../../src/family/Beacon';
import { askPhone, closed, useClosed } from '../../../src/family/closedStore';
import { Points } from '../../../src/family/Points';
import { useFamily } from '../../../src/family/store';
import { PRIVACY } from '../../../src/links';
import { useTheme } from '../../../src/theme';
import { Button, Card, ErrorText, Label, Screen, TextButton, Title } from '../../../src/ui';

const IPHONE = Platform.OS === 'ios';

// Everyone is asked again before Zia shares while it is closed: first here, in our own words, then by the phone.
export default function KeepSharing() {
  const { c, fonts } = useTheme();
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const f = useFamily();
  const { allowed } = useClosed();
  const [last, setLast] = useState(false); // our question is answered, the phone's is next
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const space = f.spaces.find((s) => s.id === id);
  const me = f.people[id]?.find((p) => p.id === f.me);
  if (!f.ready) return null;
  if (!space || !me?.sharing) return <Redirect href="/map" />;
  const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/map'));

  async function go(what: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await what(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const no = () => void go(async () => { await closed.answer(me!.id, id, false); leave(); });
  const yes = () => void go(async () => {
    if (!allowed) return setLast(true);
    await closed.answer(me!.id, id, true);
    leave();
  });
  // The yes counts whatever the phone's settings say; the map then tells if they allow less
  const phone = () => void go(async () => { await askPhone(); await closed.answer(me!.id, id, true); leave(); });

  const say = (children: ReactNode) => <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 16, lineHeight: 25 }}>{children}</Text>;
  if (last) return (
    <Screen footer={<><Button ghost grow={1} title="Not now" onPress={no} /><Button grow={1.7} busy={busy} title={IPHONE ? 'Continue' : 'Open settings'} onPress={phone} /></>}>
      <Label>{IPHONE ? 'iPhone, last step' : 'Android, last step'}</Label>
      <Title>{IPHONE ? 'Choose “Always Allow”' : 'Choose “Allow all the time”'}</Title>
      {say(IPHONE ? 'iPhone asks one more question. Choose the option that keeps sharing on.' : 'Android opens its settings next. Choose the first option, then come back to Zia.')}
      <Card>
        {(IPHONE ? ['Change to Always Allow', 'Keep Only While Using'] : ['Allow all the time', 'Allow only while using the app', 'Ask every time', 'Don’t allow']).map((o, i) => (
          <View key={o} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderTopWidth: i ? 1 : 0, borderColor: c.line, paddingTop: i ? 14 : 2, paddingBottom: 2 }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: i ? c.mute : c.accent, alignItems: 'center', justifyContent: 'center' }}>
              {!i && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.accent }} />}
            </View>
            <Text style={{ flex: 1, color: i ? c.mute : c.ink, fontFamily: i ? fonts.medium : fonts.bold, fontSize: 15 }}>{o}</Text>
          </View>
        ))}
      </Card>
      {say(IPHONE ? 'Closing Zia by swiping it away stops sharing on iPhone until you open it again. Others see the time of your last place.'
        : `With the second option, ${space.ends ? 'people here see' : 'your family sees'} you only while Zia is open.`)}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
  return (
    <Screen footer={<><Button ghost grow={1} title="Not now" onPress={no} /><Button grow={1.7} busy={busy} title="Keep sharing" onPress={yes} /></>}>
      <Label>{space.name}</Label>
      <Title>Keep sharing when Zia is closed</Title>
      <Beacon id={avatarOf(me)} size={128} />
      {say(<>Zia collects your <Text style={{ color: c.ink, fontFamily: fonts.bold }}>location even when the app is closed</Text>, so {space.ends ? 'everyone at the event can see you on the map until it ends' : 'your family can see you on their map'}.</>)}
      <Points me={me} people={f.people[id]!} ends={space.ends} />
      <TextButton title="Privacy policy" onPress={() => void Linking.openURL(PRIVACY)} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
