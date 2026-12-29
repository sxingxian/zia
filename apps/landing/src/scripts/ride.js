// Takes the lift down through the house as the page scrolls. The page also works without any of it.
const $ = (s, at = document) => at.querySelector(s), $$ = (s, at = document) => [...at.querySelectorAll(s)];
const clamp = (v) => Math.max(0, Math.min(1, v)), ease = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
const FLOOR = 3.2;

// One for each step of the page: the floor (6 is the roof), what the camera looks at [x, metres above that floor, z], from which side and
// how far above (in turns of the circle), and how many metres have to fit
const VIEWS = [
  { floor: 6, at: [-0.4, -7.7, 1.2], side: 0.44, above: 0.26, wide: 13, high: 26.5, all: 1 },
  { floor: 5, at: [-0.5, 1.15, 0], side: 0.38, above: 0.42, wide: 7, high: 4.4 },
  { floor: 4, at: [-0.5, 1.2, 0], side: 0.3, above: 0.17, wide: 7, high: 4.2 },
  { floor: 3, at: [-0.75, 1.3, 0], side: 0.2, above: 0.1, wide: 5.3, high: 3.5 },
  { floor: 2, at: [-0.5, 1.35, 0], side: 0.16, above: 0.12, wide: 6.6, high: 3.8 },
  { floor: 1, at: [-0.5, 1.1, 0], side: 0.34, above: 0.22, wide: 7, high: 4.2 },
  { floor: 0, at: [-1.0, 0.8, 2.6], side: 0.36, above: 0.24, wide: 9.5, high: 6 },
  { floor: 6, at: [-0.3, 0.9, 0], side: 0.42, above: 0.2, wide: 8.2, high: 5.4, all: 1 },
];
const LAST = VIEWS.length - 1;
// where You step out of the lift, and where the others are, in metres: [x, above its floor, z]
const OUT = [[-1.2, 0.07, 0.95], [-1.75, 0.05, 1.05], [-1.7, 0.06, 0.9], [-2.1, 0.05, 0.5], [-1.5, 0.05, 0.9], [-1.0, 0.05, 0.95], [1.5, -0.02, 2.9], [-0.2, 0.07, 1.0]];
const HOMES = { mum: [3, [0.35, 0.05, -0.55]], dad: [4, [-0.55, 0.62, -1.02]], grandpa: [5, [1.85, 0.05, 1.05]] };
const ALARM = { mum: [-0.7, 0.05, -0.75], dad: [1.25, 0.05, -0.95], grandpa: [1.75, 0.05, 0.3], aiden: [0.5, 0.05, 1.45] };
const ROOF = { mum: [0.75, 0.07, 1.0], dad: [1.6, 0.07, 0.75], aiden: [0.3, 0.37, -0.1], grandpa: [-1.35, 0.51, -0.2] };
const SAYS = { you: 'You', mum: 'Mum', dad: 'Dad', aiden: 'Aiden', grandpa: 'Grandpa' };
const RUNS = { you: 'You need help', mum: 'Mum: on the way', dad: 'Dad: seen', aiden: 'Aiden: seen', grandpa: 'Grandpa: seen' };

