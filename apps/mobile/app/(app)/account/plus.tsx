import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PLUS, type Plus } from '@zia/shared';
import { HttpError } from '../../../src/api';
import { Face } from '../../../src/family/Face';
import { people } from '../../../src/family/say';
import { Mark } from '../../../src/family/Spaces';
import { family, useFamily } from '../../../src/family/store';
import { PRIVACY, TERMS } from '../../../src/links';
import { Head, Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { dayOf, look } from '../../../src/plus/plus';
import { shop } from '../../../src/plus/shop';
import { buy, read, restore } from '../../../src/plus/store';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { Body, Button, ErrorText, TextButton, Tick, Title } from '../../../src/ui';

// More than one space of one's own. The price and the end are always Google's own words, never ours.
export default function ZiaPlus() {
  const { c, fonts, radius } = useTheme();
  const { spaces } = useFamily();
  const [plus, setPlus] = useState<Plus | null>(null);
  const [price, setPrice] = useState<{ price: string; offer: string } | null>(); // null: the store sells it to nobody here
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useSafeAreaInsets().bottom, tall = useWindowDimensions().height > 640;

  const load = useCallback(() => read().then((p) => { setPlus(p); setError(null); }, (e: unknown) => setError(e instanceof HttpError ? e.message : 'Something went wrong.')), []);
  useEffect(() => {
    void load();
    const ear = AppState.addEventListener('change', (s) => { if (s === 'active') void load(); }); // back from Google Play
    return () => ear.remove();
  }, [load]);
  const own = spaces.filter((s) => s.role === 'owner' && !s.ends), keep = Math.max(0, ...own.map((s) => s.keep ?? 0));
  const at = plus && look(plus, Date.now(), keep), offers = at?.at === 'offer' || at?.at === 'ended', sells = !!plus?.ready && shop.here;
  useEffect(() => { if (offers && sells) shop.price().then(setPrice, () => setPrice(null)); }, [offers, sells]);

  async function go(what: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await what(); } catch (e) { setError(e instanceof HttpError ? e.message : 'Google Play did not answer. Please try again.'); } finally { setBusy(false); }
  }
  const got = (p: Plus | null) => { if (p) { setPlus(p); void family.refresh(); } return p; }; // what the spaces may do has changed too
  const manage = () => void go(async () => { await shop.manage(); await load(); });
  const ink = at?.at === 'unpaid' ? c.glowText : c.accentText;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title="Zia Plus" onBack={() => (router.canGoBack() ? router.back() : router.dismissTo('/map'))} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24, gap: 18, width: '100%', maxWidth: 488, alignSelf: 'center' }}>
        {at?.at === 'offer' && <>
          {tall && <Rooms />}
          <Title>More room for your family</Title>
          <Lines>
            <Line icon={P.plus} title={`Up to ${PLUS.most} spaces`} note="Grandparents, the other house" />
            <Line icon={P.full} title="Sharper photos" note="And 5 GB for moments, instead of 1 GB" />
            <Line icon={P.clock} title="Chat kept for 2 years" note="Instead of 6 months" />
          </Lines>
        </>}
        {at && at.at !== 'offer' && <>
          <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: 14, backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, padding: 18 }}>
            {at.at === 'on' ? <Tick color={ink} size={24} /> : <Ic path={at.at === 'unpaid' ? P.bell : P.clock} color={ink} size={24} />}
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17, lineHeight: 23 }}>{at.title}</Text>
              <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 }}>{at.note}</Text>
            </View>
          </View>
          {at.at === 'ended' && <Lines>
            <Line icon={P.clock} title={`From ${dayOf(keep)}`} note="Chat older than 6 months is deleted" />
            <Line icon={P.full} title="New photos are smaller now" note="Your moments stay as they are" />
            <Line icon={P.plus} title="Your spaces stay" note="You just can’t start new ones" />
          </Lines>}
          {!!own.length && at.at !== 'ended' && <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 4, marginBottom: -8 }}>
              <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>Your own spaces</Text>
              <Text style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 15 }}>{own.length} of {PLUS.most}</Text>
            </View>
            <Lines>{own.map((s) => <Line key={s.id} face={<Mark space={s} />} title={s.name} note={people(s.members)} />)}</Lines>
          </>}
        </>}
      </ScrollView>
      <View style={{ paddingHorizontal: 24, paddingTop: 10, paddingBottom: bottom + 18, gap: 10, width: '100%', maxWidth: 488, alignSelf: 'center' }}>
        <ErrorText>{error}</ErrorText>
        {!plus && error && <Button title="Try again" onPress={() => void load()} />}
        {offers && (!sells || price === null ? <Quiet>{shop.here ? 'Zia Plus can’t be bought right now.' : 'You can get Zia Plus in the Zia app on an Android phone.'}</Quiet> : <>
          <Text accessibilityLiveRegion="polite" style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 21, lineHeight: 27, textAlign: 'center' }}>{price?.price ?? ' '}</Text>
          <Button title={at?.at === 'ended' ? 'Get it again' : 'Get Zia Plus'} busy={busy} disabled={!price} onPress={() => void go(async () => { got(await buy(price!.offer, plus!.account)); })} />
          <Quiet>For the spaces you own and everyone in them. Renews by itself until you cancel in Google Play. The map, chat and SOS are always free.</Quiet>
        </>)}
        {at?.at === 'on' && own.length < PLUS.most && <Button title="Start another space" onPress={() => router.push('/family/new')} />}
        {(at?.at === 'on' || at?.at === 'ending' || at?.at === 'unpaid') && <Button ghost={at.at === 'on'} busy={busy} title={at.at === 'on' ? 'Manage in Google Play' : at.at === 'ending' ? 'Keep it, in Google Play' : 'Fix it in Google Play'} onPress={manage} />}
        {offers && <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 22, marginBottom: -10 }}>
          {sells && <TextButton title="I have it already" onPress={() => void go(async () => { if (!got(await restore())) setError('The Google account on this phone has no Zia Plus.'); })} />}
          <TextButton title="Terms" onPress={() => void Linking.openURL(TERMS)} />
          <TextButton title="Privacy" onPress={() => void Linking.openURL(PRIVACY)} />
        </View>}
      </View>
    </View>
  );
}

function Quiet({ children }: { children: string }) {
  const { c, fonts } = useTheme();
  return <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{children}</Text>;
}

// Three families, each in a room of its own
const ROOMS = [['#F6A9C9', { left: '4%' }, 6, -4, ['bunny', 'cat', 'fox']], ['#A9C8F5', { right: 0 }, 58, 5, ['owl', 'bear']], ['#9FDDB0', { left: '15%' }, 108, 3, ['fox', 'owl', 'bunny']]] as const;
function Rooms() {
  return (
    <View aria-hidden style={{ height: 204, width: '100%', maxWidth: 360, alignSelf: 'center' }}>
      {ROOMS.map(([colour, x, top, turn, pals]) => (
        <View key={colour} style={{ position: 'absolute', ...x, top, flexDirection: 'row', backgroundColor: colour, borderRadius: 28, paddingVertical: 16, paddingHorizontal: 22, transform: [{ rotate: `${turn}deg` }], boxShadow: '0 10px 24px rgba(20,16,8,0.14)' }}>
          {pals.map((p, i) => <View key={p} style={{ marginLeft: i ? -12 : 0, borderRadius: 30, borderWidth: 3, borderColor: colour }}><Face id={`pal:${p}`} size={48} /></View>)}
        </View>
      ))}
    </View>
  );
}
