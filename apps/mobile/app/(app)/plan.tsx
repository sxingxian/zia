// Where a shortcut, an automation or another app leads (src/plans/link.ts): a new plan, filled in. It saves nothing by itself.
import { useState } from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { isOver } from '../../src/events/events';
import { useFamily } from '../../src/family/store';
import { Line, Lines, Place } from '../../src/parts';
import { P } from '../../src/paths';
import { saidIn } from '../../src/plans/link';
import { Chevron } from '../../src/ui';

export default function FromOutside() {
  const said = saidIn(useLocalSearchParams()), f = useFamily();
  const [chosen, setChosen] = useState<string>();
  if (!f.ready) return null;
  const spaces = f.spaces.filter((s) => !isOver(s, Date.now()) && !(s.ends && s.role === 'child')), space = chosen ?? (spaces.length === 1 ? spaces[0]!.id : null);
  if (!spaces.length) return <Redirect href="/plans" />;
  if (space) return <Redirect href={{ pathname: '/plans/edit', params: { ...said, space, outside: '1' } }} />;
  return <Place title="New plan" note="In which space?" back="/plans"><Lines>{spaces.map((s) => <Line key={s.id} icon={P.family} title={s.name} end={<Chevron />} onPress={() => setChosen(s.id)} />)}</Lines></Place>;
}
