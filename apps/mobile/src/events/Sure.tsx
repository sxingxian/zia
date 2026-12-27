// One last question before something that cannot be taken back
import { useState } from 'react';
import { View } from 'react-native';
import { Over } from '../Over';
import { Body, Button, ErrorText, Title } from '../ui';

export function Sure({ title, note, yes, onYes, onClose }: { title: string; note: string; yes: string; onYes: () => Promise<unknown>; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const go = () => { setBusy(true); setError(null); onYes().then(onClose, (e: Error) => { setError(e.message || 'Something went wrong.'); setBusy(false); }); };
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>{title}</Title><Body mute>{note}</Body></View>
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Cancel" onPress={onClose} /><Button danger grow={1.4} busy={busy} title={yes} onPress={go} /></View>
    </Over>
  );
}
