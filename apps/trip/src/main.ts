import './style.css';
import type { TripMap, TripMessage, TripView } from '@zia/shared';
import { decodeLine } from '../../../packages/shared/src/line.ts';
import { say } from './say.ts';
import type { Pin, Scene } from './scene.ts';

const API = '/api/v1/trip';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (id: string, s: string) => { const e = $(id); if (e.textContent !== s) e.textContent = s; };
const make = (cls: string, into: HTMLElement) => { const e = document.createElement('div'); e.className = cls; e.hidden = true; into.append(e); return e; };

const token = location.hash.slice(1);
let trip: TripView | null = null;
let scene: Scene | null = null, opening = '', failed = false;
let ws: WebSocket | null = null, tries = 0, heard = 0, ended = false;
let retry: ReturnType<typeof setTimeout> | undefined;
const [me, end] = [make('beacon', $('pins')), make('end', $('pins'))];
const face = me.appendChild(new Image());

function over(title = 'This trip has ended', note = 'The link shows nothing anymore.') {
  ended = true;
  trip = null;
  clearTimeout(retry);
  ws?.close();
  document.body.classList.add('over');
  text('title', title); text('note', note);
  $('note').className = '';
  for (const id of ['face', 'times', 'whole']) $(id).hidden = true;
  for (const p of [me, end]) p.hidden = true;
  // nothing of the trip stays on this page
  setTimeout(() => { scene?.stop(); scene = null; $('map').classList.remove('on'); }, 800);
}

let drawn = '';
async function avatar(id: string) {
  if (drawn === id) return;
  drawn = id;
  const { default: all } = await import('../../mobile/src/family/avatars.json');
  const svg = (all.find((a) => a.id === id) ?? all[0]!).svg;
  face.src = $<HTMLImageElement>('face').src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  $('face').hidden = ended;
}

function card() {
  if (!trip) return;
  const s = say(trip, Date.now());
  text('title', s.title);
  text('note', tries > 1 ? 'No connection. Trying again' : s.note);
  $('note').className = s.warn || tries > 1 ? 'warn' : '';
  me.classList.toggle('old', s.old);
  $('times').hidden = !s.eta || !s.minutes;
  if (s.eta && s.minutes) {
    text('eta', new Date(s.eta).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    text('left', s.minutes);
  }
}

async function map() {
  if (!trip?.place || failed) return;
  const { cc, place } = trip;
  if (opening !== cc) {
    opening = cc;
    scene?.stop();
    scene = null;
    try {
      const [res, { makeScene }] = await Promise.all([fetch(`${API}/map/${cc}`, { headers: { authorization: `Trip ${token}` }, credentials: 'omit' }), import('./scene.ts')]);
      if (!res.ok) throw new Error(String(res.status));
      const info = (await res.json()) as TripMap;
      if (ended || opening !== cc) return;
      scene = makeScene($<HTMLCanvasElement>('map'), info, token, `${API}/map`, { onFirst: () => $('map').classList.add('on'), onTouch: () => undefined });
      $('whole').hidden = false;
    } catch (e) {
      // no map: the card alone still says all that matters. The network may come back
      console.warn('map:', e);
      opening = '';
      if (!(e instanceof TypeError)) failed = true;
      return;
    }
  }
  if (!scene || !trip?.place) return;
  const line = decodeLine(trip.line);
  const last = line.at(-1);
  // what is left begins where they are
  const pins: Pin[] = [{ el: me, at: trip.place }, ...(last && !trip.home && trip.state === 'going' ? [{ el: end, at: last }] : [])];
  if (pins.length < 2) end.hidden = true;
  scene.show(trip.place ?? place, line.length ? [trip.place, ...line] : [], pins, $('card').offsetHeight);
}

function connect() {
  if (ended) return;
  clearTimeout(retry);
  const at = new URL(`${API}/live`, location.href);
  at.protocol = at.protocol.replace('http', 'ws');
  const s = (ws = new WebSocket(at, ['zia', token])); // the secret goes in a header: addresses end up in logs
  heard = Date.now();
  s.onmessage = ({ data }) => {
    heard = Date.now();
    if (data === 'pong') return;
    const m = JSON.parse(data as string) as TripMessage;
    tries = 0;
    if ('over' in m) return over();
    trip = m.trip;
    void avatar(trip.avatar);
    card();
    void map();
  };
  s.onclose = () => {
    if (ended || ws !== s) return;
    tries++;
    if (!trip && tries > 1) { text('title', 'No connection'); text('note', 'Trying again by itself'); }
    card();
    retry = setTimeout(connect, Math.min(30_000, 1_000 * 2 ** Math.min(tries, 5)) * (0.7 + Math.random() * 0.6));
  };
}

$('whole').onclick = () => {
  const on = $('whole').getAttribute('aria-pressed') !== 'true';
  $('whole').setAttribute('aria-pressed', String(on));
  scene?.whole(on);
};
addEventListener('online', () => { if (ws?.readyState !== WebSocket.OPEN) connect(); });
addEventListener('hashchange', () => location.reload());
document.addEventListener('visibilitychange', () => { if (!document.hidden && !ended && (ws?.readyState !== WebSocket.OPEN || Date.now() - heard > 45_000)) { ws?.close(); connect(); } });
setInterval(() => {
  card();
  if (document.hidden || ws?.readyState !== WebSocket.OPEN) return;
  if (Date.now() - heard > 70_000) { ws.close(); connect(); } else ws.send('ping'); // a dead line looks open for minutes
}, 25_000);

if (/^[\w-]{43}$/.test(token)) connect(); else over('This link is not complete', 'Ask for it again.');
