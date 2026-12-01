// Rules of a run. No DOM here, so tools/verify.mjs can play it headless.
// Keys: 'L', 'R', 'U' (catch), 'D' (grab lower), 'B' (duck: bird), 'G' (brace: wind, on the beat).

import { eventWindow, gustPresses, gustBeat, gustWin, GUST_LEAD, SWING_LEAD, swingWin, keyFor } from './course.js';
export { SWING_LEAD };

const GRACE = 90; // ms: a press of the wrong key right as an event starts is forgiven

export const SAFE_DROP = 5; // safe mode: a mistake costs this many holds

export function newRun(course, start = 0, practice = false, safe = false) {
  return {
    course, h: start, start, practice, safe, slips: 0,
    mode: 'climb', // climb | event | falling | down | won
    ev: null, done: new Set(), t0: null, time: 0,
    presses: [], fall: null, cause: '', maxH: start, lastSide: 'R',
    score: 0, combo: 0, bestCombo: 0, lastHold: null, gained: 0,
  };
}

function need(type, side, run) {
  if (type === 'swing') return keyFor(run.course, run.h + 1); // grab the swinging bar
  if (type === 'debris') return side === 'L' ? 'R' : 'L';     // swing away from where it falls
  if (type === 'slip') return 'U';
  if (type === 'rust') return 'D';
  if (type === 'bird') return 'B';
  return 'G'; // gust
}

function startEvent(run, now) {
  const e = run.course.events[run.h];
  if (!e || run.done.has(run.h)) return false;
  run.mode = 'event';
  run.ev = {
    i: run.h, type: e.type, side: e.side, need: need(e.type, e.side, run),
    count: e.type === 'gust' ? gustPresses(run.h) : 1, got: 0,
    t0: now, window: eventWindow(run.h, e.type),
    beat: gustBeat(run.h), win: e.type === 'swing' ? swingWin(run.h) : gustWin(run.h), lead: e.type === 'swing' ? SWING_LEAD : GUST_LEAD,
  };
  return true;
}

export const HANG = 0; // no pause: the drop starts the instant you miss

function startFall(run, now, cause) {
  const to = run.safe ? Math.max(run.start, run.h - SAFE_DROP) : run.practice ? run.start : 0;
  run.mode = 'falling';
  run.cause = cause;
  // a real fall: a split second where the grip goes (hang), then an accelerating drop
  const hang = run.safe ? 0 : HANG;
  run.fall = { from: run.h, to, t0: now, hang, dur: run.safe ? 420 : hang + 260 + Math.sqrt(run.h - to) * 19 };
  // every fall looks a little different: which way you spin, how fast, drift, and maybe a crossbeam you clip on the way
  const R = Math.random, d = run.h - to;
  run.fall.look = { dir: R() < 0.5 ? -1 : 1, spin: 0.6 + R() * 0.9, drift: (R() - 0.5) * 2, wobble: 0.5 + R(), pitch: -0.7 - R() * 0.5,
    hit: d > 6 && R() < 0.65 ? 0.25 + R() * 0.45 : null, hitDone: false };
  run.ev = null;
  run.combo = 0;
  return 'fall';
}

// ---------------------------------------------------------------- points
// Every hold scores 10 × the multiplier. The multiplier comes from your combo, and the combo only
// grows while you climb fast: a hold within COMBO_FAST ms of the last one adds to it, a slower one
// keeps it, a pause longer than COMBO_BREAK (or any mistake) drops it to zero.
export const COMBO_FAST = 420, COMBO_BREAK = 900;
export const multOf = (combo) => Math.min(10, 1 + Math.floor(combo / 10));
function scoreHold(run, now, pts = 10) {
  const gap = run.lastHold === null ? 0 : now - run.lastHold;
  if (run.lastHold === null || gap > COMBO_BREAK || !run.combo) run.combo = 1; // a fresh start
  else if (gap <= COMBO_FAST) run.combo++;
  run.bestCombo = Math.max(run.bestCombo, run.combo);
  run.lastHold = now;
  run.gained = pts * multOf(run.combo);
  run.score += run.gained;
}
/** 0..1: how much time is left before the combo breaks. */
export function comboLeft(run, now) {
  if (!run.combo || run.lastHold === null || run.mode !== 'climb') return run.mode === 'event' && run.combo ? 1 : 0;
  return Math.max(0, 1 - (now - run.lastHold) / COMBO_BREAK);
}
/** Bonus for reaching the top: more the faster you were. */
export const winBonus = (ms) => 5000 + Math.max(0, Math.round((300000 - ms) / 1000)) * 50;

