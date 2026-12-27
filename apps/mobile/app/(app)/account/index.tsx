import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { avatarById, avatarOf, isPhoto } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { PRIVACY, TERMS } from '../../../src/links';
import { useFamily } from '../../../src/family/store';
import { useSession } from '../../../src/session';
import { useTheme } from '../../../src/theme';
import { Button, Card, Label, Screen, Title } from '../../../src/ui';

export default function Account() {
  const { c, fonts } = useTheme();
  const { me, signOut } = useSession();
  const f = useFamily();
  const [busy, setBusy] = useState(false);
  if (!me) return null;
  const roles = Object.values(f.people).flatMap((p) => p.filter((m) => m.id === me.id).map((m) => m.role));
  const face = avatarOf(me);
  const marker = () => router.push('/family/marker');
  return (
    <Screen footer={<Button ghost grow={1} title="Done" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo('/map'))} />}>
      <Label>Zia</Label>
      <Title>Your account</Title>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Face id={face} size={64} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 19 }}>{me.displayName ?? 'No name yet'}</Text>
          <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>{me.email}</Text>
        </View>
      </View>
      <Card>
        <Line first title="Your name" value={me.displayName ?? 'Add one'} onPress={marker} />
        <Line title="Your marker" value={isPhoto(face) ? 'Photo' : avatarById(face).name} onPress={marker} />
        {!roles.includes('child') && <Line title="Zia Plus" value="More than one space" onPress={() => router.push('/account/plus')} />}
        {roles.length > 0 && !roles.includes('child') && <Line title="Superior Niko" value="Who is home, if you ask" onPress={() => router.push('/account/niko')} />}
        <Line title="Terms" value="Opens the website" link onPress={() => void Linking.openURL(TERMS)} />
        <Line title="Privacy policy" value="Opens the website" link onPress={() => void Linking.openURL(PRIVACY)} />
      </Card>
      <Card>
        <Line first title="Sign out" value={busy ? 'One moment' : 'On this device'} onPress={() => { if (!busy) { setBusy(true); void signOut(); } }} />
        <Line danger title="Delete account" onPress={() => router.push('/account/delete')} />
      </Card>
    </Screen>
  );
}

function Line({ title, value, onPress, first, danger, link }: { title: string; value?: string; onPress: () => void; first?: boolean; danger?: boolean; link?: boolean }) {
  const { c, fonts } = useTheme();
  return (
    <Pressable accessibilityRole={link ? 'link' : 'button'} accessibilityLabel={value ? `${title}, ${value}` : title} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, borderTopWidth: first ? 0 : 1, borderColor: c.line, paddingTop: first ? 0 : 12, opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ color: danger ? c.dangerText : c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{title}</Text>
      {!!value && <Text numberOfLines={1} style={{ flex: 1, textAlign: 'right', color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>{value}</Text>}
    </Pressable>
  );
}
