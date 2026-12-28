import { useState } from 'react';
import { Platform, Text } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Above, Line, Lines, Place } from '../../../src/parts';
import { P } from '../../../src/paths';
import { EXAMPLE } from '../../../src/plans/link';
import { useTheme } from '../../../src/theme';
import { Body, Button, Card } from '../../../src/ui';

export default function Shortcuts() {
  const { c, fonts } = useTheme(), [copied, setCopied] = useState(false), android = Platform.OS === 'android';
  return (
    <Place title="Shortcuts" back="/account">
      <Body mute>A shortcut or another app can fill in a new plan. Nothing is added until you save it.</Body>
      {android && <Lines>
        <Line icon={P.finger} title="Hold the Zia icon" note="Then choose New plan" />
        <Line icon={P.day} title="From another app" note="Where it adds to a calendar, choose Zia" />
      </Lines>}
      <Above>For an automation</Above>
      <Card>
        <Body>{`Let ${android ? 'Tasker or another automation app' : 'the Shortcuts app'} open a link like this:`}</Body>
        <Text selectable style={{ color: c.accentText, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 22 }}>{EXAMPLE}</Text>
        <Body mute>The day can also be today, tomorrow or 2027-01-04. You can add end (the last day) and note. Without a time it is all day.</Body>
        <Button ghost title={copied ? 'Copied' : 'Copy the link'} onPress={() => void Clipboard.setStringAsync(EXAMPLE).then(() => setCopied(true), () => undefined)} />
      </Card>
    </Place>
  );
}