function climbTo(run, now, key) {
  run.h++;
  run.lastSide = run.course.sides[run.h];
  if (run.h > run.maxH) run.maxH = run.h;
  run.presses.push(now);
  if (run.presses.length > 40) run.presses.shift();
  scoreHold(run, now);
  if (run.h >= run.course.top) {
    run.mode = 'won';
    run.time = now - run.t0;
    run.score += winBonus(run.time);
    return 'win';
  }
  return startEvent(run, now) ? 'event' : 'grab';
}

/** Returns what happened: ignore | grab | event | progress | save | fall | win */
export function press(run, key, now) {
  if (run.mode === 'climb') {
    if (key === 'U' || key === 'D') return 'ignore';
    if (run.t0 === null) run.t0 = now;
    const want = keyFor(run.course, run.h + 1);
    if (key !== want) return startFall(run, now, 'wrong');
    return climbTo(run, now, key);
  }
  if (run.mode === 'event') {
    const ev = run.ev;
    if (key !== ev.need) {
      if (now - ev.t0 < GRACE) return 'ignore';
      if (key === keyFor(run.course, run.h + 1) && now - ev.t0 < GRACE * 2) return 'ignore';
      return startFall(run, now, ev.type);
    }
    // a press still meant for the hold you just took (fast climbing) isn't an answer yet
    if ((ev.type === 'swing' || ev.type === 'debris') && now - ev.t0 < GRACE) return 'ignore';
    // wind / swinging bar: only a press on the beat counts; mashing or grabbing early drops you
    if ((ev.type === 'gust' || ev.type === 'swing') && Math.abs(now - beatAt(ev, ev.got)) > ev.win) return startFall(run, now, ev.type);
    ev.got++;
    if (ev.got < ev.count) return 'progress';
    if (ev.type === 'slip') run.h = Math.max(run.start, run.h - 2);
    if (ev.type === 'rust') run.h = Math.max(run.start, run.h - 1);
    run.done.add(ev.i);
    run.lastEv = ev;
    run.ev = null;
    run.mode = 'climb';
    run.score += 50 * multOf(run.combo);
    run.lastHold = now; // time spent on an encounter doesn't break the combo
    if (ev.type === 'swing') { const r = climbTo(run, now, key); return r === 'grab' ? 'save' : r; }
    return 'save';
  }
  return 'ignore';
}

/** When beat k of a gust lands. */
export function beatAt(ev, k) { return ev.t0 + ev.lead + k * ev.beat; }

/** Advance timers. Returns 'fall' when an event ran out, 'down' when a fall ends,
 *  'caught' when a safe-mode slide ends and the climb goes on. */
export function update(run, now) {
  if (run.mode === 'event' && (run.ev.type === 'gust' || run.ev.type === 'swing') && now > beatAt(run.ev, run.ev.got) + run.ev.win) return startFall(run, now, run.ev.type);
  if (run.mode === 'event' && now - run.ev.t0 > run.ev.window) return startFall(run, now, run.ev.type);
  if (run.mode === 'falling' && now - run.fall.t0 >= run.fall.dur) {
    if (run.safe) {
      run.h = run.fall.to;
      run.slips++;
      run.mode = 'climb';
      return 'caught';
    }
    run.mode = 'down';
    return 'down';
  }
  return null;
}

/** Holds per second over the last second. */
export function speed(run, now) {
  let n = 0;
  for (const t of run.presses) if (now - t < 1000) n++;
  return n;
}

/** Height shown on screen while falling (accelerating drop). */
export function fallHeight(run, now) {
  const f = run.fall;
  const p = fallProgress(run, now);
  return f.from + (f.to - f.from) * p * p;
}

/** 0..1 through the drop (0 while still hanging on). */
export function fallProgress(run, now) {
  const f = run.fall, hang = f.hang || 0;
  return Math.max(0, Math.min(1, (now - f.t0 - hang) / Math.max(1, f.dur - hang)));
}

/** True during the moment the grip goes, before the drop. */
export function hanging(run, now) {
  return run.mode === 'falling' && !!run.fall.hang && now - run.fall.t0 < run.fall.hang;
}

/** How far the swinging bar at hold i is swung out: 0 = in place (grab it), 1 = pointing outward.
 *  null if hold i doesn't swing. It keeps swinging until you have grabbed it. */
export function swingOut(run, i, now) {
  const e = run.course.events[i - 1];
  if (!e || e.type !== 'swing' || run.done.has(i - 1) || run.h >= i) return null;
  const P = 2 * SWING_LEAD;
  const t0 = run.ev && run.ev.i === i - 1 ? beatAt(run.ev, 0) : 0;
  return 0.5 - 0.5 * Math.cos(2 * Math.PI * (now - t0) / P);
}
