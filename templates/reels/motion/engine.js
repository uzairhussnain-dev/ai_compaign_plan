// Small deterministic motion engine for the Reel designs: every value is a pure function of time,
// so a frame looks the same however often or in whatever order it is drawn.
const $$ = (s, r = document) => (typeof s === 'string' ? [...r.querySelectorAll(s)] : s instanceof Element ? [s] : [...s]);
const $1 = (s) => document.querySelector(s);
const clamp = (x) => Math.min(1, Math.max(0, x));
const EASE = {
  lin: (x) => x,
  in: (x) => x ** 3,
  out: (x) => 1 - (1 - x) ** 4,
  io: (x) => (x < 0.5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2),
  outX: (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
  inX: (x) => (x <= 0 ? 0 : 2 ** (10 * x - 10)),
  back: (x) => 1 + 2.9 * (x - 1) ** 3 + 1.9 * (x - 1) ** 2,
  spring: (x) => 1 - Math.exp(-6 * x) * Math.cos(8.5 * x),
  hold: (x) => (x >= 1 ? 1 : 0),
};
const TRACKS = new Map();
const WINDOWS = [];
const HOOKS = [];
const SFX = [];
const BLURS = [];
// K(target, { prop: [[time, value, ease], ...] }, offset, stagger)
function K(target, props, offset = 0, stagger = 0) {
  $$(target).forEach((el, i) => {
    if (!TRACKS.has(el)) TRACKS.set(el, {});
    const tr = TRACKS.get(el);
    for (const [p, keys] of Object.entries(props)) (tr[p] ??= []).push(...keys.map(([t, v, e]) => [t + offset + i * stagger, v, e || 'out']));
  });
}
const win = (target, a, b) => $$(target).forEach((el) => WINDOWS.push([el, a, b]));
const sfx = (type, t, gain = 1) => SFX.push({ type, t: Math.max(0, t), gain });
const blur = (a, b) => BLURS.push([a, b]);
function at(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e] = keys[i];
    if (t < t1) {
      const [t0, v0] = keys[i - 1];
      return v0 + (v1 - v0) * EASE[e](clamp((t - t0) / (t1 - t0)));
    }
  }
  return keys.at(-1)[1];
}
function draw(t) {
  for (const [el, a, b] of WINDOWS) el.style.display = t >= a && t < b ? '' : 'none';
  for (const [el, tr] of TRACKS) {
    const v = {};
    for (const p in tr) v[p] = at(tr[p], t);
    const s = el.style;
    const T = [];
    if ('x' in v || 'y' in v || 'z' in v) T.push(`translate3d(${v.x || 0}px,${v.y || 0}px,${v.z || 0}px)`);
    if ('yp' in v) T.push(`translateY(${v.yp}%)`);
    if ('r' in v) T.push(`rotate(${v.r}deg)`);
    if ('rx' in v) T.push(`rotateX(${v.rx}deg)`);
    if ('ry' in v) T.push(`rotateY(${v.ry}deg)`);
    if ('s' in v) T.push(`scale(${v.s})`);
    if ('sx' in v || 'sy' in v) T.push(`scale(${v.sx ?? 1},${v.sy ?? 1})`);
    if (T.length) s.transform = T.join(' ');
    if ('o' in v) { s.opacity = clamp(v.o); s.visibility = v.o <= 0.001 ? 'hidden' : 'visible'; }
    if ('b' in v) s.filter = v.b > 0.2 ? `blur(${v.b}px)` : 'none';
    if ('dash' in v) s.strokeDashoffset = v.dash;
    if ('w' in v) s.width = `${v.w}px`;
  }
  for (const h of HOOKS) h(t);
}
// Splits text into masked words, always through textContent, never as HTML.
function words(el, text) {
  el.textContent = '';
  // Curly quotes, and a possible line break after a hyphen.
  const parts = text.replace(/^"/, '“').replace(/"$/, '”').split(/(?<=-)| /);
  return parts.map((w, i, all) => {
    const m = document.createElement('span');
    const n = document.createElement('i');
    m.className = 'm';
    n.textContent = w;
    m.append(n);
    el.append(m);
    if (i < all.length - 1) el.append(w.endsWith('-') ? document.createElement('wbr') : ' ');
    return n;
  });
}
// Words rise out of a mask one after another, and leave upwards at `out`.
function kinetic(sel, text, t, { gap = 0.055, dur = 0.65, out = null } = {}) {
  const w = words($1(sel), text);
  K(w, { yp: [[0, 118], [dur, 0, 'outX']], r: [[0, 9], [dur, 0, 'outX']] }, t, gap);
  if (out !== null) K(w, { yp: [[0, 0], [0.3, -125, 'in']] }, out, 0.018);
  return w;
}
const pop = (sel, t, st = 0) => K(sel, { s: [[0, 0.2], [0.55, 1, 'spring']], o: [[0, 0], [0.08, 1, 'lin']] }, t, st);
const el = (tag, cls, parent, text) => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  $1(parent).append(e);
  return e;
};

