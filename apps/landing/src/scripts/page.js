import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { ride } from './ride.js';

const root = document.documentElement, $ = (s, at = document) => at.querySelector(s), $$ = (s, at = document) => [...at.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)');
const glide = still.matches ? null : new Lenis({ autoRaf: true, anchors: true });

// ---------- day and night ----------
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : prefersDark.matches);
let finger; // set below, once the button is there
const home = ride({ isDark, still: still.matches, onButton: (down) => finger(down), onLeave: () => calm() });
$('#theme').addEventListener('click', () => {
  root.dataset.theme = isDark() ? 'light' : 'dark';
  try { localStorage.setItem('zia-theme', root.dataset.theme); } catch { /* private window: it lasts as long as the page */ }
  home.light();
});
prefersDark.addEventListener('change', () => home.light());

// ---------- your pal comes along ----------
$('#pick').addEventListener('change', (e) => home.wear(`/pals/${e.target.value}.svg`));

// ---------- the buttons of the lift ----------
const go = (e, step) => {
  e.preventDefault();
  const y = home.top(step);
  if (glide) glide.scrollTo(y, { duration: 1.4 }); else scrollTo(0, y);
};
for (const a of $$('.panel a')) a.addEventListener('click', (e) => go(e, +a.dataset.to));
$('#down').addEventListener('click', (e) => go(e, 1));

// ---------- SOS: one press, held for a second ----------
const sos = $('#sos'), note = $('#sosnote'), idle = note.textContent;
let timer, touched = false;
const send = () => {
  timer = 0;
  sos.classList.remove('held');
  sos.classList.add('sent');
  sos.lastElementChild.textContent = 'I’m safe';
  note.textContent = 'Your family knows. Mum is on the way.';
  home.alarm(true);
  navigator.vibrate?.(60);
};
const press = () => {
  touched = true;
  if (timer || sos.classList.contains('sent')) return;
  sos.classList.add('held');
  timer = setTimeout(send, 1000);
};
let ends = false; // the press that sent it must not end it too
const release = () => { if (timer) { clearTimeout(timer); timer = 0; sos.classList.remove('held'); note.textContent = 'Let go too soon, so nothing was sent. Hold it for a second.'; } };
const safe = () => {
  const by = touched;
  touched = false;
  if (!sos.classList.contains('sent')) { if (!by) { send(); ends = true; } return; } // a screen reader clicks without holding
  if (!ends) { ends = true; return; }
  calm();
};
const calm = () => {
  ends = false;
  sos.classList.remove('sent');
  sos.lastElementChild.textContent = 'SOS';
  note.textContent = idle;
  home.alarm(false);
};
sos.addEventListener('pointerdown', (e) => { if (e.button === 0) { ends = sos.classList.contains('sent'); press(); } });
for (const e of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) sos.addEventListener(e, release);
sos.addEventListener('contextmenu', (e) => e.preventDefault());
sos.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { ends = sos.classList.contains('sent'); press(); } });
sos.addEventListener('keyup', release);
sos.addEventListener('click', safe);
// the red button in the room does the same
finger = (down) => {
  if (!down) return release();
  if (sos.classList.contains('sent')) { ends = true; touched = true; safe(); touched = false; } else press();
};

// ---------- the comparison, one app at a time on a phone ----------
const chart = $('#compare');
$('thead', chart).addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  chart.dataset.with = b.dataset.app;
  for (const o of $$('thead button', chart)) o.setAttribute('aria-pressed', String(o === b));
});
