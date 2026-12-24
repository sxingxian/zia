// Where the sun and the moon are. Short formulas, right to about a degree, tested against known dates.
// A body is given by the spot on Earth right below it.
export type Spot = { lon: number; lat: number }; // degrees

const rad = Math.PI / 180;
const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
const days = (ms: number) => ms / 86_400_000 - 10_957.5; // since noon, 1 January 2000

function below(d: number, l: number, b: number): Spot {
  const tilt = 23.4397 * rad; // of the Earth's axis
  const ra = Math.atan2(Math.sin(l) * Math.cos(tilt) - Math.tan(b) * Math.sin(tilt), Math.cos(l));
  const dec = Math.asin(Math.sin(b) * Math.cos(tilt) + Math.cos(b) * Math.sin(tilt) * Math.sin(l));
  return { lon: wrap(ra / rad - (280.16 + 360.9856235 * d)), lat: dec / rad };
}

export function sunAt(ms: number): Spot {
  const d = days(ms);
  const m = (357.5291 + 0.98560028 * d) * rad;
  const centre = (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m)) * rad;
  return below(d, m + centre + (102.9372 + 180) * rad, 0);
}

export function moonAt(ms: number): Spot {
  const d = days(ms);
  const m = (134.963 + 13.064993 * d) * rad;
  return below(d, (218.316 + 13.176396 * d) * rad + 6.289 * rad * Math.sin(m), 5.128 * rad * Math.sin((93.272 + 13.22935 * d) * rad));
}

// cosine of the angle between two spots, seen from the Earth's middle
export const facing = (a: Spot, b: Spot) =>
  Math.sin(a.lat * rad) * Math.sin(b.lat * rad) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((a.lon - b.lon) * rad);

// how much of the moon is lit: 0 new, 1 full
export const litPart = (sun: Spot, moon: Spot) => (1 - facing(sun, moon)) / 2;

// Direction to a body from a place: east, up, north (length 1). `up` is the sine of its height above the horizon.
export function toward(at: Spot, body: Spot): [number, number, number] {
  const h = (body.lon - at.lon) * rad;
  const [sl, cl, sd, cd] = [Math.sin(at.lat * rad), Math.cos(at.lat * rad), Math.sin(body.lat * rad), Math.cos(body.lat * rad)];
  return [cd * Math.sin(h), sl * sd + cl * cd * Math.cos(h), cl * sd - sl * cd * Math.cos(h)];
}
