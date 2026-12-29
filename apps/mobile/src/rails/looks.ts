// The colours a station was built in, read by eye from photos of it: floors, columns, walls and the roof over the platforms.
// A station without photos looks the way its line does; elsewhere all are plain. Pure.
import sg from './looks-sg.json';

export type Look = {
  roof: 'none' | 'gable' | 'vault' | 'flat'; // over platforms in the open
  floor: string; band: string; post: string; round: boolean; trim: string; frame: string; wall: string; // of the platforms; trim: the beams along them; frame: what carries the roof
  hall: string; side: string; train: string; // the floor and walls of the ticket hall; the stripe on the trains
};
const HEX = /^#[0-9a-f]{6}$/;
// "roof floor band post(o: round) trim frame wall hall side", as short as it can be: "-" is as usual on this line
type Row = string;
const read = (row: Row, or: Look): Look => {
  const [roof, floor, band, post, trim, frame, wall, hall, side] = row.split(' '), tint = (x: string | undefined, usual: string) => (x && HEX.test(`#${x}`) ? `#${x}` : usual);
  return { roof: roof === '-' || !roof ? or.roof : (roof as Look['roof']), floor: tint(floor, or.floor), band: tint(band, or.band), post: tint(post?.replace(/o$/, ''), or.post), round: post && post !== '-' ? post.endsWith('o') : or.round,
    trim: tint(trim, or.trim), frame: tint(frame, or.frame), wall: tint(wall, or.wall), hall: tint(hall, or.hall), side: tint(side, or.side), train: or.train };
};
const PLAIN: Look = { roof: 'none', floor: '#c9c5bd', band: '#8c8984', post: '#dedbd4', round: true, trim: '#b9bdc2', frame: '#b9bdc2', wall: '#d9d6cf', hall: '#d0cbc1', side: '#dedad1', train: '' };
const SG = sg as unknown as { lines: Record<string, [train: string, under: Row, up: Row]>; stations: Record<string, Record<string, Row>> };

// Of one line in a station; `colour` is that of the line, for the trains where we know no better
export function lookOf(cc: string | null | undefined, name: string, line: string, up: boolean, colour: string): Look {
  const its = cc === 'SG' ? SG.lines[line] : undefined, usual: Look = { ...PLAIN, roof: up ? 'flat' : 'none', train: colour };
  if (!its) return usual;
  const all = SG.stations[name], own = all?.[line] ?? all?.['*'];
  const typical = read(its[up ? 2 : 1], { ...usual, train: its[0] });
  return own ? read(own, typical) : typical;
}
