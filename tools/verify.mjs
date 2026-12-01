// Headless check: the tower can be climbed, and the rules punish what they should.
// Run: node mast/tools/verify.mjs
import { buildCourse, randomCourse, dailyCourse, TOP, ZONES, keyFor, EVENT_TYPES, spanAt } from '../js/course.js';
import { newRun, press, update, beatAt, multOf } from '../js/game.js';

const course = buildCourse();
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error('FAIL', msg); } };

// A perfect answer to the event running now: one press, or BRACE on each beat of a gust.
// Returns the time after the last press.
function answer(run, now) {
  while (run.mode === 'event') {
    const ev = run.ev;
    const t = ev.type === 'gust' || ev.type === 'swing' ? beatAt(ev, ev.got) : now + 120;
    ok(update(run, t) === null, `timer fired while answering ${ev.type} at ${run.h}`);
    const r = press(run, ev.need, t);
    ok(r !== 'fall', `answering ${ev.type} fell at ${run.h}`);
    if (r === 'fall') break;
    now = t;
  }
  return now;
}

// 1. A perfect climber reaches the top.
{
  const run = newRun(course);
  let now = 0, guard = 0;
  while (run.mode !== 'won' && guard++ < 5000) {
    now += 120;
    const r = press(run, keyFor(course, run.h + 1), now);
    ok(r !== 'fall', `perfect climb fell at ${run.h} (${run.cause})`);
    if (r === 'fall') break;
    if (r === 'event') now = answer(run, now);
    if (run.mode === 'falling') break;
  }
  ok(run.mode === 'won', 'perfect climb did not reach the top');
}

