// The sheets of the backup: turning it on, and opening one
import { useState } from 'react';
import { View } from 'react-native';
import { Over } from '../Over';
import { Body, Button, ErrorText, Field, Title, Toggle } from '../ui';
import { chooseOld, PASSWORD, restore, turnOn } from './backup';

const says = (e: unknown) => (e as Error).message;

export function NewBackup({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState(''), [photos, setPhotos] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    try { if (await turnOn(password, photos)) return onClose(); } catch (e) { setError(says(e)); }
    setBusy(false);
  }
  return (
    <Over onClose={() => { if (!busy) onClose(); }}>
      <View style={{ gap: 4 }}><Title>Lock your backup</Title><Body mute>Only this password opens it. Write it down: we do not have it and cannot reset it.</Body></View>
      <Field label="Password" value={password} onChangeText={setPassword} autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete="new-password" textContentType="newPassword" placeholder={`At least ${PASSWORD} letters`} />
      <Toggle label="Photos and files too" note="Makes the backup much larger" value={photos} onChange={setPhotos} />
      <ErrorText>{error}</ErrorText>
      <Button title="Choose where to keep it" busy={busy} disabled={password.length < PASSWORD} onPress={() => void go()} />
    </Over>
  );
}

export function OpenBackup({ onClose }: { onClose: () => void }) {
  const [uri, setUri] = useState<string | null>(null), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [n, setN] = useState<number | null>(null);
  async function go() {
    setBusy(true); setError(null);
    try {
      const from = uri ?? (await chooseOld());
      if (from) { setUri(from); setN(await restore(from, password)); }
    } catch (e) { setError(says(e)); if (!/password/.test(says(e))) setUri(null); }
    setBusy(false);
  }
  if (n !== null) return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>{n ? `${n === 1 ? '1 message is' : `${n} messages are`} back` : 'Nothing was missing'}</Title><Body mute>{n ? 'They are in their place in the chat. Newer ones stayed as they are.' : 'Everything in this backup is here already.'}</Body></View>
      <Button title="Done" onPress={onClose} />
    </Over>
  );
  return (
    <Over onClose={() => { if (!busy) onClose(); }}>
      <View style={{ gap: 4 }}><Title>Open a backup</Title><Body mute>What is missing here is added. Nothing here is replaced.</Body></View>
      <Field label="Its password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" textContentType="password" />
      <ErrorText>{error}</ErrorText>
      <Button title={uri ? 'Open it' : 'Choose the backup'} busy={busy} disabled={password.length < PASSWORD} onPress={() => void go()} />
    </Over>
  );
}
