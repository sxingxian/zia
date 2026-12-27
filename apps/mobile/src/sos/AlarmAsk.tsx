// Asked once, on the map, when there is someone in the family whose SOS this phone could ring for
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { load, save } from '../bus/disk';
import { useFamily } from '../family/store';
import { Panel } from '../map/FamilySheets';
import { useTheme } from '../theme';
import { Button } from '../ui';
import { askToRing, canPush, mayRing } from './push';

const NOTE = 'saved-alarm-asked';
export function useAlarmAsk() {
  const f = useFamily();
  const others = Object.values(f.people).some((l) => l.length > 1);
  const [on, set] = useState(false);
  useEffect(() => {
    if (!canPush || !others) return;
    void (async () => set(!(await load(NOTE).catch(() => null)) && (await mayRing()).ask))().catch(() => undefined);
  }, [others]);
  return { on, done: () => { set(false); void save(NOTE, '1').catch(() => undefined); } };
}
export function AlarmAsk({ onDone }: { onDone: () => void }) {
  const { c, fonts } = useTheme();
  return (
    <Panel>
      <View style={{ gap: 4, paddingTop: 8 }}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>Ring this phone for an SOS?</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21 }}>When someone in your family needs help, this phone sounds an alarm, also when it is on silent. Your phone asks you to allow notifications.</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title="Not now" onPress={onDone} />
        <Button grow={1.6} title="Turn on the alarm" onPress={() => void askToRing().catch((e) => console.warn('push:', (e as Error).message)).finally(onDone)} />
      </View>
    </Panel>
  );
}
