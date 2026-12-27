import { useState } from 'react';
import { Share, Text, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import type { Space } from '@zia/shared';
import { api } from '../../../src/api';
import { guards, useFamily } from '../../../src/family/store';
import { Line, Lines } from '../../../src/parts';
import { useTheme } from '../../../src/theme';
import { Body, Button, Card, ErrorText, Label, Screen, Tick, Title } from '../../../src/ui';

const ROLES: [Space['role'], string, string][] = [['adult', 'Adult', 'Shares, chats and sees the map'], ['child', 'Child', 'A guardian decides about sharing and chat'], ['guardian', 'Guardian', 'Also looks after the children here']];

export default function Invite() {
  const { c, fonts, radius } = useTheme();
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const space = useFamily().spaces.find((s) => s.id === id);
  const [role, setRole] = useState<Space['role']>('adult');
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!space || !guards(space.role)) return <Redirect href="/family" />;
  const done = () => (router.canGoBack() ? router.back() : router.dismissTo('/family'));
  async function make() {
    setBusy(true); setError(null);
    try { setCode((await api<{ code: string }>(`/spaces/${id}/invites`, { body: { role } })).code); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const said = code && `${code.slice(0, 4)}-${code.slice(4)}`;
  const who = ROLES.find(([r]) => r === role)![1].toLowerCase();
  if (said) return (
    <Screen footer={<><Button ghost grow={1} title="Done" onPress={done} /><Button grow={1.6} title="Send the code" onPress={() => void Share.share({ message: `Join ${space.name} on Zia with this code: ${said}. It works once, for 7 days.` }).catch(() => undefined)} /></>}>
      <Label>{space.name}</Label>
      <Title>Here is the code</Title>
      <Card><Text selectable accessibilityLabel={said.split('').join(' ')} style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 32, letterSpacing: 2, textAlign: 'center', paddingVertical: 14 }}>{said}</Text></Card>
      <Body mute>{`For one ${who}, for 7 days. Send it only to them: whoever has it can join.`}</Body>
    </Screen>
  );
  return (
    <Screen footer={<><Button ghost grow={1} title="Cancel" onPress={done} /><Button grow={1.6} busy={busy} title="Make a code" onPress={() => void make()} /></>}>
      <Label>{space.name}</Label>
      <Title>Who are you inviting?</Title>
      <View accessibilityRole="radiogroup">
        <Lines>
          {ROLES.filter(([r]) => r !== 'guardian' || space.role === 'owner').map(([r, title, note]) => (
            <Line key={r} checked={r === role} title={title} note={note} onPress={() => setRole(r)}
              end={<View style={{ width: 26, height: 26, borderRadius: radius.pill, borderWidth: 2, borderColor: r === role ? c.accent : c.mute, backgroundColor: r === role ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{r === role && <Tick color={c.accentInk} />}</View>} />
          ))}
        </Lines>
      </View>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
