import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Text, type TextInputInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { email as emailSchema, emailCode } from '@zia/shared';
import { api, HttpError } from '../src/api';
import { PRIVACY, TERMS } from '../src/links';
import { invited } from '../src/events/store';
import { enter, offer, question, says, type Asked } from '../src/passkeys/passkeys';
import { P } from '../src/paths';
import { useSession } from '../src/session';
import { useTheme } from '../src/theme';
import { Body, Button, ErrorText, Field, HomeMark, Screen, Title } from '../src/ui';

export default function SignIn() {
  const { signedIn } = useSession();
  const { to } = useLocalSearchParams<{ to?: string }>(); // delete: came from the website to delete the account
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null); // this phone and our server can do without the email
  useEffect(() => void question().then(setAsked), []);
  const codeRef = useRef<TextInputInstance>(null);

  async function send() {
    const v = emailSchema.safeParse(email);
    if (!v.success) return setError('Enter a valid email address.');
    setBusy(true); setError(null);
    try {
      await api('/auth/start', { body: { email: v.data } });
      setStep('code');
      setTimeout(() => codeRef.current?.focus(), 50);
    } catch (e) {
      setError(e instanceof HttpError ? e.message : 'Something went wrong.');
    } finally { setBusy(false); }
  }

  async function verify() {
    if (!emailCode.safeParse(code).success) return setError('Enter the 6-digit code.');
    setBusy(true); setError(null);
    try {
      const r = await api<{ token?: string }>('/auth/verify', { body: { email, code, device: Platform.OS } });
      await signedIn(r.token);
      router.replace(to === 'delete' ? '/account/delete' : invited.get() ? '/family/join' : (await offer()) ? '/touch' : '/map');
    } catch (e) {
      setError(e instanceof HttpError ? e.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  async function touch() {
    setBusy(true); setError(null);
    try {
      await signedIn(await enter(asked!));
      router.replace(to === 'delete' ? '/account/delete' : invited.get() ? '/family/join' : '/map');
    } catch (e) { setError(says(e)); setBusy(false); void question().then(setAsked); }
  }

  return (
    <Screen>
      <HomeMark />
      <Title>{step === 'email' ? 'Welcome home.' : 'Check your email.'}</Title>
      <Body mute>
        {step === 'email'
          ? 'Sign in or join with your email. We’ll send you a 6-digit code, no password needed.'
          : `We sent a code to ${email}. It works for 10 minutes.`}
      </Body>
      {step === 'email' ? (
        <>
          <Field label="Email" value={email} onChangeText={setEmail} autoFocus autoCapitalize="none" autoCorrect={false}
            keyboardType="email-address" autoComplete="email" textContentType="emailAddress" inputMode="email"
            placeholder="you@family.com" onSubmitEditing={send} returnKeyType="send" />
          <ErrorText>{error}</ErrorText>
          <Button title="Send my code" onPress={send} busy={busy} />
          {asked && <Button ghost icon={P.finger} title="Fingerprint or face" disabled={busy} onPress={() => void touch()} />}
          <Agree />
        </>
      ) : (
        <>
          <Field ref={codeRef} label="6-digit code" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad" inputMode="numeric" autoComplete="one-time-code" textContentType="oneTimeCode"
            maxLength={6} placeholder="000000" onSubmitEditing={verify} style={{ fontSize: 26, letterSpacing: 8 }} />
          <ErrorText>{error}</ErrorText>
          <Button title="Sign in" onPress={verify} busy={busy} disabled={code.length !== 6} />
          <Button ghost title="Use a different email" onPress={() => { setStep('email'); setCode(''); setError(null); }} />
        </>
      )}
    </Screen>
  );
}

function Agree() {
  const { c, fonts } = useTheme();
  const link = (says: string, to: string) => <Text accessibilityRole="link" onPress={() => void Linking.openURL(to)} style={{ color: c.accentText, fontFamily: fonts.bold }}>{says}</Text>;
  return <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, textAlign: 'center' }}>By going on you agree to our {link('terms', TERMS)} and the {link('privacy policy', PRIVACY)}.</Text>;
}
