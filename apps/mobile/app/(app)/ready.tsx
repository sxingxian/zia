// Before an SOS is needed: whose phone would ring, a number to call you, a practice, and the emergency numbers
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, Share, View } from 'react-native';
import { router } from 'expo-router';
import { phoneNumber } from '@zia/shared';
import { api } from '../../src/api';
import { avatarOf } from '../../src/family/avatars';
import { Face } from '../../src/family/Face';
import { nameOf } from '../../src/family/say';
import { family, useFamily } from '../../src/family/store';
import { useSession } from '../../src/session';
import { Big, Ic, PATHS, PersonLine, st } from '../../src/sos/parts';
import { askToRing, canPush, mayRing } from '../../src/sos/push';
import { answered, relatives, ringing } from '../../src/sos/sos';
import { practise, reply, useOwn } from '../../src/sos/store';
import { useTheme } from '../../src/theme';
import { Body, Button, Card, Chevron, ErrorText, Field, Row, Screen, TextButton, Title } from '../../src/ui';

const PLEASE = 'Please open Zia and turn on notifications. Then your phone rings when someone in our family needs help.';

export default function Ready() {
  const { c, scheme } = useTheme();
  const f = useFamily();
  const { me } = useSession();
  const { mine: real } = useOwn();
  const [rings, setRings] = useState<{ on: boolean; ask: boolean } | null>(null); // this phone
  const [writing, setWriting] = useState(false); // the number: its own buttons are enough then
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const look = useCallback(() => { if (canPush) void mayRing().then(setRings, () => undefined); }, []);
  useEffect(() => {
    look(); void family.refresh();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') look(); }); // back from the phone's settings
    return () => sub.remove();
  }, [look]);
  if (!me) return null;

  const others = relatives(f.people, f.me);
  const self = Object.values(f.people).flat().filter((p) => p.id === f.me);
  const practice = self.find((p) => p.sos?.practice && p.sos.ended === null)?.sos;
  const silent = others.filter((p) => ringing(p).tone === 'bad');
  const muted = self.length > 0 && self.every((p) => p.alarmsOff);
  const colour = { good: c.accent, half: '#E08A1E', bad: c.sos, none: c.line };
  const ink = { good: undefined, half: scheme === 'dark' ? c.glow : '#8A4B00', bad: c.dangerText, none: undefined };
  const dot = (tone: keyof typeof colour) => <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: colour[tone] }} />;

  async function go(what: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await what(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const turnOn = () => void go(async () => { if (rings?.ask) await askToRing(); else await Linking.openSettings(); look(); });

  return (
    <Screen footer={others.length > 0 && !writing && (
      <View style={{ flex: 1, gap: 10 }}>
        <View style={st.two}>
          {practice ? <Big disabled={busy} title="End the practice" onPress={() => void go(() => reply(practice.id, 'end'))} /> : <>
            {silent.length > 0 && Platform.OS !== 'web' && <Big look="ghost" title={silent.length > 1 ? 'Remind them' : `Remind ${nameOf(silent[0]!)}`} onPress={() => void Share.share({ message: PLEASE }).catch(() => undefined)} />}
            <Big disabled={busy || !!real} title="Practice run" onPress={() => void go(practise)} />
          </>}
        </View>
        <Body mute>{practice ? 'It ends by itself after 10 minutes.' : 'Every phone shows “Practice”.'}</Body>
      </View>
    )}>
      <View style={{ alignSelf: 'flex-start' }}><TextButton plain title="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} /></View>
      <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
        <Title>{practice ? 'Practice is on' : 'Would the alarm ring?'}</Title>
        <Body mute>{practice ? 'Ask everyone to tap the notice.' : others.length ? 'What each phone last said.' : f.ready ? 'Nobody else is in your family yet.' : 'One moment.'}</Body>
      </View>
      <ErrorText>{error ?? (!f.ready && f.error ? 'Can’t reach Zia. Check your connection.' : null)}</ErrorText>
      {(others.length > 0 || rings?.on === false) && (
        <Card>
          <View style={{ marginVertical: -14 }}>
            {!practice && !muted && rings?.on === false && <PersonLine first face={<Face id={avatarOf(me)} size={46} />} title="You" color={ink.bad} note="Notifications are off" end={<TextButton title="Turn on" label="Turn on the alarm on this phone" onPress={turnOn} />} />}
            {practice ? answered(f.people, f.me, practice.id).map(({ person: p, state }, i) => (
              <PersonLine key={p.id} first={!i} face={<Face id={avatarOf(p)} size={46} />} title={nameOf(p)} color={state === 'none' && !p.alarmsOff ? ink.bad : undefined}
                note={state === 'seen' || state === 'coming' ? 'Got it' : state === 'sent' ? 'Sent, not tapped yet' : 'Gets no alarm'} end={state === 'seen' || state === 'coming' ? <Ic path={PATHS.ok} color={c.accentText} width={2.4} /> : undefined} />
            )) : others.map((p, i) => {
              const { note, tone } = ringing(p);
              return <PersonLine key={p.id} first={!i && (muted || rings?.on !== false)} face={<Face id={avatarOf(p)} size={46} />} title={nameOf(p)} note={note} color={ink[tone]} end={dot(tone)} />;
            })}
          </View>
        </Card>
      )}
      {!practice && <Number number={me.number} onWriting={setWriting} />}
      {!practice && <Row title="Emergency numbers" note="Work without internet" onPress={() => router.push('/numbers')} end={<Chevron />} />}
    </Screen>
  );
}

function Number({ number, onWriting }: { number: string | null; onWriting: (on: boolean) => void }) {
  const { c } = useTheme();
  const { refresh } = useSession();
  const [text, setText] = useState<string | null>(null); // null: not being changed
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => onWriting(text !== null), [text !== null]);
  async function save() {
    const v = text!.trim() ? phoneNumber.safeParse(text) : { success: true as const, data: null };
    if (!v.success) return setError('Start with + and your country’s code, like +65.');
    setBusy(true); setError(null);
    try {
      await api('/me', { method: 'PATCH', body: { number: v.data } });
      await Promise.all([refresh(), family.refresh()]);
      setText(null);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  if (text === null) return (
    <Card>
      <View style={{ marginVertical: -14 }}>
        <PersonLine first title="Your phone number" note={number ?? 'Only your family sees it'} end={<TextButton title={number ? 'Change' : 'Add'} label={`${number ? 'Change' : 'Add'} your phone number`} onPress={() => { setError(null); setText(number ?? ''); }} />}
          face={<View style={{ width: 46, height: 46, borderRadius: 23, borderWidth: 1.5, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ic path={PATHS.call} color={c.ink} size={21} /></View>} />
      </View>
    </Card>
  );
  return (
    <Card>
      <Field label="Your phone number" value={text} onChangeText={setText} autoFocus placeholder="+65 9123 4567" keyboardType="phone-pad" inputMode="tel" autoComplete="tel" textContentType="telephoneNumber" maxLength={24} onSubmitEditing={() => void save()} />
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title="Cancel" onPress={() => setText(null)} />
        <Button grow={1.4} busy={busy} title={text.trim() || !number ? 'Save' : 'Remove it'} onPress={() => void save()} />
      </View>
    </Card>
  );
}
