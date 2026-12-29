// How a message follows the finger that pulls it. Pure, tested in Node. Points.
export const FAR = 56; // so far, and letting go answers it
const MOST = 72;

// To the left and clearly not up or down, so that the list still scrolls under a thumb that goes a little sideways
export const sideways = (dx: number, dy: number) => dx < -10 && -dx > 2 * Math.abs(dy);
// With the finger at first, then harder and harder
export const pulled = (dx: number) => (dx >= 0 ? 0 : -dx <= FAR ? dx : -(FAR + (MOST - FAR) * (1 - Math.exp((dx + FAR) / 40))));
