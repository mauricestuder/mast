// Rules of a run. No DOM here, so tools/verify.mjs can play it headless.
// Keys: 'L', 'R', 'U' (catch), 'D' (grab lower), 'B' (duck: bird), 'G' (brace: wind, on the beat).

import { eventWindow, gustPresses, gustBeat, gustWin, GUST_LEAD } from './course.js';

const GRACE = 90; // ms: a press of the wrong key right as an event starts is forgiven

export const SAFE_DROP = 5; // safe mode: a mistake costs this many holds

// The bars are falling off: starting below you, bar after bar snaps off the poles and drops away.
// It starts with your first grab and gets faster the higher it is; when it is far behind it catches
// up quickly, so it always chases. If it reaches the bar in your hand, you fall.
export const CRUMBLE_GAP = 14; // metres below you at the start
export function crumbleSpeed(run) { // metres per second
  const s = run.crumble, gap = run.h - s.y;
  return 1.3 + 1.4 * Math.max(0, s.y) / run.course.top + Math.max(0, gap - 20) * 0.1;
}

export function newRun(course, start = 0, practice = false, safe = false) {
  return {
    course, h: start, start, practice, safe, slips: 0,
    mode: 'climb', // climb | event | falling | down | won
    ev: null, done: new Set(), t0: null, time: 0,
    presses: [], fall: null, cause: '', maxH: start, lastSide: 'R',
    crumble: { y: start - CRUMBLE_GAP, t: null },
  };
}

function need(type, side) {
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
    i: run.h, type: e.type, side: e.side, need: need(e.type, e.side),
    count: e.type === 'gust' ? gustPresses(run.h) : 1, got: 0,
    t0: now, window: eventWindow(run.h, e.type),
    beat: gustBeat(run.h), win: gustWin(run.h), lead: GUST_LEAD,
  };
  return true;
}

export const HANG = 0; // no pause: the drop starts the instant you miss

function startFall(run, now, cause) {
  const to = run.safe ? Math.max(run.start, run.h - SAFE_DROP) : run.practice ? run.start : 0;
  run.mode = 'falling';
  run.cause = cause;
  if (run.safe) run.crumble.y = Math.min(run.crumble.y, to - CRUMBLE_GAP); // the slide gets you out ahead of it again
  // a real fall: a split second where the grip goes (hang), then an accelerating drop
  const hang = run.safe ? 0 : HANG;
  run.fall = { from: run.h, to, t0: now, hang, dur: run.safe ? 420 : hang + 360 + Math.sqrt(run.h - to) * 26 };
  run.ev = null;
  return 'fall';
}

/** Returns what happened: ignore | grab | event | progress | save | fall | win */
export function press(run, key, now) {
  if (run.mode === 'climb') {
    if (key === 'U' || key === 'D') return 'ignore';
    if (run.t0 === null) run.t0 = now;
    const want = run.course.sides[run.h + 1];
    if (key !== want) return startFall(run, now, 'wrong');
    run.h++;
    run.lastSide = key;
    if (run.h > run.maxH) run.maxH = run.h;
    run.presses.push(now);
    if (run.presses.length > 40) run.presses.shift();
    if (run.h >= run.course.top) {
      run.mode = 'won';
      run.time = now - run.t0;
      return 'win';
    }
    return startEvent(run, now) ? 'event' : 'grab';
  }
  if (run.mode === 'event') {
    const ev = run.ev;
    if (key !== ev.need) {
      if (now - ev.t0 < GRACE) return 'ignore';
      if (key === run.course.sides[run.h + 1] && now - ev.t0 < GRACE * 2) return 'ignore';
      return startFall(run, now, ev.type);
    }
    // wind: only a press on the beat counts; mashing blows you off
    if (ev.type === 'gust' && Math.abs(now - beatAt(ev, ev.got)) > ev.win) return startFall(run, now, 'gust');
    ev.got++;
    if (ev.got < ev.count) return 'progress';
    if (ev.type === 'slip') run.h = Math.max(run.start, run.h - 2);
    if (ev.type === 'rust') run.h = Math.max(run.start, run.h - 1);
    run.done.add(ev.i);
    run.lastEv = ev;
    run.ev = null;
    run.mode = 'climb';
    return 'save';
  }
  return 'ignore';
}

/** When beat k of a gust lands. */
export function beatAt(ev, k) { return ev.t0 + ev.lead + k * ev.beat; }

/** Advance timers. Returns 'fall' when an event ran out, 'down' when a fall ends,
 *  'caught' when a safe-mode slide ends and the climb goes on. */
export function update(run, now) {
  if ((run.mode === 'climb' || run.mode === 'event') && run.t0 !== null) {
    const s = run.crumble;
    if (s.t !== null) s.y += crumbleSpeed(run) * Math.max(0, now - s.t) / 1000;
    s.t = now;
    if (s.y >= run.h - 1) return startFall(run, now, 'crumble');
  } else run.crumble.t = null;
  if (run.mode === 'event' && run.ev.type === 'gust' && now > beatAt(run.ev, run.ev.got) + run.ev.win) return startFall(run, now, 'gust');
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
