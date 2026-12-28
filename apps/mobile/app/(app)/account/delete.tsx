import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View, type TextInputInstance } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { router } from 'expo-router';
import { emailCode, hasPlus } from '@zia/shared';
import { api, HttpError } from '../../../src/api';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { owned, type Heirs, type Owned } from '../../../src/family/leaving';
import { list, nameOf } from '../../../src/family/say';
import { family, useFamily } from '../../../src/family/store';
import { goodbye } from '../../../src/goodbye';
import { read } from '../../../src/plus/store';
import { useSession } from '../../../src/session';
import { useTheme } from '../../../src/theme';
import { Body, Button, Card, ErrorText, Field, Label, Screen, TextButton, Title } from '../../../src/ui';

const AGAIN = 59; // seconds until another code can be asked for
const ROLE = { guardian: 'Guardian', adult: 'Adult' } as Record<string, string>;

// What goes, who takes over each family you own, and a code by email. Nothing happens before the last step.
export default function DeleteAccount() {
  const { me, forget } = useSession();
  const f = useFamily();
  const [step, setStep] = useState(0); // 0: what goes; then one for each family to hand over; then the code
  const [heirs, setHeirs] = useState<Heirs>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plus, setPlus] = useState(false);
  useEffect(() => { void family.refresh(); void read().then((p) => setPlus((hasPlus(p) && p.renews) || p.state === 'pending' || p.state === 'unpaid'), () => undefined); }, []);
  if (!me || !f.ready) return f.error ? <Screen><ErrorText>Can’t reach Zia. Check your connection.</ErrorText></Screen> : null;

  const mine = owned(f.spaces, f.people, me.id);
  const ask = mine.filter((o) => o.others.length); // a family of one goes without a question
  const at = ask[step - 1];
  const back = () => { setError(null); if (step) setStep(step - 1); else if (router.canGoBack()) router.back(); else router.dismissTo('/map'); };

  async function go(what: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await what(); } catch (e) {
      setError(e instanceof HttpError ? e.message : 'Something went wrong.');
      if (e instanceof HttpError && e.code === 'heir_needed') { setHeirs({}); await family.refresh(); setStep(0); }
    } finally { setBusy(false); }
  }
  const send = () => api('/me/delete/code', { body: {} });
  const next = () => go(async () => { if (step >= ask.length) await send(); setStep(step + 1); });
  const finish = (code: string) => go(async () => {
    const families = Object.fromEntries(mine.map(({ space, others }) => [space.id, others.length ? heirs[space.id] : null]));
    await api('/me/delete', { body: { code, families } });
    goodbye.now = { heirs: ask.flatMap(({ space, others }) => { const p = others.find((o) => o.id === heirs[space.id]); return p ? [`${nameOf(p)} looks after ${space.name} now.`] : []; }) };
    await forget(); // and the last page comes up by itself (app/(app)/_layout.tsx)
  });

  if (at) return <Handover key={at.space.id} of={at} busy={busy} error={error} onBack={back} onChoose={(id) => { setHeirs({ ...heirs, [at.space.id]: id }); void next(); }} />;
  if (step) return <Code email={me.email} busy={busy} error={error} onAgain={() => go(async () => { await send(); })} onKeep={() => router.dismissTo('/map')} onDelete={(c) => void finish(c)} />;

  const alone = mine.filter((o) => !o.others.length).map((o) => o.space);
  const left = f.spaces.filter((s) => !alone.includes(s) && !s.ends).map((s) => s.name), events = f.spaces.filter((s) => s.ends && s.role === 'owner').map((s) => s.name);
  return (
    <Screen footer={<><Button ghost grow={1} title="Keep it" onPress={back} /><Button danger grow={1.3} busy={busy} title="Continue" onPress={() => void next()} /></>}>
      <Label>Your account</Label>
      <Title>Delete your account?</Title>
      <Body mute>This cannot be undone. It happens at once, on all your devices.</Body>
      <Card>
        <Goes first title="Your account">Email, name, phone number, marker, photo and fingerprint sign-in.</Goes>
        <Goes title="Your place">Your last place, and who looked at it. Sharing stops.</Goes>
        <Goes title="SOS">Your alerts, and how you answered others.</Goes>
        <Goes title="Your messages">Everything you wrote, every photo, video and file, for everyone. A backup in your Google Drive is yours to delete.</Goes>
        <Goes title="Your moments">Your photos and your hearts, for everyone.</Goes>
        <Goes title="Your notes">What you put on the fridge door. What you changed on others’ notes stays, without your name.</Goes>
        <Goes title="Your plans">Plans with others stay with them, without you.</Goes>
        <Goes title="Superior Niko">The link to it, if you made one.</Goes>
        {plus && <Goes title="Zia Plus">It ends here, but Google Play goes on taking the money. Please cancel it there too.</Goes>}
        {!!left.length && <Goes title={left.length > 1 ? 'Your families' : 'Your family'}>You leave {list(left)}. They see that you are gone.</Goes>}
        {!!events.length && <Goes title={events.length > 1 ? 'Your events' : 'Your event'}>{list(events)}, for everyone there.</Goes>}
        {!!alone.length && <Goes title={list(alone.map((s) => s.name))}>Nobody else is in {alone.length > 1 ? 'them, so they are' : 'it, so it is'} deleted too.</Goes>}
      </Card>
      <Body mute>We keep a security record of dates and actions. It has no name, email or place in it. Emergency copies at the companies that run our servers are gone after 30 days.</Body>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}

