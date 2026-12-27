import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { api } from '../../../src/api';
import { avatarOf, avatars, isPhoto } from '../../../src/family/avatars';
import { Beacon } from '../../../src/family/Beacon';
import { Face } from '../../../src/family/Face';
import { choosePhoto, sendPhoto } from '../../../src/family/photos';
import { family } from '../../../src/family/store';
import { useSession } from '../../../src/session';
import { useTheme } from '../../../src/theme';
import { Button, ErrorText, Field, Label, Screen, Title } from '../../../src/ui';

const COLS = 5; // both lists fill their last row
const rows = <T,>(all: T[]) => Array.from({ length: Math.ceil(all.length / COLS) }, (_, i) => all.slice(i * COLS, (i + 1) * COLS));
const TABS = [['pal', 'Animals'], ['hobby', 'Hobbies'], ['photo', 'Photo']] as const;

export default function Marker() {
  const { c, fonts, radius } = useTheme();
  const { me, refresh } = useSession();
  const [id, setId] = useState(() => avatarOf({ id: me?.id ?? '', avatar: me?.avatar ?? null }));
  const [name, setName] = useState(me?.displayName ?? '');
  const [tab, setTab] = useState(id.split(':')[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/map'));

  async function save() {
    if (!name.trim()) return setError('Give your family a name to see.');
    setBusy(true); setError(null);
    try {
      if (id.startsWith('photo:new')) await sendPhoto(id);
      // a photo that is already there stays as it is
      await api('/me', { method: 'PATCH', body: { displayName: name.trim(), ...(isPhoto(id) ? {} : { avatar: id }) } });
      await Promise.all([refresh(), family.refresh()]);
      leave();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function choose() {
    setError(null);
    try { setId((await choosePhoto()) ?? id); } catch (e) { setError((e as Error).message); }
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
      {tab === 'photo' ? (
        <View style={{ gap: 14 }}>
          <Button ghost title={isPhoto(id) ? 'Choose another photo' : 'Choose a photo'} onPress={() => void choose()} />
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21 }}>
            Only people in your families can see it. Zia keeps a small copy, without where and when it was taken. Choose an animal or a hobby again, and the copy is deleted.
          </Text>
        </View>
      ) : <View accessibilityRole="radiogroup" style={{ gap: 12 }}>
        {rows(avatars.filter((a) => a.id.startsWith(tab!))).map((row) => (
          // rows of their own: five times 20% can round up to more than the screen, and then the fifth wraps
          <View key={row[0]!.id} style={{ flexDirection: 'row' }}>
            {row.map((a) => (
              <Pressable key={a.id} accessibilityRole="radio" accessibilityLabel={a.name} accessibilityState={{ checked: a.id === id }} onPress={() => setId(a.id)} style={{ flex: 1, alignItems: 'center' }}>
                <View style={{ padding: 2, borderWidth: 3, borderRadius: 40, borderColor: a.id === id ? c.accent : 'transparent' }}><Face id={a.id} size={50} /></View>
              </Pressable>
            ))}
          </View>
        ))}
      </View>}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
