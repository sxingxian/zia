import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { dayAt, plusDays } from '@zia/shared';
import { useOver } from '../../../src/events/store';
import { NoLine } from '../../../src/family/NoLine';
import { useFamily, useLate, useNow, useSpace } from '../../../src/family/store';
import { Above, Banner, Head, HEAD, Lines, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Days } from '../../../src/plans/Days';
import { canBring } from '../../../src/plans/phone';
import { PlanRow } from '../../../src/plans/PlanRow';
import { byDay, dayNamed, dayOnly, monthName, monthOf, weekOf } from '../../../src/plans/plans';
import { here, usePlans } from '../../../src/plans/store';
import { useBar } from '../../../src/TabBar';
import { useTheme } from '../../../src/theme';
import { Body, Button, TextButton } from '../../../src/ui';

const AHEAD = 30, FAR = 400, MOST = 20; // days to look ahead, further if nothing comes in them, and plans to show

export default function PlansTab() {
  const { c } = useTheme(), bar = useBar();
  const space = useSpace(), f = useFamily(), plans = usePlans(space?.id), late = useLate(space?.id), over = useOver(space);
  const { day: asked, n } = useLocalSearchParams<{ day?: string; n?: string }>();
  const zone = here(), today = dayAt(useNow(), zone);
  const [chosen, setChosen] = useState(today), [at, setAt] = useState(today), [open, setOpen] = useState(false);
  const page = useRef<ScrollViewInstance>(null);
  useEffect(() => { setChosen(today); setAt(today); }, [today]);
  useEffect(() => { if (asked) { setChosen(asked); setAt(asked); page.current?.scrollTo({ y: 0, animated: false }); } }, [asked, n]);
  const shown = useMemo(() => { const d = open ? monthOf(at) : weekOf(at); return byDay(plans, d[0]!, d.at(-1)!, zone); }, [plans, at, open, zone]);
  const days = useMemo(() => {
    if (open) return [[chosen, byDay(plans, chosen, chosen, zone).get(chosen) ?? []] as const];
    let left = MOST, all = byDay(plans, chosen, plusDays(chosen, AHEAD), zone);
    if (!all.size) all = byDay(plans, chosen, plusDays(chosen, FAR), zone);
    return [...all].filter(([, l]) => { const go = left > 0; left -= l.length; return go; });
  }, [plans, chosen, open, zone]);
  if (!space) return <View style={{ flex: 1, backgroundColor: c.bg }}><Head title="Plans" /><View style={{ padding: 20, gap: 14 }}><NoLine /></View></View>;
  const people = f.people[space.id] ?? [];
  const add = () => router.push(`/plans/edit?space=${space.id}&day=${chosen < today ? today : chosen}`);
  const empty = !days.some(([, l]) => l.length);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title={monthName(at, today)} note={space.name} onTitle={() => { setAt(chosen); setOpen(!open); }} up={open} label={`${monthName(at, today)}. ${open ? 'Show the week' : 'Show the month'}`} end={!over && <Round main size={HEAD} path={P.plus} label="New plan" onPress={add} />} />
      <ScrollView ref={page} contentContainerStyle={{ paddingBottom: bar + 10, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={{ paddingHorizontal: 12 }}><Days at={at} chosen={chosen} today={today} open={open} count={(d) => shown.get(d)?.length ?? 0} onChoose={(d) => { setChosen(d); setAt(d); }} onTurn={(d) => { const to = open && d.slice(0, 7) === today.slice(0, 7) ? today : d; setAt(to); setChosen(to); }} /></View>
        <View style={{ paddingHorizontal: 20, paddingTop: 12, gap: 14 }}>
          {late && <Banner icon={P.off}>No internet. New plans go out by themselves when it is back.</Banner>}
          {days.map(([d, l]) => !!l.length && (
            <View key={d} style={{ gap: 12 }}>
              <Above>{dayNamed(d, today)}</Above>
              <Lines>{l.map((e) => <PlanRow key={`${e.plan}${e.day}`} e={e} day={d} zone={zone} people={people} me={f.me} onPress={() => router.push(`/plans/${e.plan}?space=${space.id}&day=${e.day}`)} />)}</Lines>
            </View>
          ))}
          {empty && plans.ready && (
            <View style={{ alignItems: 'center', gap: 14, paddingVertical: 36 }}>
              <Body mute>{open ? chosen === today ? 'Nothing today' : `Nothing on ${dayOnly(chosen, today)}` : 'Nothing planned yet'}</Body>
              {!over && <Button small ghost title="  Add a plan  " onPress={add} />}
              {!over && canBring && !plans.all.size && <TextButton title="Choose from this phone’s calendar" onPress={() => router.push(`/plans/bring?space=${space.id}`)} />}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