// Three diagonal panels sweep across; the cut happens underneath at time t.
function wipe(t, dir = 1) {
  ['var(--c-accent)', 'var(--c-on-primary)', 'var(--c-primary)'].forEach((c, i) => {
    const p = el('div', 'panel', '#fx');
    p.style.background = c;
    win(p, t - 0.5, t + 0.6);
    K(p, { x: [[-0.42 + i * 0.05, -2700 * dir], [0.42 + i * 0.05, 2700 * dir, 'io']] }, t);
    p.style.rotate = `${16 * dir}deg`;
  });
  blur(t - 0.4, t + 0.5);
  sfx('whoosh', t - 0.42, 1);
}
// Flash of light and a small camera shake on a hit.
function hit(t, power = 1) {
  K('#flash', { o: [[-0.001, 0], [0, 0.75 * power, 'hold'], [0.35, 0]] }, t);
  HOOKS.push((x) => {
    const d = x - t;
    if (d < 0 || d > 0.4) return;
    const a = (1 - d / 0.4) ** 2 * 16 * power;
    $1('#shake').style.transform = `translate(${Math.sin(d * 95) * a}px,${Math.cos(d * 80) * a}px)`;
  });
  blur(t, t + 0.12);
}
function background() {
  HOOKS.push((t) => {
    $1('#shake').style.transform = 'none';
    $$('.blob').forEach((b, i) => {
      const a = t * (0.28 + i * 0.07) + i * 2.1;
      b.style.transform = `translate(${Math.cos(a) * 190}px,${Math.sin(a * 1.2) * 240}px)`;
    });
    $1('#grid').style.transform = `perspective(900px) rotateX(58deg) translateY(${(t * 60) % 120}px)`;
  });
  for (let i = 0; i < 26; i++) {
    const p = el('div', 'mote', '#bg');
    const k = (n) => ((Math.sin(i * 91.7 + n * 47.3) * 43758.5453) % 1 + 1) % 1;
    const z = 3 + k(1) * 9;
    p.style.cssText = `width:${z}px;height:${z}px;left:${k(2) * 1080}px;opacity:${0.15 + k(3) * 0.4}`;
    HOOKS.push((t) => { p.style.transform = `translateY(${1950 - (((k(4) * 2000 + t * (30 + z * 12)) % 2050))}px)`; });
  }
}
// Closing scene: the plane flies in, draws the logo arc, then the call to action builds up.
function closing(t, scene, handle) {
  win('#end', t, 99);
  K('.brand', { y: [[-0.4, 0], [0, -420, 'in']] }, t);
  K('#plane', {
    x: [[0.1, -760], [0.95, 0, 'out']], y: [[0.1, 620], [0.95, 0, 'back']],
    r: [[0.1, -38], [0.95, 0, 'back']], s: [[0.1, 2.6], [0.95, 1, 'out']],
  }, t);
  K('#arc', { dash: [[0.25, 1], [1.1, 0, 'io']] }, t);
  K('#knot', { s: [[0.95, 0], [1.4, 1, 'spring']] }, t);
  K('.ring', { s: [[0, 0.5], [0.8, 2.5, 'outX']], o: [[-0.01, 0], [0, 0.7, 'hold'], [0.8, 0]] }, t + 0.95, 0.09);
  K('#mark', { s: [[0.95, 1.12], [1.5, 1, 'spring']] }, t);
  kinetic('#endTitle', scene.on_screen_text, t + 1.1, { gap: 0.06 });
  kinetic('#endBody', scene.rest, t + 1.45, { gap: 0.022, dur: 0.5 });
  $1('#handle span').textContent = handle;
  K('#handle', { s: [[0, 0.3], [0.6, 1, 'spring'], [1.05, 1], [1.13, 0.92, 'out'], [1.5, 1, 'spring']], o: [[0, 0], [0.08, 1, 'lin']] }, t + 1.75);
  K('#tap', { s: [[0, 0.2], [0.6, 1.9, 'outX']], o: [[-0.01, 0], [0, 0.6, 'hold'], [0.6, 0]] }, t + 2.85);
  K('#shine', { x: [[0, -500], [0.7, 900, 'io']] }, t + 3);
  blur(t + 0.1, t + 1);
  sfx('fly', t + 0.1, 0.9);
  sfx('impact', t + 0.95, 0.9);
  sfx('shimmer', t + 1, 0.8);
  sfx('pop', t + 1.75, 0.8);
  sfx('click', t + 2.82, 1);
}
