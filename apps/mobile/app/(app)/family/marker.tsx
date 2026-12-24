import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { api } from '../../../src/api';
import { avatarOf, avatars } from '../../../src/family/avatars';
import { Beacon } from '../../../src/family/Beacon';
import { Face } from '../../../src/family/Face';
import { family } from '../../../src/family/store';
import { useSession } from '../../../src/session';
import { useTheme } from '../../../src/theme';
import { Button, ErrorText, Field, Label, Screen, Title } from '../../../src/ui';

const TABS = [['pal', 'Animals'], ['hobby', 'Hobbies']] as const;

export default function Marker() {
  const { c, fonts, radius } = useTheme();
  const { me, refresh } = useSession();
  const [id, setId] = useState(() => avatarOf({ id: me?.id ?? '', avatar: me?.avatar ?? null }));
  const [name, setName] = useState(me?.displayName ?? '');
  const [tab, setTab] = useState(id.split(':')[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  async function save() {
    if (!name.trim()) return setError('Give your family a name to see.');
    setBusy(true); setError(null);
    try {
      await api('/me', { method: 'PATCH', body: { avatar: id, displayName: name.trim() } });
      await Promise.all([refresh(), family.refresh()]);
      leave();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen footer={<><Button ghost grow={1} title="Cancel" onPress={leave} /><Button grow={1.6} busy={busy} title="Save" onPress={() => void save()} /></>}>
      <Label>Your profile</Label>
      <Title>This is you on the map</Title>
      <Beacon id={id} size={128} />
      <Field label="Name" value={name} onChangeText={setName} placeholder="Mum" maxLength={60} />
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.line, borderRadius: radius.pill, padding: 4 }}>
        {TABS.map(([key, title]) => (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => setTab(key)}
            style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: tab === key ? c.card : 'transparent' }}>
            <Text style={{ color: tab === key ? c.ink : c.mute, fontFamily: fonts.bold, fontSize: 14 }}>{title}</Text>
          </Pressable>
        ))}
      </View>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 }}>
        {avatars.filter((a) => a.id.startsWith(tab!)).map((a) => (
          <Pressable key={a.id} accessibilityRole="radio" accessibilityLabel={a.name} accessibilityState={{ checked: a.id === id }} onPress={() => setId(a.id)} style={{ width: '20%', alignItems: 'center' }}>
            <View style={{ padding: 3, borderWidth: 3, borderRadius: 40, borderColor: a.id === id ? c.accent : 'transparent' }}><Face id={a.id} size={54} /></View>
          </Pressable>
        ))}
      </View>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