// 2. Wrong side = fall to 0.
{
  const run = newRun(course);
  const wrong = keyFor(course, 1) === 'L' ? 'R' : 'L';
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
for (const type of EVENT_TYPES) {
  ok(counts[type] > 0, `no ${type} events`);
  const i = course.events.findIndex((e) => e && e.type === type);
  const run = newRun(course, i - 1, true);
  ok(press(run, keyFor(course, i), 0) === 'event', `${type} did not start`);
  ok(update(run, run.ev.window + 1) === 'fall', `${type} did not time out`);
  ok(run.fall.to === i - 1, 'practice fall should return to the practice start');
}

// 4. Safe mode: a mistake drops 5 holds, then the climb goes on; the failed event fires again.
{
  const run = newRun(course, 0, false, true);
  for (let t = 0; run.h < 40; t += 10) { const r = press(run, keyFor(course, run.h + 1), t); if (r === 'event') t = answer(run, t); }
  const h = run.h, wrong = keyFor(course, h + 1) === 'L' ? 'R' : 'L';
  ok(press(run, wrong, 1000) === 'fall' && run.fall.to === h - 5, 'safe fall should drop 5');
  ok(update(run, 1000 + run.fall.dur) === 'caught' && run.mode === 'climb' && run.h === h - 5 && run.slips === 1, 'safe fall should be caught');
  const near = newRun(course, 0, false, true);
  ok(press(near, keyFor(course, 1) === 'L' ? 'R' : 'L', 0) === 'fall' && near.fall.to === 0, 'safe fall stops at 0');
  const i = course.events.findIndex((e) => e && e.type === 'bird');
  const ev = newRun(course, i - 1, false, true);
  press(ev, keyFor(course, i), 0); update(ev, ev.ev.window + 1); update(ev, 5000);
  for (let k = ev.h + 1; k < i; k++) press(ev, keyFor(course, k), 6000 + k);
  ok(press(ev, keyFor(course, i), 7000) === 'event', 'missed event should come back in safe mode');
}

// 5. Fixed buttons: a bird always needs DUCK (B), a gust always BRACE (G), whatever side they come from.
for (const type of ['bird', 'gust']) {
  for (const side of ['L', 'R']) {
    const i = course.events.findIndex((e) => e && e.type === type && e.side === side);
    if (i < 0) continue;
    const run = newRun(course, i - 1, true);
    press(run, keyFor(course, i), 0);
    ok(run.ev.need === (type === 'bird' ? 'B' : 'G'), `${type} from ${side} should need ${type === 'bird' ? 'B' : 'G'}`);
    ok(press(run, 'L', 500) === 'fall' || press(run, 'R', 500) === 'fall' || run.mode === 'falling', `${type}: L/R should not save you`);
  }
}

// 6. Wind on the beat: mashing fails, a missed beat fails, on-beat presses pass.
{
  const i = course.events.findIndex((e) => e && e.type === 'gust');
  const start = () => { const r = newRun(course, i - 1, true); press(r, keyFor(course, i), 0); return r; };
  const mash = start();
  let fell = false;
  for (let t = 100; t < 2000 && !fell; t += 60) fell = press(mash, 'G', t) === 'fall';
  ok(fell, 'mashing BRACE should blow you off');
  const late = start();
  press(late, 'G', beatAt(late.ev, 0));
  ok(update(late, beatAt(late.ev, 1) + late.ev.win + 1) === 'fall', 'a missed beat should blow you off');
  const good = start();
  answer(good, 0);
  ok(good.mode === 'climb' && good.done.has(i), 'on-beat bracing should get you through the gust');
  const early = start();
  ok(press(early, 'G', beatAt(early.ev, 0) - early.ev.win - 40) === 'fall', 'bracing too early should blow you off');
}

// 7. Random towers: different every seed, and each still has every kind of encounter and can be climbed.
{
  const a = buildCourse(1234), b = buildCourse(98765);
  ok(a.sides.join('') !== b.sides.join(''), 'random towers should differ');
  for (let n = 0; n < 30; n++) {
    const c = randomCourse();
    const types = new Set(c.events.filter(Boolean).map((e) => e.type));
    ok(types.size === EVENT_TYPES.length, 'a random tower lacks an encounter type');
    const run = newRun(c);
    let now = 0;
    while (run.mode !== 'won' && run.mode !== 'falling' && now < 1e7) {
      now += 120;
      if (press(run, keyFor(c, run.h + 1), now) === 'event') now = answer(run, now);
    }
    ok(run.mode === 'won', 'a random tower could not be climbed');
  }
}

// 8. New encounters: a swinging bar is grabbed on the beat (early = fall) and takes you up one;
//    debris is dodged with the arrow away from it; mirror spans swap the arrows; daily towers are stable.
{
  const i = course.events.findIndex((e) => e && e.type === 'swing');
  const s = () => { const r = newRun(course, i - 1, true); press(r, keyFor(course, i), 0); return r; };
  const early = s();
  ok(press(early, early.ev.need, beatAt(early.ev, 0) - early.ev.win - 30) === 'fall', 'grabbing a swinging bar early should drop you');
  const good = s();
  ok(press(good, good.ev.need, beatAt(good.ev, 0)) === 'save' && good.h === i + 1, 'grabbing a swinging bar on time should take you up');
  const late = s();
  ok(update(late, beatAt(late.ev, 0) + late.ev.win + 1) === 'fall', 'missing a swinging bar should drop you');
  const j = course.events.findIndex((e) => e && e.type === 'debris');
  const d = newRun(course, j - 1, true); press(d, keyFor(course, j), 0);
  ok(d.ev.need === (course.events[j].side === 'L' ? 'R' : 'L'), 'debris: dodge away from it');
  const d2 = newRun(course, j - 1, true); press(d2, keyFor(course, j), 0);
  ok(press(d2, course.events[j].side, 300) === 'fall', 'debris: moving toward it should hit you');
  const m = course.spans.find((sp) => sp.kind === 'mirror');
  ok(m && keyFor(course, m.from) !== course.sides[m.from], 'mirror span should swap the arrows');
  const mr = newRun(course, m.from - 1, true);
  ok(press(mr, course.sides[m.from], 0) === 'fall', 'in a mirror span the hold\'s own side is wrong');
  for (const sp of course.spans) if (sp.kind === 'mirror') for (let k = sp.from - 2; k <= sp.to + 1; k++) {
    const e = course.events[k];
    ok(!e || (e.type !== 'swing' && e.type !== 'debris'), 'no left/right encounter in a mirror span');
  }
  ok(dailyCourse('2026-12-01').sides.join('') === dailyCourse('2026-12-01').sides.join('') && dailyCourse('2026-12-01').sides.join('') !== dailyCourse('2026-12-02').sides.join(''), 'daily tower: same each day, new every day');
  for (const sp of course.spans) ok(spanAt(course, sp.from) === sp, 'spanAt');
}

// 9. Points: the combo grows only when you're fast, a pause breaks it, a fall resets it.
{
  const run = newRun(course);
  let t = 0;
  for (let k = 0; k < 15; k++) { t += 200; const r = press(run, keyFor(course, run.h + 1), t); if (r === 'event') t = answer(run, t); }
  ok(run.combo >= 15 && multOf(run.combo) >= 2, 'fast holds should build a combo');
  const sc = run.score;
  t += 1500; press(run, keyFor(course, run.h + 1), t);
  ok(run.combo === 1 && run.score > sc, 'a pause should break the combo');
  press(run, keyFor(course, run.h + 1) === 'L' ? 'R' : 'L', t + 100);
  ok(run.combo === 0, 'a fall resets the combo');
}

// 10. Zones.
for (const z of ZONES) ok(z.from < TOP, 'zone outside tower');

if (fails) { console.error(`${fails} check(s) failed`); process.exit(1); }
console.log('all checks passed');
