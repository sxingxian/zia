import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import { POLL } from '@zia/shared';
import { useFamily } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { Above, Head, Lines, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { mayChat } from '../../../src/things/chat';
import { chat, useChat } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';
import { Button, Toggle } from '../../../src/ui';

type Item = { k: string; t: string };
const line = (): Item => ({ k: Crypto.randomUUID().slice(0, 8), t: '' });

export default function NewPoll() {
  const { c, fonts, radius } = useTheme();
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const f = useFamily(), all = useChat(id), keyboard = useKeyboard(), bottom = useSafeAreaInsets().bottom;
  const [ask, setAsk] = useState(''), [many, setMany] = useState(false), [items, setItems] = useState<Item[]>(() => [line(), line(), line()]);
  const rows = useRef(new Map<string, ComponentRef<typeof TextInput>>());
  const space = f.spaces.find((s) => s.id === id);
  if (!f.ready) return null;
  if (!space || !mayChat(space.role, all, f.me)) return <Redirect href="/chat" />;
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/chat'));
  const of = items.map((x) => ({ k: x.k, t: x.t.trim() })).filter((x) => x.t), same = new Set(of.map((x) => x.t.toLowerCase())).size < of.length;
  // there is always an empty one at the end
  const grown = (xs: Item[]) => (xs.length < POLL.least || (xs.at(-1)!.t && xs.length < POLL.most) ? [...xs, line()] : xs);
  const next = (i: number) => { const n = items[i]; if (n) rows.current.get(n.k)?.focus(); };
  const box = { minHeight: 54, color: c.ink, fontFamily: fonts.semibold, fontSize: 16, flex: 1, outlineStyle: 'none' } as object;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingBottom: keyboard }}>
      <Head title="New poll" note={space.name} onBack={back} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <TextInput value={ask} onChangeText={setAsk} maxLength={200} autoFocus placeholder="What do you want to ask?" placeholderTextColor={c.mute} accessibilityLabel="Your question" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => next(0)}
          style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 18, paddingVertical: 15, color: c.ink, fontFamily: fonts.bold, fontSize: 18, outlineColor: c.accent }} />
        <Above>Answers</Above>
        <Lines>{items.map((x, i) => (
          <View key={x.k} collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput ref={(r) => { if (r) rows.current.set(x.k, r); else rows.current.delete(x.k); }} value={x.t} onChangeText={(t) => setItems((xs) => grown(xs.map((y) => (y.k === x.k ? { ...y, t } : y))))} maxLength={POLL.each}
              placeholder={i < POLL.least ? `Answer ${i + 1}` : 'Add an answer'} placeholderTextColor={c.mute} accessibilityLabel={`Answer ${i + 1}`} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => next(i + 1)} style={box} />
            {!!x.t && <Round size={36} path={P.close} label={`Remove ${x.t}`} onPress={() => setItems((xs) => grown(xs.filter((y) => y.k !== x.k)))} />}
          </View>
        ))}</Lines>
        <Lines><View style={{ minHeight: 60, justifyContent: 'center' }}><Toggle label="More than one answer" value={many} onChange={setMany} /></View></Lines>
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: keyboard ? 10 : Math.max(bottom, 8) + 8, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Button title={same ? 'Two answers are the same' : 'Send'} disabled={!ask.trim() || of.length < POLL.least || same} onPress={() => { chat.ask(space.id, ask.trim(), { of, many }); back(); }} />
      </View>
    </View>
  );
}
