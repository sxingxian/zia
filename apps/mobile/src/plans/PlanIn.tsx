// A plan in the chat: as it is now, not as it was when it was sent
import { Text, useWindowDimensions, View } from 'react-native';
import { dayAt, type DataOf } from '@zia/shared';
import { useNow } from '../family/store';
import { wide } from '../things/wide';
import { useTheme } from '../theme';
import { dayNow, inWords, say } from './plans';
import { here, usePlans } from './store';

export function PlanIn({ space, plan, text }: { space: string; plan: NonNullable<DataOf<'msg'>['plan']>; text: string }) {
  const { c, fonts } = useTheme();
  const p = usePlans(space).all.get(plan.id)?.p, day = p ? dayNow(p, plan.day) : null, today = dayAt(useNow(), here());
  const [title, ...when] = (p && day ? inWords(p, day, today) : text).split('\n'), at = day ?? plan.day;
  const small = { color: c.mute, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 } as const;
  return (
    <View style={{ width: Math.min(264, wide(useWindowDimensions().width) - 30), gap: 10, paddingVertical: 3 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 46, height: 52, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: `${c.accent}1F` }}>
          <Text allowFontScaling={false} style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 12, lineHeight: 15 }}>{say(at, { month: 'short' })}</Text>
          <Text allowFontScaling={false} style={{ color: c.accentText, fontFamily: fonts.heavy, fontSize: 20, lineHeight: 24 }}>{Number(at.slice(8))}</Text>
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Text numberOfLines={3} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 21 }}>{title}</Text>
          <Text style={small}>{when.join('\n')}</Text>
          {!!p?.place && <Text numberOfLines={2} style={small}>{p.place}</Text>}
        </View>
      </View>
      <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 9, paddingBottom: 1, alignItems: 'center' }}>
        <Text style={p ? { color: c.accentText, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20 } : small}>{p ? 'Open the plan' : 'It is not there any more'}</Text>
      </View>
    </View>
  );
}
