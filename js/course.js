// The tower: one fixed course, the same every attempt, so it can be learned.
// Hold i sits at i metres (1..TOP). sides[i] is 'L' or 'R'.
// events[i] fires the moment you arrive at hold i.

export const TOP = 600;

export const ZONES = [
  { from: 0,   name: 'The Base',  look: 6, sw: 0.78, gap: [26, 40], ev: { slip: 3, rust: 2, swing: 1 } },
  { from: 120, name: 'Rust Belt', look: 5, sw: 0.62, gap: [16, 28], ev: { slip: 2, rust: 4, swing: 2, debris: 1 } },
  { from: 260, name: 'Crosswind', look: 4, sw: 0.55, gap: [13, 22], ev: { slip: 2, rust: 2, gust: 5, swing: 1, debris: 2 } },
  { from: 400, name: 'Vultures',  look: 4, sw: 0.5,  gap: [11, 19], ev: { slip: 2, rust: 2, gust: 2, bird: 5, swing: 1, debris: 2 } },
  { from: 520, name: 'The Storm', look: 2, sw: 0.5,  gap: [8, 14],  ev: { slip: 3, rust: 2, gust: 3, bird: 3, swing: 2, debris: 2 } },
];

export function zoneAt(h) {
  let z = 0;
  for (let i = 0; i < ZONES.length; i++) if (h >= ZONES[i].from) z = i;
  return z;
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rnd, weights) {
  const entries = Object.entries(weights);
  let sum = 0; for (const [, w] of entries) sum += w;
  let r = rnd() * sum;
  for (const [k, w] of entries) { if ((r -= w) < 0) return k; }
  return entries[0][0];
}

/** Time to react to an event, in ms. Shrinks the higher you are. */
export function eventWindow(i, type) {
  const base = 1150 - 520 * (i / TOP);
  if (type === 'gust') return GUST_LEAD + (gustPresses(i) - 1) * gustBeat(i) + gustWin(i);
  if (type === 'bird') return base * 1.25;
  if (type === 'swing') return SWING_LEAD + swingWin(i);
  if (type === 'debris') return base * 1.1;
  return base;
}

export function gustPresses(i) { return 3 + Math.floor(i / 160); }

// A gust is braced on the beat: press BRACE as each beat lands, not too early and not too late.
export const GUST_LEAD = 600;  // ms from the warning to the first beat
export function gustBeat(i) { return Math.round(540 - 160 * (i / TOP)); }  // ms between beats
export function gustWin(i) { return i < 120 ? 160 : 130; }                // ± ms around each beat

// A swinging bar swings in once: grab it (its side) as it arrives, within ± swingWin ms.
export const SWING_LEAD = 750;
export function swingWin(i) { return i < 260 ? 170 : 140; }

export const EVENT_TYPES = ['slip', 'rust', 'gust', 'bird', 'swing', 'debris'];
// Sections where something changes for a while: 'dark' (only your headlamp), 'mirror' (← and → swap).
// Each zone from the second on gets one; the last gets both.
const SPAN_PLAN = [[], ['dark'], ['mirror'], [null], ['mirror', 'dark']];

/** The span ('dark' | 'mirror') covering hold i, or null. */
export function spanAt(course, i) {
  for (const s of course.spans || []) if (i >= s.from && i <= s.to) return s;
  return null;
}
export const mirrored = (course, i) => { const s = spanAt(course, i); return !!s && s.kind === 'mirror'; };
/** The key that takes hold i (swapped inside a mirror span). */
export function keyFor(course, i) {
  const s = course.sides[i];
  return mirrored(course, i) ? (s === 'L' ? 'R' : 'L') : s;
}

export function buildCourse(seed = 600) {
  const rnd = mulberry32(seed);
  const sides = new Array(TOP + 1).fill('L');
  let s = 'R';
  for (let i = 1; i <= TOP; i++) {
    const z = ZONES[zoneAt(i)];
    if (i > 1 && rnd() < z.sw) s = s === 'L' ? 'R' : 'L';
    sides[i] = s;
  }
  const events = new Array(TOP + 1).fill(null);
  let i = 18;
  while (i < TOP - 3) {
    const z = ZONES[zoneAt(i)];
    const type = pick(rnd, z.ev);
    const side = rnd() < 0.5 ? 'L' : 'R';
    events[i] = { type, side };
    i += z.gap[0] + Math.floor(rnd() * (z.gap[1] - z.gap[0] + 1));
  }
  const spans = [];
  SPAN_PLAN.forEach((kinds, z) => {
    const from = ZONES[z].from, to = z + 1 < ZONES.length ? ZONES[z + 1].from : TOP;
    const parts = kinds.length;
    kinds.forEach((k, n) => {
      const kind = k || (rnd() < 0.5 ? 'dark' : 'mirror');
      const lo = from + 12 + Math.floor((to - from - 24) * n / parts), hi = from + 12 + Math.floor((to - from - 24) * (n + 1) / parts);
      const len = 12 + Math.floor(rnd() * 8);
      const s0 = lo + Math.floor(rnd() * Math.max(1, hi - lo - len));
      spans.push({ kind, from: s0, to: s0 + len - 1 });
    });
  });
  // no left/right-answered encounters while the arrows are swapped, and none on the hold right after a swing
  for (const sp of spans) if (sp.kind === 'mirror') for (let k = sp.from - 2; k <= sp.to + 1; k++) {
    if (events[k] && (events[k].type === 'swing' || events[k].type === 'debris')) events[k] = { type: 'slip', side: events[k].side };
  }
  return { sides, events, spans, top: TOP };
}

/** Does the tower have every kind of encounter? */
export const complete = (c) => new Set(c.events.filter(Boolean).map((e) => e.type)).size === EVENT_TYPES.length;

/** Today's tower: the same for everyone on that date (local), different every day. */
export function dailyCourse(date) {
  let h = 2166136261;
  for (const ch of 'mast-daily-' + date) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  for (let k = 0; ; k++) { const c = buildCourse((h >>> 0) + k * 7919); if (complete(c)) return c; }
}

/** A brand-new tower for Random mode: re-rolled until it has every kind of encounter. */
export function randomCourse() {
  for (;;) {
    const c = buildCourse(1 + Math.floor(Math.random() * 2 ** 31));
    if (complete(c)) return c;
  }
}
