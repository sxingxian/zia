import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Platform, Pressable, Text, TextInput, View, type ListViewToken } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { MESSAGE_MAX, type Space } from '@zia/shared';
import { goneOn } from '../../../src/events/events';
import { useOver } from '../../../src/events/store';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { NoLine } from '../../../src/family/NoLine';
import { nameOf, people as howMany } from '../../../src/family/say';
import { useFamily, useLate, useSpace } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { AddPhoto } from '../../../src/moments/AddPhoto';
import { chooseForChat } from '../../../src/moments/store';
import { PaperSheet, SendPaper } from '../../../src/papers/Paper';
import { choosePaper, tap, type Chosen } from '../../../src/papers/store';
import type { Paper, Why } from '../../../src/papers/papers';
import { Banner, Head, Line, Lines, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Bubble, Day, Note, type Who } from '../../../src/things/Bubble';
import { dayName, inShort, lines, mayChat, meant, seenBy, type Line as Row, type Message } from '../../../src/things/chat';
import { GiveChat } from '../../../src/things/GiveChat';
import { useMention } from '../../../src/things/Mention';
import { MessageMenu } from '../../../src/things/MessageMenu';
import { PollSheet } from '../../../src/things/Poll';
import { SafeFirst, useSafe } from '../../../src/things/SafeFirst';
import { lock } from '../../../src/things/lock';
import { chat, things, useChat } from '../../../src/things/store';
import { LATER } from '../../../src/things/things';
import { useBar } from '../../../src/TabBar';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { Body } from '../../../src/ui';
import { play, touch } from '../../../src/videos/Film';
import { again, spaceOf, stop, take, useMaking } from '../../../src/videos/store';

export default function ChatTab() {
  const { c } = useTheme();
  const space = useSpace(), f = useFamily(), all = useChat(space?.id), safe = useSafe(f.me);
  if (!space) return <Page title="Chat"><View style={{ padding: 20, gap: 14 }}><NoLine /></View></Page>;
  const people = f.people[space.id] ?? [], me = people.find((p) => p.id === f.me);
  const may = mayChat(space.role, all, f.me);
  if (!lock) return (
    <Page title="Chat" note={space.name}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 20, fontFamily: 'PlusJakartaSans_700Bold', textAlign: 'center' }}>The chat is on your phone</Text>
        <Body mute>It is locked, so that only phones of the family can open it.</Body>
      </View>
    </Page>
  );
  if (!may) return (
    <Page title="Chat" note={space.name}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 20, fontFamily: 'PlusJakartaSans_700Bold', textAlign: 'center' }}>{all.ready ? 'The chat is off for you' : 'One moment'}</Text>
        {all.ready && <Body mute>{space.ends ? 'At an event, children only see the map.' : 'A guardian can turn it on.'}</Body>}
      </View>
    </Page>
  );
  if (space.role === 'child' && safe.read === false) return <SafeFirst me={me} onDone={safe.done} />;
  return <Talk key={space.id} in={space} />;
}

function Page({ title, note, end, children }: { title: string; note?: string; end?: React.ReactNode; children: React.ReactNode }) {
  const { c } = useTheme();
  return <View style={{ flex: 1, backgroundColor: c.bg }}><Head title={title} note={note} end={end} />{children}</View>;
}

const SEEN = { itemVisiblePercentThreshold: 60 };
const drafts = new Map<string, string>(); // what was being written, while Zia is open

