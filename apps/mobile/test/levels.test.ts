import { expect, it } from 'vitest';
import { clearTip, lean } from '../src/map/levels';

// a tower north of the person, from 40 to 80 m away
const tower = (high: number) => (east: number, north: number) => (Math.abs(east) < 30 && north > 40 && north < 80 ? high : 0);

it('looks down steeper on the way when a tower stands between the camera and the person', () => {
  expect(clearTip(420, 0.12, 0, tower(450))).toBe(0.12); // the camera is south of them
  const tip = clearTip(420, 0.12, Math.PI, tower(100));
  expect(tip).toBeLessThan(0.12);
  expect(40 / Math.tan(lean(420, tip))).toBeGreaterThan(80); // over most of it
  expect(lean(420, clearTip(420, 0.12, Math.PI, tower(450)))).toBeLessThan(0.15); // straight down at the most, and it ends
  expect(clearTip(420, 0.12, Math.PI, tower(5))).toBe(0.12); // a low house is no trouble
});
