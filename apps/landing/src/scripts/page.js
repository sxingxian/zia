import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { flight } from './flight.js';

const root = document.documentElement, $ = (s, at = document) => at.querySelector(s), $$ = (s, at = document) => [...at.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)');
if (!still.matches) new Lenis({ autoRaf: true, anchors: true });

// ---------- day and night ----------
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : prefersDark.matches);
const city = flight({ isDark, still: still.matches });
$('#theme').addEventListener('click', () => {
  root.dataset.theme = isDark() ? 'light' : 'dark';
  try { localStorage.setItem('zia-theme', root.dataset.theme); } catch { /* private window: it lasts as long as the page */ }
  city.light();
});
prefersDark.addEventListener('change', () => city.light());

// ---------- your pal comes along ----------
$('#pick').addEventListener('change', (e) => {
  const src = `/pals/${e.target.value}.svg`;
  $('[data-pin=you] .pal').src = src;
  $$('.mypal').forEach((i) => { i.src = src; });
  if (!still.matches) $('[data-pin=you] .drop').animate([{ transform: 'translateY(-160px)', opacity: 0 }, { transform: 'none', opacity: 1, offset: 0.55 }, { transform: 'translateY(-22px)', offset: 0.75 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3,.9,.4,1)' });
});

// ---------- SOS: one press, held for a second ----------
const sos = $('#sos'), note = $('#sosnote'), idle = note.textContent;
let timer, touched = false;
const send = () => {
  timer = 0;
  sos.classList.remove('held');
  sos.classList.add('sent');
  sos.lastElementChild.textContent = 'I’m safe';
  note.textContent = 'Your family knows. Mum is on the way.';
  city.alarm(true);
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
  ends = false;
  sos.classList.remove('sent');
  sos.lastElementChild.textContent = 'SOS';
  note.textContent = idle;
  city.alarm(false);
};
sos.addEventListener('pointerdown', (e) => { if (e.button === 0) { ends = sos.classList.contains('sent'); press(); } });
for (const e of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) sos.addEventListener(e, release);
sos.addEventListener('contextmenu', (e) => e.preventDefault());
sos.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { ends = sos.classList.contains('sent'); press(); } });
sos.addEventListener('keyup', release);
sos.addEventListener('click', safe);

// ---------- inside the app ----------
const tabs = $$('[role=tab]');
const open = (tab, focus) => {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
  }
  if (focus) tab.focus();
};
tabs.forEach((t, i) => {
  t.addEventListener('click', () => open(t));
  t.addEventListener('keydown', (e) => {
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    open(tabs[(to + tabs.length) % tabs.length], true);
  });
});

// notes on the fridge door can be moved
const door = $('.door');
let top = 1;
for (const n of $$('.note', door)) {
  n.addEventListener('pointerdown', (e) => {
    const [x, y, l, t] = [e.clientX, e.clientY, n.offsetLeft, n.offsetTop];
    n.setPointerCapture(e.pointerId);
    n.style.zIndex = ++top;
    n.classList.add('up');
    const move = (m) => {
      n.style.left = `${Math.max(-20, Math.min(door.clientWidth - n.offsetWidth + 20, l + m.clientX - x))}px`;
      n.style.top = `${Math.max(-10, Math.min(door.clientHeight - n.offsetHeight + 10, t + m.clientY - y))}px`;
    };
    const drop = () => { n.classList.remove('up'); n.removeEventListener('pointermove', move); };
    n.addEventListener('pointermove', move);
    n.addEventListener('lostpointercapture', drop, { once: true });
  });
}

// ---------- the comparison, one app at a time on a phone ----------
const chart = $('#compare');
$('.versus').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  chart.dataset.with = b.dataset.app;
  for (const o of b.parentElement.children) o.setAttribute('aria-pressed', String(o === b));
});
