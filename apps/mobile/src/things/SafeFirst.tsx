// What a child reads once before the chat opens
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { Line, Lines } from '../parts';
import { P } from '../paths';
import { OnBar } from '../TabBar';
import { Body, Button, Screen, Title } from '../ui';
import { shelf } from './disk';

export function useSafe(me: string | null) {
  const [read, setRead] = useState<boolean | null>(null); // null: not known yet
  useEffect(() => { if (me) void shelf.load('safe').then((v) => setRead(v === me), () => setRead(false)); }, [me]);
  return { read, done: () => { setRead(true); void shelf.save('safe', me).catch(() => undefined); } };
}

export function SafeFirst({ me, onDone }: { me: Person | undefined; onDone: () => void }) {
  return (
    <OnBar><Screen footer={<Button grow={1} title="I understand" onPress={onDone} />}>
      {me && <Face id={avatarOf(me)} size={84} />}
      <View style={{ gap: 6 }}><Title>Before your first message</Title><Body mute>{`Three things${me?.displayName ? `, ${me.displayName}` : ''}.`}</Body></View>
      <Lines>
        <Line icon={P.shield} title="Only your family is here" note="Someone new? Tell a grown-up." />
        <Line icon={P.eye} title="Think before you write" note="Never share passwords, even here." />
        <Line icon={P.flag} title="Something feels wrong?" note="Hold the message and tap Report." />
      </Lines>
    </Screen></OnBar>
  );
}
