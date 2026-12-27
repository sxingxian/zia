import { useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { BACKGROUND } from '../../../src/background';
import { askNotices } from '../../../src/bus/pocketStore';
import { guarded, noticing, useNoticed } from '../../../src/bus/noticing';
import { useClosed } from '../../../src/family/closedStore';
import { list, nameOf } from '../../../src/family/say';
import { family, useFamily } from '../../../src/family/store';
import { useTheme } from '../../../src/theme';
import { Body, Button, Card, ErrorText, Label, Row, Screen, TextButton, Title, Toggle } from '../../../src/ui';

// What Zia does when it notices a bus ride. One's own choices stay on this phone; a guardian's go through the server.
export default function Rides() {
  const { c, fonts } = useTheme();
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const f = useFamily();
  const { choices, ready } = useNoticed();
  const closed = useClosed();
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const space = f.spaces.find((s) => s.id === id) ?? f.spaces[0];
  if (!f.ready || !ready) return null;
  if (!space) return <Redirect href="/map" />;
  const people = f.people[space.id] ?? [];
  const others = people.filter((p) => p.id !== f.me);
  const told = others.filter((p) => choices.tell.includes(p.id));
  const children = space.role === 'owner' || space.role === 'guardian' ? people.filter((p) => p.role === 'child') : [];
  const kept = guarded(Object.values(f.people).flat().filter((p) => p.id === f.me));
  const line = <View style={{ height: 1, backgroundColor: c.line }} />;

  // It needs two more things: sharing while Zia is closed, and notices to ask or to tell with
  async function whenClosed(on: boolean) {
    setError(null);
    if (!on) return noticing.choose({ closed: false });
    try {
      if (!(await askNotices())) return setError('Zia can’t ask you while its notifications are off. Turn them on in the phone’s settings, then try again.');
      noticing.choose({ closed: true });
      if (!closed.on.length || !closed.allowed) router.push(`/family/closed?space=${space!.id}`);
    } catch (e) { setError((e as Error).message); }
  }
  async function share(child: string, on: boolean) {
    if (busy) return;
    setBusy(true); setError(null);
    try { await family.shareRides(space!.id, child, on); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen footer={<Button ghost grow={1} title="Done" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo('/map'))} />}>
      <Label>{space.name}</Label>
      <Title>Bus rides</Title>
      {kept && <Row title="Your bus rides are shared" note="A guardian set this. Zia tells you each time, and asks you when it is not sure." />}
      <Card>
        {!kept && <>
          <Toggle label="Share my bus rides" note="The bus, the next stop and when you arrive." value={choices.notice} onChange={(notice) => noticing.choose({ notice })} />
          {line}
          {choices.notice && <><Toggle label="Ask me first" note={choices.ask ? 'On: nothing is shared before you say yes.' : 'Off: Zia shares as soon as it is sure, and asks only if it can’t be.'} value={choices.ask} onChange={(ask) => noticing.choose({ ask })} />{line}</>}
        </>}
        {BACKGROUND && (choices.notice || kept) && <>
          <Toggle label="Also when Zia is closed" note="Zia looks more closely for a few minutes when you may be on a bus. This uses more battery." value={choices.closed && !!closed.on.length} onChange={(on) => void whenClosed(on)} />
          {line}
        </>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.ink, fontFamily: fonts.semibold, fontSize: 15 }}>Tell me when others arrive</Text>
            <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{told.length ? list(told.map(nameOf)) : 'Nobody chosen'}</Text>
          </View>
          {!!others.length && <TextButton title={changing ? 'Close' : 'Change'} label={changing ? 'Close the list' : 'Change who'} onPress={() => setChanging(!changing)} />}
        </View>
        {changing && others.map((p) => <Toggle key={p.id} label={nameOf(p)} value={choices.tell.includes(p.id)}
          onChange={(on) => noticing.choose({ tell: on ? [...choices.tell, p.id] : choices.tell.filter((x) => x !== p.id) })} />)}
      </Card>
      {children.map((p) => (
        <View key={p.id} style={{ gap: 10 }}>
          <Label>{`${nameOf(p)}, child`}</Label>
          <Card>
            <Toggle label={`Share ${nameOf(p)}’s bus rides`} note={p.shareRides ? `Set by a guardian. ${nameOf(p)} sees that it is on.` : `Off: ${nameOf(p)} decides on their own phone.`} value={p.shareRides} onChange={(on) => void share(p.id, on)} />
          </Card>
        </View>
      ))}
      <ErrorText>{error}</ErrorText>
      <Body mute>Your phone works out the bus by itself{BACKGROUND ? '' : ', while Zia is open'}. Zia keeps no list of your rides. Pausing your location also stops ride sharing.</Body>
    </Screen>
  );
}
