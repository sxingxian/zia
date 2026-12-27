import { useCallback, useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { router } from 'expo-router';
import { acceptInvite, spaceName, type Space } from '@zia/shared';
import { api, HttpError } from '../../src/api';
import { family } from '../../src/family/store';
import { useSession } from '../../src/session';
import { useTheme } from '../../src/theme';
import { SosButton } from '../../src/sos/SosButton';
import { useMaps } from '../../src/maps/maps';
import { amount } from '../../src/maps/pack';
import { Body, Button, Card, ErrorText, Field, Label, Row, Screen, TextButton, Title } from '../../src/ui';

const ROLE: Record<Space['role'], string> = { owner: 'Owner', guardian: 'Guardian', adult: 'Adult', child: 'Child' };
const msg = (e: unknown) => (e instanceof HttpError ? e.message : 'Something went wrong.');

export default function Home() {
  const { me } = useSession();
  const { c, fonts } = useTheme();
  const [spaces, setSpaces] = useState<Space[] | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setSpaces(await api<Space[]>('/spaces')); } catch (e) { setError(msg(e)); }
  }, []);
  useEffect(() => void load(), [load]);

  // A new family: ask about sharing, once
  async function joined(id: string) {
    await Promise.all([load(), family.refresh()]);
    router.push(`/family/share?space=${id}`);
  }

  async function create() {
    const v = spaceName.safeParse(name);
    if (!v.success) return setError('Give your space a name (up to 40 letters).');
    setBusy('create'); setError(null);
    try { const { id } = await api<Space>('/spaces', { body: { name: v.data } }); setName(''); await joined(id); }
    catch (e) { setError(msg(e)); } finally { setBusy(null); }
  }

  async function join() {
    const v = acceptInvite.safeParse({ code });
    if (!v.success) return setError('Invite codes are 10 letters and numbers.');
    setBusy('join'); setError(null);
    try { const { spaceId } = await api<{ spaceId: string }>('/invites/accept', { body: v.data }); setCode(''); await joined(spaceId); }
    catch (e) { setError(msg(e)); } finally { setBusy(null); }
  }

  const map = useMaps();
  const mapNote = !map.home ? 'Choose your home map' : map.status === 'running' ? `Downloading, ${amount(map.got, map.total)}`
    : map.status === 'idle' ? `${map.countries[map.home]?.name} is ready` : 'The download is waiting';

  // first run on a phone: choose the home map (once; it can wait)
  const firstRun = Platform.OS !== 'web' && map.ready && !map.home && !map.skipped;
  useEffect(() => { if (firstRun) router.replace('/maps/start'); }, [firstRun]);

  const ownsOne = spaces?.some((s) => s.role === 'owner');

  return (
    <Screen>
      <Label>Zia</Label>
      <View style={{ minHeight: 76, justifyContent: 'center', zIndex: 5 }}>
        <View style={{ paddingRight: 90 }}><Title>{me?.displayName ? `Hi, ${me.displayName}.` : 'Hi there.'}</Title></View>
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}><SosButton /></View>
      </View>
      <Body mute>Spaces are where your family shares places, plans and moments.</Body>
      <ErrorText>{error}</ErrorText>

      {spaces?.map((s) => (
        <Card key={s.id}>
          <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 20 }}>{s.name}</Text>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <View style={{ backgroundColor: c.accent, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Text style={{ color: c.accentInk, fontFamily: fonts.bold, fontSize: 12 }}>{ROLE[s.role]}</Text>
            </View>
            <Text style={{ color: c.mute, fontFamily: fonts.medium }}>{s.members} {s.members === 1 ? 'member' : 'members'}</Text>
          </View>
        </Card>
      ))}

      {spaces && !ownsOne && (
        <Card>
          <Field label="Start a space" value={name} onChangeText={setName} placeholder="The Tan family" maxLength={40} onSubmitEditing={create} />
          <Button title="Create space" onPress={create} busy={busy === 'create'} />
        </Card>
      )}

      <Card>
        <Field label="Join with an invite code" value={code} onChangeText={setCode} placeholder="ABCD-23XYZ9"
          autoCapitalize="characters" autoCorrect={false} maxLength={12} onSubmitEditing={join} />
        <Button ghost title="Join space" onPress={join} busy={busy === 'join'} />
      </Card>

      {map.home && <Button title="Open the map" onPress={() => router.push('/map')} />}
      {map.ready && <Row title="3D map" note={mapNote} end={<TextButton title={map.home ? 'Manage' : 'Set up'} label={map.home ? 'Manage maps' : 'Set up the map'} onPress={() => router.push(map.home ? '/maps' : '/maps/start')} />} />}

      <Row title="Emergency numbers" note="Work without internet" end={<TextButton title="Open" label="Open the emergency numbers" onPress={() => router.push('/numbers')} />} />
      <Row title="Your account" note={me?.email} end={<TextButton title="Open" label="Open your account" onPress={() => router.push('/account')} />} />
    </Screen>
  );
}
