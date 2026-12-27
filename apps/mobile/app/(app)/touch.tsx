import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { passkeys, says } from '../../src/passkeys/passkeys';
import { P } from '../../src/paths';
import { Ic } from '../../src/sos/parts';
import { useTheme } from '../../src/theme';
import { Body, Button, ErrorText, Screen, Title } from '../../src/ui';

// Offered after signing in by email, to those who have it nowhere yet
export default function Touch() {
  const { c } = useTheme();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const on = () => router.replace('/map');
  async function add() {
    setBusy(true); setError(null);
    try { await passkeys.add(); on(); } catch (e) { setError(says(e)); setBusy(false); }
  }
  return (
    <Screen footer={<View style={{ flex: 1, gap: 10 }}><Button title="Turn it on" busy={busy} onPress={() => void add()} /><Button ghost title="Not now" onPress={on} /></View>}>
      <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: `${c.accent}22`, alignItems: 'center', justifyContent: 'center' }}><Ic path={P.finger} color={c.accentText} size={52} width={1.7} /></View>
      <Title>Next time, just a touch.</Title>
      <Body mute>Sign in with your fingerprint, face or screen lock. It stays on your phone and never comes to us.</Body>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
