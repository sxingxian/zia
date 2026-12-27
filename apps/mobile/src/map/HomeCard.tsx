// The card at the bottom of the Home screen: what is new or comes next, and everyone one tap away
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Space } from '@zia/shared';
import { endsSays } from '../events/events';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { byBus, clock, isHome, nameOf, paused } from '../family/say';
import { guards } from '../family/store';
import { inShort, mayChat } from '../things/chat';
import { Faces } from '../plans/PlanRow';
import { nextOf, soon } from '../plans/plans';
import { here, usePlans } from '../plans/store';
import { Ic } from '../sos/parts';
import { P } from '../paths';
import { useChat } from '../things/store';
import { useTheme } from '../theme';
import { TextButton } from '../ui';

const SHOWN = 4, DAY = 86_400_000;

export function HomeCard({ space, people, me, now, says, onPick }: { space: Space; people: Person[]; me: string | null; now: number; says: (id: string) => string; onPick: (id: string) => void }) {
  const { c, fonts, radius } = useTheme();
  const all = useChat(space.id);
  const others = people.filter((p) => p.id !== me);
  const last = mayChat(space.role, all, me) && all.last && now - all.last.at < DAY ? all.last : null;
  // a message that nobody read yet, else what comes next, else the last message
  const plans = usePlans(space.id), zone = here(), next = useMemo(() => nextOf(plans, now, DAY, zone), [plans, now, zone]);
  const plan = last && all.unread ? null : next;
  const by = last && people.find((p) => p.id === last.by);
  const home = space.home ? people.filter((p) => !paused(p, now) && isHome(p, space.home)).length : null;
  const rider = others.find((p) => p.ride && !p.ride.done), quiet = others.find((p) => paused(p, now));
  const note = space.ends ? endsSays(space, now) : rider ? `${nameOf(rider)} is on ${byBus(rider.ride!.no)}` : quiet ? `${nameOf(quiet)} paused` : 'Tap a face to go there';
  const strong = { color: c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 21 } as const;
  const small = { color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 } as const;
  return (
    <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      {plan && (
        <Pressable accessibilityRole="button" onPress={() => router.push(`/plans/${plan.plan}?space=${space.id}&day=${plan.day}`)} accessibilityHint="Opens this plan"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: `${c.accent}26`, alignItems: 'center', justifyContent: 'center' }}><Ic path={P.day} color={c.accentText} size={20} /></View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={strong}>{plan.p.title}{plan.p.from ? `, ${clock(plan.start)}` : ''}</Text>
            <Text numberOfLines={1} style={small}>{!plan.p.from ? 'Today' : soon(plan.start - now)}{plan.p.place ? `, ${plan.p.place}` : ''}</Text>
          </View>
          <Faces who={plan.p.who} people={people} />
        </Pressable>
      )}
      {last && !plan && (
        <Pressable accessibilityRole="button" accessibilityLabel={`${last.by === me ? 'You' : by ? nameOf(by) : 'Message'}, ${clock(last.at)}: ${inShort(last)}. Open the chat`} onPress={() => router.navigate('/chat')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
          <Face id={avatarOf(by ?? { id: last.by, avatar: null })} size={40} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={strong}>{last.by === me ? 'You' : by ? nameOf(by) : 'Someone'}, {clock(last.at)}</Text>
            <Text numberOfLines={1} style={small}>{inShort(last)}</Text>
          </View>
          {last.by !== me && <Text style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 15 }}>Reply</Text>}
        </Pressable>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64 }}>
        <Pressable accessibilityRole="button" accessibilityHint="Opens the family" onPress={() => router.navigate('/family')} style={({ pressed }) => ({ flex: 1, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
          <Text numberOfLines={1} style={strong}>{!others.length ? 'Just you so far' : home === null ? `${people.length} people` : space.ends ? (home === people.length ? 'Everyone is there' : `${home} of ${people.length} ${home === 1 ? 'is' : 'are'} there`) : home === people.length ? 'Everyone is at home' : `${home} of ${people.length} at home`}</Text>
          <Text numberOfLines={1} style={small}>{others.length || space.ends ? note : 'Your family comes next'}</Text>
        </Pressable>
        {others.length ? (
          <View style={{ flexDirection: 'row' }}>
            {others.slice(0, SHOWN).map((p, i) => (
              <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${nameOf(p)}, ${says(p.id)}`} onPress={() => onPick(p.id)} hitSlop={{ top: 6, bottom: 6 }}
                style={({ pressed }) => ({ marginLeft: i ? -6 : 0, padding: 2, borderRadius: 24, backgroundColor: c.card, opacity: p.place || p.sos ? 1 : 0.6, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
                <Face id={avatarOf(p)} size={42} />
              </Pressable>
            ))}
            {others.length > SHOWN && <Pressable accessibilityRole="button" accessibilityLabel={`${others.length - SHOWN} more people`} onPress={() => router.navigate('/family')} style={{ marginLeft: -6, width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: c.card, backgroundColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Text style={{ ...strong, fontSize: 14 }}>+{others.length - SHOWN}</Text></Pressable>}
          </View>
        ) : guards(space.role) && <TextButton title="Invite" label="Invite someone" onPress={() => router.push(space.ends ? `/events/code?space=${space.id}` : `/family/invite?space=${space.id}`)} />}
      </View>
    </View>
  );
}
