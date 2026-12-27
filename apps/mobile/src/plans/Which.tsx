// A plan that repeats: this one, or this one and those after it. A plan that does not: are you sure?
import { Over } from '../Over';
import { Line, Lines } from '../parts';
import { P } from '../paths';
import { Button, Title } from '../ui';

export function Which({ title, day, yes, onPick, onClose }: { title: string; day: string | null; yes: string; onPick: (only: boolean) => void; onClose: () => void }) {
  return (
    <Over onClose={onClose}>
      <Title>{title}</Title>
      {day ? (
        <Lines>
          <Line icon={P.day} title={`Only ${day}`} onPress={() => onPick(true)} />
          <Line icon={P.again} title={`${day} and all after`} onPress={() => onPick(false)} />
        </Lines>
      ) : <Button danger title={yes} onPress={() => onPick(false)} />}
      <Button ghost title="Cancel" onPress={onClose} />
    </Over>
  );
}
