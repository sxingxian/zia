// Flies over the city as the page scrolls, and keeps the pins where they belong. The page works without any of it.
const $ = (s) => document.querySelector(s);
const clamp = (v) => Math.max(0, Math.min(1, v)), ease = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;

// In the end they all come together
const HOME = { mum: [120, 10, 40], dad: [205, 10, 105], you: [300, 10, 125], aiden: [390, 10, 85], grandpa: [450, 10, 10] };
// Metres from the middle of the piece of map: [east, up, south]
const AT = {
  mum: [110, 40, -1040], dad: [-40, 25, -760], grandpa: [843, 8, 372], you: [255, 8, 78], aiden: [488, 24, -330],
  trees: [830, 62, 330], dome: [1030, 45, 105], wheel: [748, 150, -482], stop: [417, 10, 132], goal: [735, 12, -478],
};
const BUS = [[484, -760], [488, -628], [494, -507], [488, -330], [484, -184], [482, -66], [464, 37], [417, 132], [359, 242], [300, 323], [224, 441], [153, 543]];
const DRIVE = [[-324, -66], [-288, -213], [-251, -437], [-221, -569], [-197, -665], [-163, -709], [-82, -643], [14, -555], [65, -525], [241, -518], [476, -503], [653, -496], [735, -480]];
// One for each step of the page: where the camera is, and what it looks at
const VIEWS = [
  [[1080, 560, 1500], [170, 60, -120]],
  [[-190, 600, 1420], [330, 0, -230]],
  [[1040, 300, 560], [400, 20, 10]],
  [[1460, 380, 980], [790, 60, -20]],
  [[70, 1680, 680], [110, 0, -350]],
  [[-330, 430, 760], [270, 30, 40]],
  [[-120, 760, 1750], [200, 0, -60]],
];
const BACK = [1.28, 1.5, 1.6, 1.85, 1.75, 1.3, 1.25]; // on a narrow screen: this much further away
const SAYS = { mum: 'at work', dad: 'at the shops', grandpa: 'in the park', you: 'by the water', aiden: 'on the bus' };
const ALARM = { mum: 'on the way', dad: 'has seen it', grandpa: 'has seen it', you: 'SOS', aiden: 'has seen it' };

