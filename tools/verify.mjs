// Headless check: the tower can be climbed, and the rules punish what they should.
// Run: node mast/tools/verify.mjs
import { buildCourse, TOP, ZONES } from '../js/course.js';
import { newRun, press, update } from '../js/game.js';

const course = buildCourse();
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error('FAIL', msg); } };

// 1. A perfect climber reaches the top.
{
  const run = newRun(course);
  let now = 0, guard = 0;
  while (run.mode !== 'won' && guard++ < 5000) {
    now += 120;
    const key = run.mode === 'event' ? run.ev.need : course.sides[run.h + 1];
    const r = press(run, key, now);
    ok(r !== 'fall', `perfect climb fell at ${run.h} (${run.cause})`);
    if (r === 'fall') break;
    ok(update(run, now) === null, 'timer fired during perfect climb');
  }
  ok(run.mode === 'won', 'perfect climb did not reach the top');
}

// 2. Wrong side = fall to 0.
{
  const run = newRun(course);
  const wrong = course.sides[1] === 'L' ? 'R' : 'L';
  ok(press(run, wrong, 0) === 'fall' && run.fall.to === 0, 'wrong key should fall to 0');
}

// 3. Every event type times out into a fall, and ignoring an event isn't possible.
const counts = {};
for (let i = 1; i <= TOP; i++) {
  const e = course.events[i];
  if (!e) continue;
  counts[e.type] = (counts[e.type] || 0) + 1;
}
console.log('events:', counts);
for (const type of ['slip', 'rust', 'gust', 'bird']) {
  ok(counts[type] > 0, `no ${type} events`);
  const i = course.events.findIndex((e) => e && e.type === type);
  const run = newRun(course, i - 1, true);
  ok(press(run, course.sides[i], 0) === 'event', `${type} did not start`);
  ok(update(run, run.ev.window + 1) === 'fall', `${type} did not time out`);
  ok(run.fall.to === i - 1, 'practice fall should return to the practice start');
}

// 4. Safe mode: a mistake drops 5 holds, then the climb goes on; the failed event fires again.
{
  const run = newRun(course, 0, false, true);
  for (let t = 0; run.h < 40; t += 10) { const r = press(run, course.sides[run.h + 1], t); if (r === 'event') for (let g = 0; run.mode === 'event'; g++) press(run, run.ev.need, t + 1 + g); }
  const h = run.h, wrong = course.sides[h + 1] === 'L' ? 'R' : 'L';
  ok(press(run, wrong, 1000) === 'fall' && run.fall.to === h - 5, 'safe fall should drop 5');
  ok(update(run, 1000 + run.fall.dur) === 'caught' && run.mode === 'climb' && run.h === h - 5 && run.slips === 1, 'safe fall should be caught');
  const near = newRun(course, 0, false, true);
  ok(press(near, course.sides[1] === 'L' ? 'R' : 'L', 0) === 'fall' && near.fall.to === 0, 'safe fall stops at 0');
  const i = course.events.findIndex((e) => e && e.type === 'bird');
  const ev = newRun(course, i - 1, false, true);
  press(ev, course.sides[i], 0); update(ev, ev.ev.window + 1); update(ev, 5000);
  for (let k = ev.h + 1; k < i; k++) press(ev, course.sides[k], 6000 + k);
  ok(press(ev, course.sides[i], 7000) === 'event', 'missed event should come back in safe mode');
}

// 5. Zones.
for (const z of ZONES) ok(z.from < TOP, 'zone outside tower');

if (fails) { console.error(`${fails} check(s) failed`); process.exit(1); }
console.log('all checks passed');
