// The privacy policy and the terms: written in a few signs, edited in the admin portal, shown on the website.
//   ## Heading   ### Smaller heading   - point   **bold**   [words](/page or https://…)   ## Heading {#name} for links to it
// Not in index.ts: the app takes only what it needs for its notice of a change.
export const TEXTS = { privacy: 'Privacy policy', terms: 'Terms of use' } as const;
export type TextName = keyof typeof TEXTS;
export const isText = (s: string): s is TextName => Object.hasOwn(TEXTS, s);
export const TEXT_MOST = 60_000; // letters; the same in 0025_texts.sql

// What the website may show: the version in force, and one that is announced. `starts` is a day, 2027-01-31.
export type TextVersion = { text: string; starts: string; now: boolean };
// What the app tells people about a new version, in the owner's words
export type TextNews = { name: TextName; n: number; starts: string; now: boolean; news: string };
export const NEWS_MOST = 400; // the same in 0026_text_news.sql

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const goes = (to: string) => /^(https:\/\/|mailto:|#|\/(?![/\\]))[^\\*"<>]*$/.test(to);
const LINK = /\[([^[\]\n]+)\]\(([^()\s]+)\)|(?<![\w.+-])([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;

function inline(s: string) {
  let out = '', at = 0;
  for (const m of s.matchAll(LINK)) {
    const [all, words, to, email] = m;
    out += esc(s.slice(at, m.index)) + (email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : goes(to!) ? `<a href="${esc(to!)}">${esc(words!)}</a>` : esc(all));
    at = m.index + all.length;
  }
  return (out + esc(s.slice(at))).replace(/\*\*(?=\S)(.+?)\*\*/g, '<strong>$1</strong>');
}

/** Everything but our own few tags is shown as text, so nothing in it can act. */
export function render(text: string) {
  const out: string[] = [];
  let list = false, first = true;
  for (const line of text.split('\n').map((l) => l.trim())) {
    const point = /^[-*] +(.*)$/.exec(line);
    if (!point && list && line) { out.push('</ul>'); list = false; }
    if (!line) continue;
    const head = /^(#{1,3}) +(.*?)(?: *\{#([\w-]+)\})?$/.exec(line);
    if (point) {
      if (!list) out.push('<ul>');
      list = true;
      out.push(`<li>${inline(point[1]!)}</li>`);
    } else if (head) {
      const h = head[1]!.length === 3 ? 'h3' : 'h2';
      out.push(`<${h}${head[3] ? ` id="${head[3]}"` : ''}>${inline(head[2]!)}</${h}>`);
    } else out.push(`<p${first ? ' class="lead"' : ''}>${inline(line)}</p>`);
    first = false;
  }
  if (list) out.push('</ul>');
  return out.join('\n');
}

/** What has to be put right before a text can be published. */
export function problems(text: string) {
  const found: string[] = [];
  if (!text.trim()) found.push('There is no text yet.');
  for (const m of text.matchAll(/\[[^[\]\n]*to be added\]/g)) found.push(`Put in what is missing: ${m[0]}`);
  for (const m of text.matchAll(LINK)) if (m[2] && !goes(m[2])) found.push(`This link goes nowhere: ${m[0]}. It has to start with https:// or /`);
  return [...new Set(found)];
}

export const longDay = (day: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${day}T00:00Z`));
const page = (name: TextName, note: string, from: string, text: string) =>
  `${note && `<p class="draft" role="note">${note}</p>`}<h1>${TEXTS[name]}</h1><p class="mute">Zia, by Midnight Poetry Studio, Singapore. In force from ${from}.</p>\n${render(text)}`;
export const draftPage = (name: TextName, text: string) =>
  page(name, '<strong>This is a draft.</strong> It is not in force yet, and Zia is not open to the public yet.', '[date to be added]', text);
/** The page for what is published, or for the announced version when that is asked for or there is no other. */
export function publicPage(name: TextName, list: TextVersion[], ahead = false) {
  const now = list.find((v) => v.now), next = list.find((v) => !v.now);
  const v = ahead ? next ?? now : now ?? next;
  if (!v) return null;
  const note = v === next ? `<strong>This version applies from ${longDay(v.starts)}.</strong>${now ? ` <a href="/${name}">Read the one that applies now</a>` : ''}`
    : next ? `<strong>A new version applies from ${longDay(next.starts)}.</strong> <a href="/${name}?next">Read it</a>` : '';
  return page(name, note, longDay(v.starts), v.text);
}
