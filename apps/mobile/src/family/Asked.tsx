// The owner of a space asks this person to take it over. Shown over any screen, until answered or put off
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { api, HttpError } from '../api';
import { Over } from '../Over';
import { useAlarms } from '../sos/store';
import { Body, Button, ErrorText, Title } from '../ui';
import { avatarOf } from './avatars';
import { Face } from './Face';
import { nameOf } from './say';
import { family, pickSpace, useFamily } from './store';

export function Asked({ children }: { children?: ReactNode }) { // children: what may come up when nobody is asked
  const f = useFamily(), help = useAlarms().some((a) => a.sos.ended === null);
  const [later, setLater] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState<{ text: string; plus: boolean } | null>(null);
  const space = f.spaces.find((s) => f.me && s.offer === f.me && !later.includes(s.id));
  if (help) return null;
  if (!space) return children;
  const by = f.people[space.id]?.find((p) => p.role === 'owner'), close = () => { setLater([...later, space.id]); setError(null); };
  async function answer(yes: boolean) {
    setBusy(true); setError(null);
    try {
      await api(`/spaces/${space!.id}/offer`, { body: { yes } });
      if (yes) pickSpace(space!.id);
      await family.refresh();
    } catch (e) {
      if (e instanceof HttpError && e.code === 'offer_over') { close(); void family.refresh(); return; }
      setError({ text: e instanceof HttpError ? e.message : 'Something went wrong.', plus: e instanceof HttpError && e.code === 'plan_required' });
    } finally { setBusy(false); }
  }
  return (
    <Over onClose={close}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        {by && <Face id={avatarOf(by)} size={56} />}
        <View style={{ flex: 1 }}><Title>{`${by ? nameOf(by) : 'The owner'} asks you to take over ${space.name}`}</Title></View>
      </View>
      <Body mute>You would own the space. You decide who is in it, and look after the children there.</Body>
      <ErrorText>{error?.text}</ErrorText>
      {error?.plus ? <Button title="See Zia Plus" onPress={() => { close(); router.push('/account/plus'); }} /> : <Button busy={busy} title="Take over" onPress={() => void answer(true)} />}
      <Button ghost title="No, thank you" onPress={() => { if (!busy) void answer(false); }} />
    </Over>
  );
}
