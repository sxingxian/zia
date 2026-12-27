import { Text, View } from 'react-native';
import type { Person } from './family';
import { when } from '../events/events';
import { list, nameOf, upper } from './say';
import { useTheme } from '../theme';
import { Card, Tick } from '../ui';

// What someone agrees to when they share, the same words wherever we ask
export function Points({ me, people, ends }: { me: Person; people: Person[]; ends?: number | null }) {
  const { c, fonts } = useTheme();
  const others = people.filter((p) => p !== me).map(nameOf);
  const point = (title: string, note: string) => (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ paddingTop: 3 }}><Tick color={c.accentText} size={18} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{title}</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>{note}</Text>
      </View>
    </View>
  );
  return (
    <Card>
      {ends ? point('Only people at this event see it', 'Whoever has the code can join. Your families stay private.') : point('Only this family sees it', others.length ? `${list(others)}. Nobody else, and it is never sold.` : 'Only people you invite. Nobody else, and it is never sold.')}
      {point('Only your latest place', 'Zia does not keep a history of where you were.')}
      {!!ends && point('It ends by itself', `${upper(when(ends, Date.now()))}. Then nobody here sees you.`)}
      {me.pauseLocked ? point('A guardian keeps it on', 'Ask them if you need a break.') : point('Pause when you like', `Up to 8 hours. ${ends ? 'They see' : 'Your family sees'} that you paused.`)}
    </Card>
  );
}
