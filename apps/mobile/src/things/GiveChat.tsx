// Someone in the family uses a new phone and this one has the chat: hand it over, once both see the same code
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Over } from '../Over';
import { useTheme } from '../theme';
import { Body, Button, ErrorText, Title } from '../ui';
import { codeOf, giveChat } from './bring';

export function GiveChat({ space, phone, whose, onClose }: { space: string; phone: string; whose: string; onClose: () => void }) {
  const { c, fonts } = useTheme();
  const [code, setCode] = useState<string | null>(null), [busy, setBusy] = useState(false), [sent, setSent] = useState(false), [error, setError] = useState<string | null>(null);
  useEffect(() => { codeOf(space, phone).then(setCode, () => setError('That phone cannot read here any more.')); }, [space, phone]);
  async function send() {
    setBusy(true); setError(null);
    try { await giveChat(space, phone); setSent(true); } catch { setError('That did not work. Please try again.'); } finally { setBusy(false); }
  }
  if (sent) return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>On its way</Title><Body mute>Keep Zia open on both phones until it is there.</Body></View>
      <Button title="Done" onPress={onClose} />
    </Over>
  );
  return (
    <Over onClose={() => { if (!busy) onClose(); }}>
      <View style={{ gap: 4 }}><Title>{`Send the chat to ${whose}?`}</Title><Body mute>Open Chat settings, Earlier chats on that phone. It must show this code.</Body></View>
      <Text accessibilityLabel={code ? `Code ${code.replace(/\D/g, '').split('').join(' ')}` : 'One moment'} numberOfLines={1} adjustsFontSizeToFit style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 32, lineHeight: 44, letterSpacing: 1, textAlign: 'center', fontVariant: ['tabular-nums'], paddingVertical: 6 }}>{code ?? '···· ···· ····'}</Text>
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Not the same" disabled={busy} onPress={onClose} /><Button grow={1} title="Same, send" busy={busy} disabled={!code} onPress={() => void send()} /></View>
    </Over>
  );
}
