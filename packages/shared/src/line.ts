// A line of places as short text (Google's polyline format, five decimals: about a metre)
type Spot = { lon: number; lat: number };

export function encodeLine(line: Spot[]) {
  let out = '', before = [0, 0];
  for (const p of line) {
    const now = [Math.round(p.lat * 1e5), Math.round(p.lon * 1e5)];
    now.forEach((n, i) => {
      const d = n - before[i]!;
      let v = d < 0 ? ~(d * 2) : d * 2;
      for (; v >= 32; v = Math.floor(v / 32)) out += String.fromCharCode((v % 32) + 32 + 63);
      out += String.fromCharCode(v + 63);
    });
    before = now;
  }
  return out;
}

// Anything that is not such a line gives the part that is
export function decodeLine(text: string): Spot[] {
  const out: Spot[] = [], at = [0, 0];
  for (let i = 0; i < text.length;) {
    for (const k of [0, 1]) {
      let v = 0, by = 1, c = 0;
      do {
        c = text.charCodeAt(i++) - 63;
        if (!(c >= 0 && c < 64) || by > 2 ** 30) return out;
        v += (c % 32) * by; by *= 32;
      } while (c >= 32);
      at[k]! += v % 2 ? -(v + 1) / 2 : v / 2;
    }
    if (Math.abs(at[0]!) > 85e5 || Math.abs(at[1]!) > 180e5) return out;
    out.push({ lat: at[0]! / 1e5, lon: at[1]! / 1e5 });
  }
  return out;
}