function Talk({ in: { id: space, name, ...of } }: { in: Space }) {
  const { c, fonts } = useTheme(), bar = useBar();
  const f = useFamily(), all = useChat(space), keyboard = useKeyboard(), front = useIsFocused();
  const members = f.people[space] ?? [];
  const [text, setText] = useState(() => drafts.get(space) ?? '');
  const [re, setRe] = useState<Message | null>(null);
  const [held, setHeld] = useState<Message | null>(null);
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState<(Chosen & { why: Why | null }) | null>(null), [paper, setPaper] = useState<string | null>(null), [votes, setVotes] = useState<string | null>(null);
  const look = useCallback((m: Message) => { if (m.plan) router.push(`/plans/${m.plan.id}?space=${space}&day=${m.plan.day}`); else if (m.poll) setVotes(m.id); else if (m.video && !m.pic?.print) stop(m.id); else if (m.video && !touch(space, m)) return; else if (!m.file) router.push(`/chat/photo?space=${space}&id=${m.id}`); else if (tap(space, m as Paper)) setPaper(m.id); }, [space]);
  const plus = !!f.spaces.find((s) => s.id === space)?.plus, asked = all.messages.find((m) => m.id === votes), shown = all.messages.find((m) => m.id === paper && m.file) as Paper | undefined;
  const chooseFile = () => { setAdding(false); setSending(null); void choosePaper(plus).then((c) => c && setSending(c), () => undefined); };
  const list = useRef<FlatList>(null);
  const who = useCallback((id: string): Who => { const p = members.find((m) => m.id === id); return { id, name: p ? nameOf(p) : 'Someone who left', avatar: p?.avatar ?? null }; }, [members]);
  const making = useMaking(), shownAll = useMemo(() => { const own = making.filter((m) => spaceOf(m.id) === space && !all.messages.some((x) => x.id === m.id)); return own.length ? [...all.messages, ...own] : all.messages; }, [all.messages, making, space]);
  const rows = useMemo(() => lines(shownAll, f.me, all.moved).reverse(), [shownAll, all.moved, f.me]);
  const rowsNow = useRef(rows), far = useRef<(() => void) | null>(null);
  rowsNow.current = rows;
  const others = useMemo(() => members.filter((p) => p.id !== f.me && (p.role !== 'child' || all.children[p.id])).map((p) => p.id), [members, all.children, f.me]);

  // everything on the screen counts as seen while someone looks at it
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => { const s = AppState.addEventListener('change', (a) => setActive(a === 'active')); return () => s.remove(); }, []);
  const newest = all.messages.reduce((n, m) => (m.rev !== LATER && m.rev > n ? m.rev : n), 0);
  useEffect(() => { if (front && active && all.unread && newest > (all.seen[f.me ?? ''] ?? 0)) chat.seen(space, newest); }, [front, active, newest, all.unread]);

  const late = useLate(space), over = useOver({ id: space, name, ...of });
  const [mine, setMine] = useState<string | null>(null), [give, setGive] = useState<{ phone: string; whose: string } | null>(null);
  useEffect(() => { void things.myPhone().then(setMine, () => undefined); }, []);
  const newPhone = (by: string, phone: string) => {
    const own = by === f.me, can = !!mine && phone !== mine && !all.lacks && all.phones.includes(phone);
    return <Note {...(can && { does: 'Send the chat to it', onPress: () => setGive({ phone, whose: own ? 'your new phone' : `${who(by).name}’s new phone` }) })}>{own ? 'You use a new phone' : `${who(by).name} uses a new phone`}</Note>;
  };

  // whatever one sends, from here or from another screen: down to it, once the chat is back in front
  const own = shownAll.findLast((m) => m.by === f.me), down = useRef(own);
  useEffect(() => {
    if (!front || own?.id === down.current?.id) return;
    if (own && own.at >= (down.current?.at ?? 0)) { toEnd.current = true; setTimeout(() => { toEnd.current = true; goDown(); }, 150); } // twice: a size may have been told just before
    down.current = own;
  }, [own, front]);
  // only once it is laid out: Android keeps the place of what was on the screen when a message is added, which stops a scroll that began before
  const toEnd = useRef(false), goDown = () => { if (toEnd.current) list.current?.scrollToOffset({ offset: 0, animated: false }); toEnd.current = false; };

  const write = (v: string) => { setText(v); drafts.set(space, v); };
  const mention = useMention(space, text, write), focus = useRef(mention.focus);
  focus.current = mention.focus;
  const answer = useCallback((m: Message) => { setRe(m); setTimeout(() => focus.current(), 200); }, []); // once it is back, or the menu is gone

  // mentions of this person that came since they last looked, until each was on the screen
  const from = useRef<number | null>(null), [met, setMet] = useState<ReadonlySet<string>>(new Set());
  if (from.current === null && all.ready) from.current = all.seen[f.me ?? ''] ?? 0;
  const missed = from.current === null ? undefined : all.messages.find((m) => meant(m) && m.rev > from.current! && !met.has(m.id));
  const onSeen = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const now = viewableItems.flatMap((v) => { const l = v.item as Row; return 'm' in l && meant(l.m) ? [l.m.id] : []; });
    setMet((was) => (now.every((id) => was.has(id)) ? was : new Set([...was, ...now])));
  }, []);
  const jump = (id: string, tries = 3) => {
    const index = rowsNow.current.findIndex((l) => 'm' in l && l.m.id === id);
    if (index < 0) return;
    far.current = tries ? () => jump(id, tries - 1) : null;
    list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: tries === 3 });
  };
  function send() {
    const said = text.trim();
    if (!said) return;
    chat.write(space, said, re?.id);
    write(''); setRe(null);
  }
  const last = all.last;
  const day = Date.now();

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingBottom: keyboard || bar }}>
      <Head title="Chat" note={`${name}, ${howMany(members.length)}`} end={<><Round path={P.sticky} label="Fridge door" size={48} onPress={() => router.push('/notes')} /><Round path={P.tune} label="Chat settings" size={48} onPress={() => router.push(`/chat/settings?space=${space}`)} /></>} />
      {late && <View style={{ paddingHorizontal: 16, paddingBottom: 6, width: '100%', maxWidth: 560, alignSelf: 'center' }}><Banner icon={P.off}>No internet. Messages go out by themselves when it is back.</Banner></View>}
      {all.lacks && !of.ends && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 6, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          <Lines><Line icon={P.get} title="Bring your earlier chats" note="From your old phone, the family or a backup" onPress={() => router.push(`/chat/bring?space=${space}`)} end={<Round path={P.close} label="Not now" onPress={() => things.enough(space)} />} /></Lines>
        </View>
      )}
      {!shownAll.length ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 }}>
          {all.ready && <><Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 20 }}>Say hello</Text><Body mute>Only {name} can read here.</Body></>}
        </View>
      ) : (
        <FlatList ref={list} inverted data={rows} keyExtractor={(l) => ('day' in l ? l.day : 'note' in l ? l.note : l.m.id)} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 8, width: '100%', maxWidth: 560, alignSelf: 'center' }} onEndReached={() => chat.older(space)} onEndReachedThreshold={1}
          onViewableItemsChanged={onSeen} viewabilityConfig={SEEN} onContentSizeChange={goDown} onScrollToIndexFailed={({ index, averageItemLength }) => { list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false }); setTimeout(() => far.current?.(), 80); }}
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
          renderItem={({ item }) => ('day' in item ? <Day name={dayName(item.day, day)} />
            : 'note' in item ? item.shut ? <Note>{`${item.shut === 1 ? 'A message' : `${item.shut} messages`} from before this phone was in the chat`}</Note> : newPhone(item.by!, item.phone!)
            : <Bubble space={space} line={item} mine={item.m.by === f.me} who={who} seen={item.m === last && item.m.by === f.me && item.m.state === 'sent' ? seenBy(item.m, all, others).length : 0} of={others.length} onHold={setHeld} onReply={over ? undefined : answer} onAgain={() => (item.m.video && !item.m.pic?.print ? again(item.m.id) : chat.again(space, item.m.id))} onOpen={look} />)} />
      )}
      {over ? <View style={{ padding: 16, alignItems: 'center' }}><Body mute>{`The event is over. All of it is deleted on ${goneOn({ id: space, name, ...of })}.`}</Body></View> : <View style={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10, gap: 8, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {missed && !mention.list && (
          <View pointerEvents="box-none" style={{ position: 'absolute', right: 16, bottom: '100%', marginBottom: 4 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${who(missed.by).name} mentioned you. Go to the message`} onPress={() => jump(missed.id)}
              style={({ pressed }) => ({ height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 7, paddingRight: 14, borderRadius: 22, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, boxShadow: '0 4px 16px rgba(12,13,22,0.16)', transform: [{ scale: pressed ? 0.97 : 1 }] })}>
              <Face id={avatarOf(who(missed.by))} size={30} />
              <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, maxWidth: 220 }}>{who(missed.by).name} mentioned you</Text>
              <Ic path={P.next} color={c.accentText} size={18} width={2.4} />
            </Pressable>
          </View>
        )}
        {mention.list}
        {re && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderLeftWidth: 3, borderColor: c.accent, paddingLeft: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 13 }}>{re.by === f.me ? 'You' : who(re.by).name}</Text>
              <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>{inShort(re)}</Text>
            </View>
            <Round path={P.close} label="Do not answer this message" onPress={() => setRe(null)} />
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <Round size={48} path={P.plus} label="Send a photo, a file or a poll" onPress={() => setAdding(true)} />
          <TextInput {...mention.box} value={text} onChangeText={write} multiline maxLength={MESSAGE_MAX} placeholder="Message" placeholderTextColor={c.mute} accessibilityLabel={`Message to ${name}`}
            onKeyPress={(e) => { const k = e.nativeEvent as { key: string; shiftKey?: boolean }; if (Platform.OS === 'web' && k.key === 'Enter' && !k.shiftKey) { e.preventDefault(); send(); } }}
            {...(Platform.OS === 'web' && { rows: Math.min(5, text.split('\n').length) })}
            style={{ flex: 1, minHeight: 48, maxHeight: 132, backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 24, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12, color: c.ink, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, outlineColor: c.accent }} />
          {text.trim() ? <Round main size={48} path={P.up} label="Send" onPress={send} /> : <Round size={48} path={P.round} label="Record a video note" onPress={() => { play(null); router.push(`/chat/round?space=${space}${re ? `&re=${re.id}` : ''}`); setRe(null); }} />}
        </View>
      </View>}
      {adding && <AddPhoto title={`Send to ${name}`} onFile={chooseFile} onPoll={() => { setAdding(false); router.push(`/chat/poll?space=${space}`); }} room={plus ? 'Up to 100 MB' : 'Up to 20 MB'} choose={(from) => chooseForChat(space, from, (uri) => take(space, uri))} onVideo={() => { router.push(`/chat/film${re ? `?re=${re.id}` : ''}`); setRe(null); }} onDone={() => { router.push(`/chat/send${re ? `?re=${re.id}` : ''}`); setRe(null); }} onClose={() => setAdding(false)} />}
      {sending && <SendPaper key={sending.uri} space={space} name={name} c={sending} plus={plus} own={f.spaces.find((s) => s.id === space)?.role === 'owner'} re={re?.id} onOther={chooseFile} onPhoto={() => { setSending(null); setAdding(true); }} onSent={() => { setSending(null); setRe(null); }} onClose={() => setSending(null)} />}
      {shown && <PaperSheet space={space} m={shown} mine={shown.by === f.me} from={shown.by === f.me ? 'you' : who(shown.by).name} onClose={() => setPaper(null)} />}
      {asked?.poll && <PollSheet space={space} m={asked} p={asked.poll} me={f.me} who={who} onClose={() => setVotes(null)} />}
      {give && <GiveChat space={space} {...give} onClose={() => setGive(null)} />}
      {held && <MessageMenu space={space} m={all.messages.find((x) => x.id === held.id) ?? held} all={all} who={who} others={others} onReply={() => { setHeld(null); answer(held); }} onClose={() => setHeld(null)} />}
    </View>
  );
}
