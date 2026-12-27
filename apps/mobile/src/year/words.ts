// What the film says. Pure, tested in Node.
const DAY = 'en-GB';
export const month = (t: number) => new Date(t).toLocaleDateString(DAY, { month: 'long' });
const cut = (l: string[], n: number) => (l.length > n ? `${l.slice(0, n - 1).join('').trimEnd()}…` : l.join(''));
export const short = (text: string, n: number) => cut([...text], n);
// One or two lines that fit
export function lines(text: string, wide = 32): string[] {
  const out: string[] = [];
  for (const w of text.trim().split(/\s+/)) { const last = out.at(-1); if (last !== undefined && [...last, ' ', ...w].length <= wide) out[out.length - 1] = `${last} ${w}`; else out.push(w); }
  return (out.length > 2 ? [out[0]!, `${out[1]} ${out[2]}`] : out).map((l) => short(l, wide));
}
// In December this year's, in January still the one before. Otherwise there is none
export function yearNow(now: number): number | null { const d = new Date(now); return d.getMonth() === 11 ? d.getFullYear() : d.getMonth() === 0 ? d.getFullYear() - 1 : null; }
