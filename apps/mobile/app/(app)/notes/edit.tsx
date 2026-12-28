import { useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NOTE, PAPERS, type Note } from '@zia/shared';
import { useOver } from '../../../src/events/store';
import { useFamily, useSpace } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { full, type Ink, type Put1 } from '../../../src/notes/notes';
import { Pad } from '../../../src/notes/Pad';
import { Box, INK, Paper, PAPER, PEN_NAMES, PENS } from '../../../src/notes/Paper';
import { notes, useNotes } from '../../../src/notes/store';
import { Head, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { mayChat } from '../../../src/things/chat';
import { useChat } from '../../../src/things/store';
import { Button } from '../../../src/ui';

const WAYS = [['ink', 'Draw', P.pen], ['text', 'Type', P.type], ['list', 'List', P.list]] as const;
type Item = { k: string; t: string };
const line = (): Item => ({ k: Crypto.randomUUID().slice(0, 8), t: '' });

export default function EditNote() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const f = useFamily(), space = useSpace(), all = useNotes(space?.id), chat = useChat(space?.id);
  const seen = useRef<Put1 | undefined>(undefined), over = useOver(space);
  seen.current ??= all.all.find((x) => x.id === id); // as it was when this screen opened: someone may change it or take it down now
  if (!f.ready || (id && !all.ready)) return null;
  if (!space || !mayChat(space.role, chat, f.me) || over || (id && !seen.current)) return <Redirect href="/notes" />;
  return <Write key={id ?? 'new'} space={space} id={id} old={seen.current} />;
}

function Write({ space, id, old: from }: { space: { id: string; name: string }; id?: string; old?: Put1 }) {
  const old = from?.note;
  const { c, fonts } = useTheme();
  const { width, height } = useWindowDimensions(), inset = useSafeAreaInsets(), keyboard = useKeyboard();
  const [way, setWay] = useState<(typeof WAYS)[number][0]>(old ? (old.ink ? 'ink' : old.list ? 'list' : 'text') : 'ink');
  const [paper, setPaper] = useState<Note['paper']>(old?.paper ?? 'yellow');
  const [pen, setPen] = useState(0);
  const [ink, setInk] = useState<Ink>(old?.ink ?? []);
  const [text, setText] = useState(old?.text ?? '');
  const [items, setItems] = useState<Item[]>(() => [...(old?.list ?? []), line()]);
  const rows = useRef(new Map<string, ComponentRef<typeof TextInput>>());
  const side = Math.min(width - 40, 480, Math.max(220, height - inset.top - Math.max(inset.bottom, 8) - 376)); // all of it on one screen, so that nothing scrolls under a finger that draws
  const list = items.map((x) => ({ k: x.k, t: x.t.trim() })).filter((x) => x.t);
  const note: Note | null = way === 'ink' ? (ink.length ? { paper, ink } : null) : way === 'text' ? (text.trim() ? { paper, text: text.trim() } : null) : list.length ? { paper, ...(text.trim() && { text: text.trim() }), list } : null;
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/notes'));
  function write(k: string, t: string) {
    setItems((xs) => { const next = xs.map((x) => (x.k === k ? { ...x, t } : x)); return next.at(-1)!.t && next.length < NOTE.items ? [...next, line()] : next; });
  }
  const after = (k: string) => { const i = items.findIndex((x) => x.k === k), next = items[i + 1]; if (next) rows.current.get(next.k)?.focus(); };
  const hand = { color: INK, fontFamily: fonts.hand, fontSize: 30, lineHeight: 37, padding: 0, outlineStyle: 'none' } as object;
  const dot = (on: boolean, fill: string, label: string, press: () => void) => (
    <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={press} style={{ width: 48, height: 48, borderRadius: 24, borderWidth: 2.5, borderColor: on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: fill, borderWidth: 1, borderColor: c.line }} />
    </Pressable>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingBottom: keyboard }}>
      <Head title={old ? 'Change note' : 'New note'} note={space.name} onBack={back} />
      <ScrollView scrollEnabled={way !== 'ink'} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 20, gap: 14, alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', width: '100%', maxWidth: 480, backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 26, padding: 3 }}>
          {WAYS.map(([k, name, icon]) => (
            <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: way === k }} onPress={() => { if (k === 'ink') Keyboard.dismiss(); setWay(k); }} style={{ flex: 1, height: 48, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: way === k ? `${c.accent}26` : 'transparent' }}>
              <Ic path={icon} color={way === k ? c.accentText : c.mute} size={18} /><Text style={{ color: way === k ? c.accentText : c.mute, fontFamily: fonts.bold, fontSize: 15 }}>{name}</Text>
            </Pressable>
          ))}
        </View>
        <Paper paper={paper} width={side} height={way === 'ink' ? side : undefined}>
          {way === 'ink' ? <Pad ink={ink} pen={pen} size={side} onInk={setInk} /> : (
            <View style={{ padding: 22, minHeight: side }}>
              <TextInput value={text} onChangeText={setText} multiline={way === 'text'} maxLength={way === 'text' ? 300 : 60} placeholder={way === 'text' ? 'Write something' : 'Title'} placeholderTextColor="#1B1D2873" accessibilityLabel={way === 'text' ? 'Your note' : 'Title'} style={[hand, way === 'text' ? { flex: 1, textAlignVertical: 'top' } : { marginBottom: 8 }]} />
              {way === 'list' && items.map((x, i) => (
                <View key={x.k} collapsable={false /* else Android rebuilds the line when its look changes, and the typing stops after one letter */} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, opacity: x.t ? 1 : 0.55 }}>
                  <Box on={false} size={23} />
                  <TextInput ref={(r) => { if (r) rows.current.set(x.k, r); else rows.current.delete(x.k); }} value={x.t} onChangeText={(t) => write(x.k, t)} onSubmitEditing={() => after(x.k)} submitBehavior="submit" returnKeyType="next" maxLength={60} placeholder={i ? 'One more' : 'First thing'} placeholderTextColor={INK} accessibilityLabel={`Line ${i + 1}`} style={[hand, { flex: 1, minWidth: 0 }]} />
                </View>
              ))}
            </View>
          )}
        </Paper>
        <View style={{ width: '100%', maxWidth: 480, gap: 8 }}>
          {way === 'ink' && <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>{PENS.map((x, i) => dot(pen === i, x, `${PEN_NAMES[i]} pen`, () => setPen(i)))}<Round size={48} path={P.undo} label="Undo" disabled={!ink.length} onPress={() => setInk(ink.slice(0, -1))} /></View>}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{PAPERS.map((x) => dot(paper === x, PAPER[x], `${x[0]!.toUpperCase()}${x.slice(1)} paper`, () => setPaper(x)))}</View>
          {way === 'ink' && full(ink) && <Text accessibilityLiveRegion="polite" style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 14, textAlign: 'center' }}>This paper is full.</Text>}
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: keyboard ? 10 : Math.max(inset.bottom, 8) + 8, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Button title={old ? 'Save' : 'Put it up'} disabled={!note} onPress={() => { if (id && from) notes.change(space.id, id, note!, { rev: from.rev, note: from.note }); else notes.add(space.id, Crypto.randomUUID(), note!); back(); }} />
      </View>
    </View>
  );
}
