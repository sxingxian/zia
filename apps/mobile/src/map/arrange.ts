// Where the map's buttons go. The SOS button always stands at the right, just above the card, and never goes away. The
// others stand above it; beside it when the card is too high for that; and not at all when even that does not fit.
// Only heights that do not depend on the answer go in: an answer that changes its own question makes the buttons flicker.
export const SOS_ROOM = 86; // the button and the space around it
export function arrange(card: number, tools: number, sos: number, room: number): 'above' | 'beside' | 'hidden' {
  if (!tools || card + tools + sos <= room) return 'above';
  return card + Math.max(tools, sos) <= room ? 'beside' : 'hidden';
}