function Goes({ title, children, first }: { title: string; children: ReactNode; first?: boolean }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 12, borderTopWidth: first ? 0 : 1, borderColor: c.line, paddingTop: first ? 0 : 12 }}>
      <Svg width={20} height={20} viewBox="0 0 24 24"><Path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" stroke={c.dangerText} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{title}</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 }}>{children}</Text>
      </View>
    </View>
  );
}

function Handover({ of: { space, others, adults }, busy, error, onBack, onChoose }: { of: Owned; busy: boolean; error: string | null; onBack: () => void; onChoose: (id: string | null) => void }) {
  const { c, fonts } = useTheme();
  const [id, setId] = useState(adults[0]?.id);
  const [all, setAll] = useState(!adults.length); // the whole family goes
  const heir = adults.find((p) => p.id === id);
  const kids = others.filter((p) => !adults.includes(p));
  if (all || !heir) return (
    <Screen footer={<><Button ghost grow={1} title="Back" onPress={adults.length ? () => setAll(false) : onBack} /><Button danger grow={1.7} busy={busy} title="Delete the family" onPress={() => onChoose(null)} /></>}>
      <Label>Your account</Label>
      <Title>Delete {space.name} too?</Title>
      <Body mute>{adults.length ? 'The family is deleted for everyone in it' : 'No other adult is in this family, so nobody can take over. It is deleted for everyone in it'}: {list(others.map((p) => nameOf(p)))}. They keep their own accounts, and no longer see each other here.</Body>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
  return (
    <Screen footer={<><Button ghost grow={1} title="Back" onPress={onBack} /><Button grow={1.7} busy={busy} title={`Choose ${nameOf(heir)}`} onPress={() => onChoose(heir.id)} /></>}>
      <Label>Your account</Label>
      <Title>Who looks after {space.name}?</Title>
      <Body mute>You own this family. Choose who takes over, so that everyone else can stay.</Body>
      <Card>
        <View accessibilityRole="radiogroup">
          {adults.map((p, i) => (
            <Pressable key={p.id} accessibilityRole="radio" accessibilityLabel={`${nameOf(p)}, ${ROLE[p.role]}`} accessibilityState={{ checked: p.id === id }} onPress={() => setId(p.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderColor: c.line }}>
              <Face id={avatarOf(p)} size={44} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{nameOf(p)}</Text>
                <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{ROLE[p.role]}</Text>
              </View>
              <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: p.id === id ? c.accent : c.mute, alignItems: 'center', justifyContent: 'center' }}>
                {p.id === id && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.accent }} />}
              </View>
            </Pressable>
          ))}
        </View>
      </Card>
      {!!kids.length && <Body mute>{list(kids.map((p) => nameOf(p)))} {kids.length > 1 ? 'are children, so they' : 'is a child, so'} can’t take over.</Body>}
      <TextButton danger title="Delete the whole family instead" onPress={() => setAll(true)} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}

function Code({ email, busy, error, onAgain, onKeep, onDelete }: { email: string; busy: boolean; error: string | null; onAgain: () => Promise<void>; onKeep: () => void; onDelete: (code: string) => void }) {
  const { c, fonts } = useTheme();
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(AGAIN);
  const field = useRef<TextInputInstance>(null);
  useEffect(() => { field.current?.focus(); }, []);
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setWait(wait - 1), 1_000); return () => clearTimeout(t); }, [wait]);
  const good = emailCode.safeParse(code).success;
  return (
    <Screen footer={<><Button ghost grow={1} title="Keep it" onPress={onKeep} /><Button danger grow={1} busy={busy} disabled={!good} title="Delete" onPress={() => onDelete(code)} /></>}>
      <Label>Last step</Label>
      <Title>Is it really you?</Title>
      <Body mute>We sent 6 digits to <Text style={{ color: c.ink, fontFamily: fonts.bold }}>{email}</Text>, so nobody else who holds your phone can do this.</Body>
      <Field ref={field} label="6-digit code" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad" inputMode="numeric" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} placeholder="000000" style={{ fontSize: 26, letterSpacing: 8 }} />
      <ErrorText>{error}</ErrorText>
      {wait ? <Body mute>No email? Send it again in 0:{String(wait).padStart(2, '0')}</Body>
        : <TextButton title="Send it again" onPress={() => { setCode(''); setWait(AGAIN); void onAgain(); }} />}
    </Screen>
  );
}
