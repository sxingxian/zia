// Start a family space, or join one with a code. `first`: this person has none yet
import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { acceptInvite, spaceName, type Space } from '@zia/shared';
import { api, HttpError } from '../api';
import { Body, Button, ErrorText, Field, Screen, TextButton, Title } from '../ui';
import { invited } from '../events/store';
import { Face } from './Face';
import { family, pickSpace } from './store';

const msg = (e: unknown) => (e instanceof HttpError ? e.message : 'Something went wrong.');
const FRIENDS = [['bunny', 60, 0, 40], ['bear', 60, 72, 10], ['cat', 78, 34, 72], ['fox', 54, 6, 130], ['owl', 54, 74, 122]] as const;

export function NewSpace({ first, join: joining = false }: { first?: boolean; join?: boolean }) {
  const [join, setJoin] = useState(joining);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    if (join) {
      const v = acceptInvite.safeParse({ code: text });
      if (!v.success) return setError('Codes are 10 letters and numbers.');
      invited.set(v.data.code); // the next screen says what it leads to
      return first ? router.push('/family/join') : router.replace('/family/join');
    }
    const v = spaceName.safeParse(text);
    if (!v.success) return setError('Give your space a name of up to 40 letters.');
    setBusy(true); setError(null);
    try {
      const { id } = await api<Space>('/spaces', { body: { name: v.data } });
      await family.refresh();
      pickSpace(id);
      // a new family: ask about sharing, once
      if (first) router.push(`/family/share?space=${id}`); else router.replace(`/family/share?space=${id}`);
    } catch (e) { setError(msg(e)); } finally { setBusy(false); }
  }
  const change = () => { setJoin(!join); setText(''); setError(null); };

  return (
    <Screen footer={<View style={{ flex: 1, gap: 10 }}>
      <Button title={join ? 'Next' : 'Start our space'} busy={busy} onPress={() => void go()} />
      <Button ghost title={first ? (join ? 'Start a space instead' : 'I have a code') : 'Cancel'} onPress={first ? change : () => (router.canGoBack() ? router.back() : router.dismissTo('/map'))} />
    </View>}>
      {first && (
        <View aria-hidden style={{ height: 200, width: '100%', maxWidth: 300, alignSelf: 'center' }}>
          {FRIENDS.map(([pal, size, left, top]) => <View key={pal} style={{ position: 'absolute', left: `${left}%`, top }}><Face id={`pal:${pal}`} size={size} /></View>)}
        </View>
      )}
      <View style={{ gap: 8 }}>
        <Title>{join ? 'Join with a code' : first ? 'Who is in your family?' : 'Start a space'}</Title>
        <Body mute>{join ? 'From your family, or from whoever started the event.' : first ? 'Start a space for them, or join one with a code.' : 'With its own map and its own chat.'}</Body>
      </View>
      <Field key={join ? 'code' : 'name'} label={join ? 'Code' : 'Name of your space'} value={text} onChangeText={setText} placeholder={join ? 'ABCD-23XYZ9' : 'The Tan family'}
        autoCapitalize={join ? 'characters' : 'words'} autoCorrect={false} maxLength={join ? 12 : 40} onSubmitEditing={() => void go()} />
      <ErrorText>{error}</ErrorText>
      {first && <View style={{ alignItems: 'center' }}><TextButton plain title="Your account" onPress={() => router.push('/account')} /></View>}
    </Screen>
  );
}
