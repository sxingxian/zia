import { useState } from 'react';
import { View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { api, HttpError } from '../../../src/api';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { owned } from '../../../src/family/leaving';
import { nameOf } from '../../../src/family/say';
import { family, useFamily } from '../../../src/family/store';
import { Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { useTheme } from '../../../src/theme';
import { Body, Button, ErrorText, Label, Screen, Tick, Title } from '../../../src/ui';

// The owner asks someone to take the space over. Nothing changes before that person says yes.
export default function HandOver() {
  const { c } = useTheme();
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const f = useFamily(), mine = owned(f.spaces, f.people, f.me).find((o) => o.space.id === id);
  const [chosen, setChosen] = useState<string>(), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  if (!f.ready) return null;
  if (!mine) return <Redirect href="/family" />;
  const { space, adults } = mine, asked = adults.find((p) => p.id === space.offer), to = adults.find((p) => p.id === chosen) ?? adults[0];
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/family'));
  async function ask(person: string | null) {
    setBusy(true); setError(null);
    try { await api(`/spaces/${id}/offer`, { method: 'PUT', body: { person } }); await family.refresh(); } catch (e) { setError(e instanceof HttpError ? e.message : 'Something went wrong.'); } finally { setBusy(false); }
  }
  if (asked) return (
    <Screen footer={<><Button ghost grow={1.3} busy={busy} title="Do not ask" onPress={() => void ask(null)} /><Button grow={1} title="Done" onPress={back} /></>}>
      <Label>{space.name}</Label>
      <Face id={avatarOf(asked)} size={96} />
      <Title>{`You asked ${nameOf(asked)}`}</Title>
      <Body mute>{`Nothing changes until ${nameOf(asked)} says yes, in Zia on their own phone.`}</Body>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
  if (!to) return (
    <Screen footer={<Button grow={1} title="Done" onPress={back} />}>
      <Label>{space.name}</Label>
      <Title>Nobody can take over yet</Title>
      <Body mute>Another adult has to be in the space first.</Body>
    </Screen>
  );
  return (
    <Screen footer={<><Button ghost grow={1} title="Cancel" onPress={back} /><Button grow={1.7} busy={busy} title={`Ask ${nameOf(to)}`} onPress={() => void ask(to.id)} /></>}>
      <Label>{space.name}</Label>
      <Title>Who takes over?</Title>
      <Body mute>They will own the space. You stay in it as a guardian.</Body>
      <View accessibilityRole="radiogroup"><Lines>
        {adults.map((p) => <Line key={p.id} checked={p === to} face={<Face id={avatarOf(p)} size={44} />} title={nameOf(p)} note={p.role === 'guardian' ? 'Guardian' : 'Adult'} onPress={() => setChosen(p.id)}
          end={<View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: p === to ? c.accent : c.mute, backgroundColor: p === to ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{p === to && <Tick color={c.accentInk} />}</View>} />)}
      </Lines></View>
      {space.plus && <Lines><Line icon={P.clock} title="Your Zia Plus does not go along" note="Without their own, new photos are smaller, and after 30 days chat older than 6 months is deleted." /></Lines>}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