export function flight({ isDark, still }) {
  const box = $('#city'), canvas = $('#city canvas'), steps = [...document.querySelectorAll('[data-step]')];
  const pins = [...document.querySelectorAll('[data-pin]')].map((el) => ({ el, id: el.dataset.pin, says: el.querySelector('i'), drop: el.querySelector('.drop'), chip: el.querySelector('.say') }));
  const photos = [...document.querySelectorAll('[data-photo]')].map((el) => ({ el, id: el.dataset.photo }));
  const scrim = $('.scrim'), signs = [[$('[data-stop]'), 'stop', 2], [$('[data-goal]'), 'goal', 4]];
  let city, V, bus, ride, drive, alarm = 0, alarmOn = false, night = isDark() ? 1 : 0, born = 0, at = 0, seen = false, last = 0, slow = 0, dpr = 1, spare = false, raf = 0;
  const wide = () => { for (const p of pins) p.half = p.chip.offsetWidth / 2; for (const s of signs) s.half = s[0].offsetWidth / 2; };
  const inside = (x, half) => Math.max(half + 8, Math.min(innerWidth - half - 8, x)); // a label never leaves the screen
  const say = () => { for (const p of pins) p.says.textContent = (alarmOn ? ALARM : SAYS)[p.id]; box.classList.toggle('alarm', alarmOn); wide(); };
  say();

  // where in the story the page is: 2.3 is a third of the way from step 2 to step 3
  let middles = [], words = 0;
  const measure = () => {
    const narrow = innerWidth < 860;
    middles = steps.map((s) => {
      const r = s.getBoundingClientRect();
      // on a phone a step is there when its sheet has come up from the bottom
      return scrollY + (narrow && s.classList.contains('step') ? r.bottom - innerHeight / 2 : r.top + r.height / 2);
    });
    words = steps[1].querySelector('.words').getBoundingClientRect().right;
    wide();
    if (!city) return;
    city.resize(innerWidth, canvas.clientHeight, dpr);
  };
  const where = () => {
    const m = scrollY + innerHeight / 2;
    if (m <= middles[0]) return 0;
    for (let i = 1; i < middles.length; i++) if (m < middles[i]) return i - 1 + (m - middles[i - 1]) / (middles[i] - middles[i - 1]);
    return middles.length - 1;
  };
  const settle = (p) => { const i = Math.floor(p); return i + ease(clamp((p - i - 0.2) / 0.6)); }; // rests while there is something to read
  const near = (p, i) => clamp(1.7 - Math.abs(p - i) * 3.4);

  const put = (el, spot, show) => {
    el.style.opacity = show;
    el.style.visibility = show > 0.01 ? 'visible' : 'hidden';
    if (show > 0.01) el.style.transform = `translate(${spot.x.toFixed(1)}px,${spot.y.toFixed(1)}px) translate(-50%,-100%)`;
  };

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    if (last && now - last < 400) slow = mix(slow, now - last, 0.08);
    last = now;
    const u = city.u, narrow = innerWidth < 860, goal = where();
    at = still ? Math.round(goal) : mix(at, goal, 1 - Math.exp(-dt * 7));
    const p = settle(at), i = Math.min(VIEWS.length - 2, Math.floor(p)), t = p - i;
    night = still ? +isDark() : mix(night, +isDark(), 1 - Math.exp(-dt * 4));
    alarm = mix(alarm, alarmOn ? 1 : 0, 1 - Math.exp(-dt * 5));
    born += dt;
    if (!still) u.uTime.value += dt;
    u.uGrow.value = still ? 1e5 : 120 + 4200 * ease(clamp(born / 3.6)) + (born > 3.6 ? 1e5 : 0);
    u.uAlarm.value = alarm * near(at, 5);
    u.uFog.value = mix(4300, 5200, night);
    city.night(night);

    // the camera, with the city beside or above the words
    const back = narrow ? mix(BACK[i], BACK[i + 1], t) : 1, sway = still ? 0 : Math.sin(now / 5200) * 14;
    const [f, g] = [0, 1].map((k) => V[k].fromArray(VIEWS[i][k]).lerp(V[2].fromArray(VIEWS[i + 1][k]), t));
    f.sub(g).multiplyScalar(back).add(g);
    f.x += sway;
    const mid = near(p, 6), first = near(p, 0);
    scrim.style.opacity = narrow ? Math.max(first, mid) : 1; // on a phone the words of the tour have a sheet of their own
    city.look(f, g, narrow ? [0, mix(-0.17, 0.14, Math.max(first, mid))] : [mix(0.17, 0, mid), mix(0.05, 0.12, Math.max(mid, first))]);

    // Aiden's bus goes to its stop as you read
    const along = 0.12 + 0.52 * ease(clamp((at - 1.2) / 1.3));
    ride.curve.getPointAt(along, V[3]);
    ride.curve.getTangentAt(along, V[4]);
    bus.visible = at > 0.5 && at < 3.4;
    bus.position.copy(V[3]).setY(0);
    bus.rotation.y = Math.atan2(V[4].x, V[4].z);
    ride.show.value = near(p, 2) * 0.95; ride.to.value = 0.66;
    drive.show.value = near(p, 4); drive.to.value = still ? 1 : ease(clamp((at - 3.45) / 0.6));

    const all = ease(clamp((born - 1.5) / 0.6)) || +still, size = narrow ? 0.8 : 1;
    for (const q of pins) {
      const v = q.id === 'aiden' ? V[5].copy(V[3]).setY(24) : V[5].fromArray(AT[q.id]);
      if (mid) v.lerp(V[6].fromArray(HOME[q.id]), mid);
      if (q.id === 'you' && near(p, 4) > 0) v.lerp(V[6].fromArray([-324, 10, -66]), ease(near(p, 4))); // who goes somewhere starts across the bay
      const far = city.camera.position.distanceTo(v), k = Math.max(narrow ? 0.72 : 0.6, Math.min(1.1, 1150 / far)) * size;
      let show = all * (1 - near(p, 3)) * (q.id === 'you' ? 1 : 1 - near(p, 4)) * (q.id === 'aiden' ? 1 : 1 - near(p, 2));
      city.spot(v, v);
      if (!narrow) show *= clamp((v.x - mix(words, words * 0.88, Math.max(first, mid)) - 50) / 60); // never over the words
      show *= clamp((Math.min(v.x, innerWidth - v.x) - 14) / 16);
      put(q.el, v, show);
      q.drop.style.transform = `scale(${k.toFixed(3)})`;
      q.chip.style.opacity = q.id === 'you' && !mid ? 1 : (1 - mid) * (narrow ? 1 - first : 1);
      q.chip.style.transform = `translate(${(inside(v.x, q.half) - v.x).toFixed(1)}px,${((1 - k) * (q.id === 'you' ? 128 : 96)).toFixed(1)}px)`;
      q.el.style.zIndex = q.id === 'you' ? 50 : Math.round(3e4 / far);
    }
    for (const q of photos) put(q.el, city.spot(V[5].fromArray(AT[q.id]), V[5]), near(p, 3));
    for (const q of signs) {
      const v = city.spot(V[5].fromArray(AT[q[1]]), V[5]);
      v.x = inside(v.x, q.half);
      put(q[0], v, near(p, q[2]));
    }
    city.draw();

    // too much for this device: fewer pixels first, then only when something changes
    if (slow > 30 && born > 6) { slow = 16; if (dpr > 0.8) { dpr = Math.max(0.75, dpr * 0.75); measure(); } else spare = true; }
    if (seen && !document.hidden && !still && (!spare || Math.abs(at - goal) > 0.001 || Math.abs(night - +isDark()) > 0.01 || alarmOn || born < 6)) next();
  }
  const next = () => { if (city && !raf) raf = requestAnimationFrame(frame); };

  const shown = new Set();
  const eye = new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) shown.add(e.target); else shown.delete(e.target);
    seen = shown.size > 0;
    box.classList.toggle('away', !seen);
    if (seen) { last = 0; next(); }
  });
  document.querySelectorAll('.sky').forEach((s) => eye.observe(s));

  async function start() {
    try {
      const { City, Vector3 } = await import('./city.js');
      V = Array.from({ length: 7 }, () => new Vector3());
      dpr = Math.min(devicePixelRatio, 1.75);
      city = await City.open(canvas, { wide: !navigator.connection?.saveData });
      city.u.uAlarmAt.value.set(AT.you[0], AT.you[2]);
      ride = city.way(BUS, '#FFB86B', 4); drive = city.way(DRIVE, '#1FC8A9', 6); bus = city.bus('#0E8F79');
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); city = null; box.classList.add('plain'); });
      box.classList.add('ready');
      measure(); // the labels have a width only now
      at = where();
      next();
    } catch (e) { console.warn('The city stays a picture:', e); box.classList.add('plain'); }
  }
  addEventListener('resize', () => { measure(); next(); });
  addEventListener('scroll', next, { passive: true });
  addEventListener('load', measure);
  document.addEventListener('visibilitychange', () => { last = 0; next(); });
  document.fonts?.ready.then(measure);
  measure();
  // the words first, then the city
  if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });

  return { light: next, alarm(on) { alarmOn = on; say(); next(); } };
}