export function ride({ isDark, still, onButton, onLeave }) {
  const box = $('#house'), canvas = $('canvas', box), steps = $$('[data-step]'), buttons = $$('.panel a');
  const tags = $$('[data-tag]', box).map((el) => ({ el, id: el.dataset.tag, says: $('b', el) })), signs = $$('[data-sign]', box).map((el) => ({ el, step: +el.dataset.step2, at: el.dataset.sign.split(',').map(Number) }));
  let home, V, middles = [], at = 0, night = +isDark(), alarm = 0, alarmOn = false, rush = 0, born = 0, last = 0, slow = 0, dpr = 1, spare = false, raf = 0, seen = false, turn = 0, spin = 0, lean = 0, leanTo = 0, bus = 0, floor = -1, busy = 0;
  const lamps = [0, 0, 0, 0, 0, 0, 0], switched = [0, 0, 0, 0, 0, 0, 0];
  const say = () => { for (const t of tags) t.says.textContent = (alarmOn ? RUNS : SAYS)[t.id]; wide(); };
  const wide = () => { for (const t of [...tags, ...signs]) { t.half = t.el.offsetWidth / 2; t.tall = t.el.offsetHeight; } };

  // where in the story the page is: 2.3 is a third of the way from step 2 to step 3
  const measure = () => {
    middles = steps.map((s) => { const r = s.getBoundingClientRect(); return scrollY + (innerWidth < 860 && s.classList.contains('step') ? r.bottom - innerHeight / 2 : r.top + r.height / 2); });
    wide();
    home?.resize(innerWidth, canvas.clientHeight, dpr);
  };
  const where = () => {
    const m = scrollY + innerHeight / 2;
    if (m <= middles[0]) return 0;
    for (let i = 1; i <= LAST; i++) if (m < middles[i]) return i - 1 + (m - middles[i - 1]) / (middles[i] - middles[i - 1]);
    return LAST;
  };
  const settle = (p) => { const i = Math.floor(p); return i + ease(clamp((p - i - 0.18) / 0.64)); }; // rests while there is something to read
  const near = (p, i) => clamp(1.5 - Math.abs(p - i) * 3.2);

  const view = { to: null };
  function frame(now) {
    raf = 0;
    const gap = now - last, dt = Math.min(0.05, gap / 1000 || 0.016), narrow = innerWidth < 860, u = home.u;
    if (last && gap < 400) slow = mix(slow, gap, 0.08);
    last = now;
    born += dt;
    const goal = where(), tall = canvas.clientHeight;
    at = still ? Math.round(goal) : mix(at, goal, 1 - Math.exp(-dt * 6.5));
    if (still) born = 9; else u.uTime.value += dt;
    const p = settle(at), i = Math.min(LAST - 1, Math.floor(p)), t = p - i, a = VIEWS[i], b = VIEWS[i + 1], now_ = Math.round(p);
    const blend = (k) => mix(a[k], b[k], t), soon = 1 - Math.exp(-dt * 5);
    night = still ? +isDark() : mix(night, +isDark(), 1 - Math.exp(-dt * 4));
    alarm = mix(alarm, alarmOn ? 1 : 0, soon);
    rush = still ? +alarmOn : clamp(rush + (alarmOn ? dt / 1.5 : -dt / 0.8));
    u.uNight.value = night;
    u.uAlarm.value = alarm * near(p, 5) * (still ? 0.6 : 1);
    lean = mix(lean, leanTo, soon);
    if (!holding) { spin *= Math.exp(-dt * 3); turn = (turn + spin * dt) * Math.exp(-dt * 0.9); }

    // the camera, with the house beside or above the words
    const lift = mix(a.floor, b.floor, t), sway = still ? 0 : Math.sin(now / 4300) * 0.018;
    V[0].set(mix(a.at[0], b.at[0], t), lift * FLOOR + mix(a.at[1], b.at[1], t), mix(a.at[2], b.at[2], t));
    const hop = i === LAST - 1 ? 0 : Math.sin(Math.PI * t) * (a.all || b.all ? 0 : 0.9), end = i === LAST - 1 ? t : 0, first = clamp(1 - p);
    const low = clamp((760 - innerHeight) / 120) * 0.12; // on a short phone the words of the first screen need more room
    const part = narrow ? [0.5, mix(mix(0.29, 0.7 + low, first), 0.66, end), 0.94, mix(mix(0.4, 0.56 - low, first), 0.5, end)] : [mix(0.665, 0.68, first) + Math.max(0, 1 - 1440 / innerWidth) * 0.2, 0.52, mix(0.52, 0.5, first), mix(0.8, 0.92, first)];
    home.look(V[0], blend('side') + turn + lean * 0.12 + sway, blend('above'), blend('wide') + hop, blend('high') + hop, part);
    if (narrow) box.style.setProperty('--veil', Math.max(first, end)); // over the hero's words

    // the lamps: of the floor one is on, of all when the whole house shows, and what a finger switched
    for (let k = 0; k < 7; k++) {
      const here = clamp(1.35 - Math.abs(lift - k) * 1.5), whole = Math.max(a.all ? 1 - t : 0, b.all ? t : 0), wave = clamp(born * 2.4 - (6 - k) * 0.42 - 0.5);
      const to = Math.max(here, whole) * wave;
      lamps[k] = still ? Math.abs(to - switched[k]) : mix(lamps[k], Math.abs(to - switched[k]), 1 - Math.exp(-dt * 9));
      u.uLamp.value[k] = lamps[k];
    }

    // the lift and who rides in it
    home.cab.position.y = Math.max(0.03, lift * FLOOR + 0.05);
    const steady = 1 - clamp(Math.abs(at - Math.round(at)) / 0.34), out = still ? 1 : ease(clamp(steady * 1.7 - 0.35)) * clamp((born - 1.6) * 1.6);
    const walk = (id, from, to, k, bob = 0) => {
      V[1].fromArray(from).lerp(V[2].fromArray(to), k);
      const jump = k > 0.01 && k < 0.99 ? Math.abs(Math.sin(k * Math.PI * 3)) * 0.34 : bob;
      home.place(id, V[1], still ? 0 : jump);
      spots[id] = [V[1].x, V[1].y + 1.02 + (still ? 0 : jump), V[1].z];
    };
    const idle = (n) => Math.max(0, Math.sin(now / 420 + n * 2.1)) ** 8 * 0.1, on = (k, [x, y, z]) => [x, k * FLOOR + y, z], cab = [-3.84, home.cab.position.y + 0.04, 0.3];
    const joy = alarm * near(p, 5) * Math.abs(Math.sin(now / 150)) * 0.16;
    walk('you', cab, on(VIEWS[now_].floor, OUT[now_]), out, idle(0) + joy);
    const party = clamp((p - LAST + 0.5) * 3), door = on(1, [-2.7, 0.05, 0.3]);
    Object.keys(HOMES).forEach((id, n) => {
      if (party > 0) walk(id, on(6, [-2.6, 0.07, 0.4]), on(6, ROOF[id]), party, idle(n + 1));
      else if (rush > 0 && now_ === 5) walk(id, door, on(1, ALARM[id]), ease(clamp(rush * 1.9 - n * 0.3)), joy);
      else walk(id, on(...HOMES[id]), on(...HOMES[id]), 0, idle(n + 1));
    });

    // the bus comes when one is down there, and Aiden gets off
    const street = near(p, 6);
    bus = still ? street : clamp(bus + (street > 0.4 ? dt / 3.4 : -dt / 1.2));
    home.bus.position.x = mix(-5.9, -1.9, 1 - (1 - clamp(bus * 1.35)) ** 3); home.bus.scale.setScalar(clamp(bus * 14)); home.bus.visible = bus > 0.001;
    const off = ease(clamp(bus * 4 - 3)), roof = [home.bus.position.x + 0.3, 1.62, 5.2];
    if (party > 0) walk('aiden', on(6, [-2.6, 0.07, 0.4]), on(6, ROOF.aiden), party, idle(5));
    else if (rush > 0 && now_ === 5) walk('aiden', door, on(1, ALARM.aiden), ease(clamp(rush * 1.9 - 0.9)), joy);
    else { walk('aiden', roof, [0.3, 0, 3.5], off, idle(5)); if (bus < 0.08) home.place('aiden', V[1], 0, 0); }

    for (const c of home.clouds) if (!still) c.position.x = c.userData.x + Math.sin(now / 9000 + c.userData.x) * 0.7;
    home.table.rotation.y = still ? 0.5 : now / 14000;
    for (const f of home.photos ?? []) { f.rotation.y = -home.table.rotation.y + blend('side'); }
    home.knob.position.y = FLOOR + mix(1.03, 0.92, pressed || alarmOn ? 1 : 0);
    for (const n of home.notes) { const s = n === held ? 1.14 : 1; n.userData.grow = mix(n.userData.grow, s, 1 - Math.exp(-dt * 16)); n.scale.setScalar(n.userData.grow); n.rotation.z = mix(n.rotation.z, n === held ? 0 : n.userData.turn, soon); }

    // the words over it
    const floorOf = (id) => (party > 0.6 ? LAST : id === 'you' ? now_ : id === 'aiden' ? (rush > 0 && now_ === 5 ? 5 : 6) : rush > 0 && now_ === 5 ? 5 : 6 - HOMES[id][0]);
    said.length = 0;
    for (const w of tags) {
      const show = w.id === 'you' && now_ > 0 ? near(p, now_) * out : near(p, floorOf(w.id)) * (now_ === 0 ? 0 : 1) * (w.id === 'aiden' ? clamp(bus * 6 - 1) || +(now_ === 5) || party : 1);
      put(w, spots[w.id], show, tall);
    }
    for (const w of signs.toReversed()) put(w, w.at, near(p, w.step) * clamp(born - 1), tall);
    const story = Math.min(goal, LAST), k = Math.round(story);
    if (k !== floor) { floor = k; if (alarmOn && k !== 5) onLeave(); document.documentElement.classList.toggle('rooms', k > 0 && k < LAST); buttons.forEach((e) => e.toggleAttribute('data-on', +e.dataset.to === k)); buttons.forEach((e) => (+e.dataset.to === k ? e.setAttribute('aria-current', 'step') : e.removeAttribute('aria-current'))); }
    home.draw();

    // too much for this device: fewer pixels first, then only when something changes
    if (slow > 30 && born > 6) { slow = 16; if (dpr > 0.8) { dpr = Math.max(0.75, dpr * 0.75); measure(); } else spare = true; }
    busy = Math.max(0, busy - dt);
    if (seen && !document.hidden && !still && (!spare || busy > 0 || Math.abs(at - goal) > 0.001 || Math.abs(night - +isDark()) > 0.01 || alarmOn || holding || held || born < 5 || (street > 0.4 && bus < 1))) next();
  }
  const spots = {}, said = []; // what is said already in this picture, so that no words lie on others
  const put = (w, at, show, tall) => {
    w.el.style.opacity = show; w.el.style.visibility = show > 0.02 ? 'visible' : 'hidden';
    if (show <= 0.02) return;
    const v = home.spot(V[3].fromArray(at), V[3]);
    const x = Math.max(w.half + 8, Math.min(innerWidth - w.half - (innerWidth < 860 ? 60 : 84), v.x));
    let y = Math.max(w.tall + 76, Math.min(tall - 8, v.y));
    for (const o of said) if (Math.abs(o.x - x) < o.half + w.half + 4 && y > o.y - o.tall - 4 && y - w.tall - 4 < o.y) y = o.y - o.tall - 4;
    said.push({ x, y, half: w.half, tall: w.tall }); said.sort((a, b) => b.y - a.y);
    w.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
  };
  const next = () => { if (home && !raf) raf = requestAnimationFrame(frame); };
  const poke = () => { busy = 1.5; next(); };

  // ---------- fingers: turn the house, move a note, press the button, switch a lamp ----------
  let holding = null, held = null, pressed = false;
  const hands = { pointerdown(e) {
    if (!home || e.button) return;
    const what = home.hit(e.clientX, e.clientY);
    if (home.notes.includes(what) && Math.round(at) === 3) { held = what; const q = home.onPlane(e.clientX, e.clientY, what.position.z); held.userData.grip = [what.position.x - q.x, what.position.y - q.y]; home.notes.forEach((n) => (n.position.z = -1.165)); what.position.z = -1.14; }
    else if (what === home.knob && Math.round(at) === 5) { pressed = true; onButton(true); }
    else holding = { x: e.clientX, y: e.clientY, last: e.clientX, time: e.timeStamp, what, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
    poke();
  }, pointermove(e) {
    if (!home) return;
    if (held) {
      const q = home.onPlane(e.clientX, e.clientY, held.position.z), [x, y] = held.userData.grip;
      if (q) { held.position.x = Math.max(-1.66, Math.min(-1.05, q.x + x)); held.position.y = Math.max(3 * FLOOR + 0.98, Math.min(3 * FLOOR + 1.85, q.y + y)); }
    } else if (holding) {
      const d = e.clientX - holding.last;
      holding.moved = Math.max(holding.moved, Math.hypot(e.clientX - holding.x, e.clientY - holding.y));
      turn = Math.max(-0.75, Math.min(0.5, turn - d * 0.005)); spin = (-d * 0.005) / Math.max(0.008, (e.timeStamp - holding.time) / 1000);
      holding.last = e.clientX; holding.time = e.timeStamp;
    } else {
      if (e.pointerType === 'mouse') { leanTo = -(e.clientX / innerWidth - 0.5); const w = home.hit(e.clientX, e.clientY); canvas.style.cursor = typeof w === 'number' || w === home.knob ? 'pointer' : w ? 'grab' : ''; }
    }
    poke();
  }, pointerup() {
    if (pressed) { pressed = false; onButton(false); }
    if (holding && holding.moved < 7 && typeof holding.what === 'number') switched[holding.what] = 1 - switched[holding.what];
    if (holding) spin = Math.max(-3, Math.min(3, spin));
    holding = held = null;
    poke();
  } };
  hands.pointercancel = () => { if (pressed) { pressed = false; onButton(false); } holding = held = null; poke(); };
  for (const [name, f] of Object.entries(hands)) canvas.addEventListener(name, f);

  const shown = new Set();
  const eye = new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) shown.add(e.target); else shown.delete(e.target);
    seen = shown.size > 0;
    document.documentElement.classList.toggle('riding', seen);
    if (seen) { last = 0; next(); }
  });
  // the lift's buttons only while its floors are where one reads, so they never lie on what follows
  const middle = new Set(), reads = new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) middle.add(e.target); else middle.delete(e.target);
    document.documentElement.classList.toggle('lift', middle.size > 0);
  }, { rootMargin: '-40% 0px -40% 0px' });
  $$('.sky').forEach((s) => { eye.observe(s); reads.observe(s); });

  async function start() {
    try {
      const { House, Vector3 } = await import('./house.js');
      V = Array.from({ length: 5 }, () => new Vector3());
      dpr = Math.min(devicePixelRatio, 2);
      [home] = await Promise.all([House.open(canvas), document.fonts?.load("800 40px 'Plus Jakarta Sans'")]);
      for (const [id, pal] of [['you', $('#pick :checked').value], ['mum', 'bunny'], ['dad', 'bear'], ['aiden', 'fox'], ['grandpa', 'owl']]) home.pal(id, `/pals/${pal}.svg`);
      home.photo('/photos/wheel.webp', 0.62, -0.75, 0.62); home.photo('/photos/trees.webp', 0.85, 0.45, 0.42); home.photo('/photos/dome.webp', -0.5, 0.3, 0.55);
      home.changed = poke;
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); home = null; box.classList.add('plain'); });
      box.classList.add('ready');
      say(); measure();
      at = where();
      next();
    } catch (e) { console.warn('The house stays a picture:', e); box.classList.add('plain'); }
  }
  addEventListener('resize', () => { measure(); poke(); });
  addEventListener('scroll', poke, { passive: true });
  addEventListener('load', measure);
  document.addEventListener('visibilitychange', () => { last = 0; next(); });
  document.fonts?.ready.then(measure);
  measure();
  // the words first, then the house
  if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });

  return {
    light: poke,
    wear: (url) => { home?.pals.you.wear(url); poke(); },
    alarm(on) { alarmOn = on; box.classList.toggle('alarm', on); say(); poke(); },
    // the page scrolls to where that step is read
    top: (step) => Math.max(0, middles[step] - innerHeight / 2),
  };
}
