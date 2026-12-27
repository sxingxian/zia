// Where the tabs stand in the bar: the open one is as wide as the longest name needs, the others share the rest. A finger
// needs room too, so the open one gives way on a narrow phone. Pure, tested in Node.
const FINGER = 40;
export function slots(wide: number, on: number, n: number, wants: number) {
  const open = Math.max(0, Math.min(wants, wide - (n - 1) * FINGER)), small = Math.max(0, (wide - open) / (n - 1));
  return { open, small, at: Array.from({ length: n }, (_, i) => i * small + (i > on ? open - small : 0)) };
}
