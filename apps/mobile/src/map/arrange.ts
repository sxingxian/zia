// The map's buttons stand in one column at the right, just above the card, with SOS at its foot. SOS never moves away from
// there and never goes. Where the card is high, the buttons that matter least make way first; none of them moves aside.
// Only heights that do not depend on the answer go in: an answer that changes its own question makes the buttons flicker.
export const SOS_SIZE = 50, GAP = 10; // as wide as the column
const BUTTON = 44, EDGE = 6;
const tall = (n: number) => (n ? n * BUTTON + EDGE + GAP : 0);

// `keep`: the lowest goes first; the same number goes together. `room`: from the bar at the top to the foot of the screen
export function fitting<T extends { keep: number }>(all: T[], card: number, sos: boolean, room: number): T[] {
  let some = all;
  while (some.length && card + column(some.length, sos) > room) { const least = Math.min(...some.map((b) => b.keep)); some = some.filter((b) => b.keep > least); }
  return some;
}
// how high the column is, with the space around it: names on the map stay clear of it
export const column = (buttons: number, sos: boolean) => tall(buttons) + (sos ? SOS_SIZE + GAP : 0);
