import { buildCourse, randomCourse, dailyCourse, setTower, TOP, TOP_FULL, ZONES, zoneAt } from './course.js';
import { HELMETS, GHOSTS, isOpen, checkUnlocks, helmetColor, ghostColor } from './unlocks.js';
import { newRun, press, update, speed, beatAt, multOf, comboLeft } from './game.js';
import { createRenderer } from './render.js';
import { initInput, setBindings, captureNext, cancelCapture, keyLabel, DEFAULT_KEYS, ACTIONS } from './input.js';
import * as sfx from './audio.js';
import * as storage from './save.js';

const $ = (id) => document.getElementById(id);
const course = buildCourse();
const save = storage.load();
sfx.setVolume(save.settings.volume);
setBindings(save.settings.keys);

let screen = 'menu';
let run = newRun(course);
let recordAtStart = save.best;
let pausedAt = 0, pausedTotal = 0;
let deadAt = 0;
let lastZone = 0, nextBeat = 0;
let bannerTimers = {};
let cineAt = 0; // finishing cutscene start (0 = none)

const clock = () => performance.now() - pausedTotal;
const renderer = createRenderer($('game'), { thunder: () => screen === 'play' && sfx.thunder(), clank: () => screen === 'play' && sfx.clank() });

// ---------------------------------------------------------------- screens
const SCREENS = ['menu', 'howto', 'practice', 'settings', 'keys', 'layout', 'pause', 'dead', 'win', 'locker'];
function show(name) {
  screen = name;
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== name);
  const inGame = name === 'play' || name === 'pause' || name === 'dead' || name === 'win';
  $('hud').classList.toggle('hidden', !inGame);
  updatePads();
  if (name === 'menu') fillMenu();
  if (name === 'practice') fillPractice();
  if (name === 'settings') fillSettings();
  if (name === 'locker') fillLocker();
  if (name !== 'keys') cancelCapture();
}

function updatePads() {
  const t = save.settings.touch;
  const want = t === 'on' || (t === 'auto' && matchMedia('(pointer: coarse)').matches);
  $('pads').classList.toggle('hidden', !((want && screen === 'play' && !cineAt) || screen === 'layout'));
  $('pads').classList.toggle('editing', screen === 'layout');
  applyLayout(screen === 'layout' && editLay ? editLay : undefined);
}

// ---------------------------------------------------------------- custom button layout
const PADS = ['L', 'R', 'U', 'D', 'B', 'G'];
const padEl = (k) => document.querySelector(`#pads [data-pad="${k}"]`);
function applyLayout(lay = save.settings.layout) {
  const pads = $('pads');
  pads.classList.toggle('custom', !!lay);
  if (!lay) { for (const k of PADS) padEl(k).style.cssText = ''; return; }
  pads.style.setProperty('--ps', lay.size);
  // a layout saved before a button existed: put that button where the default layout has it
  const missing = PADS.filter((k) => !lay[k]);
  if (missing.length) { const d = defaultLayout(); for (const k of missing) lay[k] = d[k]; }
  for (const k of PADS) { const el = padEl(k); el.style.setProperty('--x', lay[k][0] * 100 + '%'); el.style.setProperty('--y', lay[k][1] * 100 + '%'); }
}
// where the default layout puts each button right now, so editing starts from what you know
function defaultLayout() {
  const pads = $('pads'), was = pads.classList.contains('custom');
  pads.classList.remove('custom');
  const lay = { size: 1 };
  for (const k of PADS) {
    const el = padEl(k); el.style.cssText = '';
    const r = (el.querySelector('.ring') || el).getBoundingClientRect();
    lay[k] = [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight];
  }
  pads.classList.toggle('custom', was);
  return lay;
}
let editLay = null;
function openLayout() {
  show('layout'); // shows the pads first so the default positions can be measured
  editLay = save.settings.layout ? structuredClone(save.settings.layout) : defaultLayout();
  $('lSize').value = editLay.size;
  applyLayout(editLay);
}
$('sLayout').onclick = openLayout;
$('lSize').oninput = (e) => { editLay.size = +e.target.value; applyLayout(editLay); };
$('lReset').onclick = () => { save.settings.layout = null; applyLayout(null); editLay = defaultLayout(); $('lSize').value = 1; applyLayout(editLay); };
$('lDone').onclick = () => { save.settings.layout = editLay; storage.store(save); editLay = null; show('settings'); };
for (const k of PADS) {
  const el = padEl(k);
  el.addEventListener('pointerdown', (e) => {
    if (screen !== 'layout') return;
    el.setPointerCapture(e.pointerId); el.classList.add('dragging');
    const move = (ev) => {
      const half = el.offsetWidth * editLay.size / 2 + 4; // keep the whole button on screen
      const cl = (v, max) => Math.min(max - half, Math.max(half, v)) / max;
      editLay[k] = [cl(ev.clientX, innerWidth), cl(ev.clientY, innerHeight)];
      applyLayout(editLay);
    };
    move(e);
    const up = () => { el.classList.remove('dragging'); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
}

// ---------------------------------------------------------------- keyboard rebinding
const KEY_NAMES = { L: 'Left hold', R: 'Right hold', U: 'Catch ↑', D: 'Grab below ↓', B: 'Duck (bird)', G: 'Brace (wind)', pause: 'Pause', restart: 'Restart', view: 'Camera' };
const SLOTS = 2;
let editKeys = null;
const keysNow = () => ({ ...DEFAULT_KEYS, ...save.settings.keys }); // older saves have no keys for newer actions
/** label of the first key bound to an action, for hints */
const keyFor = (a) => keyLabel((keysNow()[a] || []).find(Boolean));
const coarse = () => matchMedia('(pointer: coarse)').matches;

function renderKeys(listen = null, moved = null) {
  const list = $('keyList');
  list.innerHTML = '';
  for (const a of ACTIONS) {
    const row = document.createElement('div');
    row.className = 'krow';
    row.innerHTML = `<span>${KEY_NAMES[a]}</span>`;
    const codes = editKeys[a];
    // Space is a third default for Catch: show every bound key, plus one empty box when there is room
    const n = Math.max(SLOTS, codes.filter(Boolean).length);
    for (let i = 0; i < n; i++) {
      const b = document.createElement('button');
      const code = codes[i];
      const isListen = listen && listen[0] === a && listen[1] === i;
      b.className = 'kslot' + (code ? '' : ' empty') + (isListen ? ' listen' : '') + (moved === a ? ' moved' : '');
      b.textContent = isListen ? 'PRESS…' : code ? keyLabel(code) : '+';
      b.onclick = () => listenSlot(a, i);
      row.appendChild(b);
    }
    list.appendChild(row);
  }
}
function listenSlot(a, i) {
  renderKeys([a, i]);
  captureNext((code) => {
    let moved = null;
    if (code === 'Escape') { renderKeys(); return; }
    if (code === 'Backspace' || code === 'Delete') editKeys[a][i] = null;
    else if (code !== 'Enter') {
      // one key, one job: take it off whatever had it
      for (const b of ACTIONS) {
        const j = editKeys[b].indexOf(code);
        if (j >= 0 && !(b === a && j === i)) { editKeys[b][j] = null; if (b !== a) moved = b; }
      }
      editKeys[a][i] = code;
    }
    editKeys[a] = tidy(editKeys[a]);
    renderKeys(null, moved);
  });
}
// keep the first slot filled when possible, and the list no longer than it needs to be
const tidy = (codes) => { const k = codes.filter(Boolean); while (k.length < SLOTS) k.push(null); return k; };
function openKeys() {
  editKeys = {};
  for (const a of ACTIONS) editKeys[a] = tidy([...(keysNow()[a] || [])]);
  show('keys');
  renderKeys();
}
$('sKeys').onclick = openKeys;
$('kReset').onclick = () => { cancelCapture(); editKeys = {}; for (const a of ACTIONS) editKeys[a] = tidy([...DEFAULT_KEYS[a]]); renderKeys(); };
$('kDone').onclick = () => {
  cancelCapture();
  const k = {};
  for (const a of ACTIONS) k[a] = editKeys[a].filter(Boolean);
  const same = ACTIONS.every((a) => k[a].join() === DEFAULT_KEYS[a].join());
  save.settings.keys = same ? null : k;
  storage.store(save);
  setBindings(save.settings.keys);
  fillKeyHints();
  show('settings');
};
const kbd = (a) => (keysNow()[a] || []).filter(Boolean).map((c) => `<kbd>${keyLabel(c)}</kbd>`).join('/') || '<kbd>—</kbd>';
function fillKeyHints() {
  $('howKeys').innerHTML = `Keyboard: ${kbd('L')} left, ${kbd('R')} right, ${kbd('U')} = ↑, ${kbd('D')} = ↓, ${kbd('B')} duck, ${kbd('G')} brace, ${kbd('restart')} restart, ${kbd('pause')}/<kbd>ESC</kbd> pause. Change them in Settings → Keyboard controls.`;
  $('deadKeys').textContent = `or press ${keyFor('L')} / ${keyFor('R')}`;
}
fillKeyHints();

const fmtTime = (ms) => (ms / 1000).toFixed(1) + ' s';
const fmtNum = (n) => Math.round(n).toLocaleString('en-US');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** A new day: today's daily tower starts with a clean slate. */
function refreshDaily() {
  const t = today();
  if (save.daily.date !== t || save.daily.top !== dailyCourse(t).top) { save.daily = { date: t, top: dailyCourse(t).top, best: 0, bestTime: 0, score: 0, tries: 0 }; delete save.ghosts.daily; }
}

function fillMenu() {
  $('mRec').textContent = save.best + ' m';
  $('mSafe').textContent = save.safeBest + ' m';
  $('mRandom').textContent = save.randomBest + ' m';
  $('mTime').textContent = save.bestTime ? fmtTime(save.bestTime) : '—';
  $('mAtt').textContent = save.attempts;
  $('mScore').textContent = fmtNum(save.bestScore);
  refreshDaily();
  $('mDaily').textContent = save.daily.tries ? `Today: ${save.daily.best} / ${save.daily.top} m · ${fmtNum(save.daily.score)} pts` : `Today: ${save.daily.top} m, same for everyone`;
  $('mNote').classList.toggle('hidden', !save.towerReset);
  useTower(course); run = newRun(course); // idle climber at the bottom behind the menu
}

function fillPractice() {
  const list = $('zoneList');
  list.innerHTML = '';
  ZONES.forEach((z, i) => {
    const b = document.createElement('button');
    b.className = 'btn';
    const open = save.reached >= z.from;
    b.disabled = !open;
    b.innerHTML = `<span>${i + 1}. ${z.name.toUpperCase()}</span><small>${open ? z.from + ' m' : 'reach ' + z.from + ' m'}</small>`;
    b.onclick = () => start(z.from, 'practice');
    list.appendChild(b);
  });
}

function fillSettings() {
  $('sVol').value = save.settings.volume;
  $('sShake').checked = save.settings.shake;
  $('sTouch').value = save.settings.touch;
  $('sView').value = save.settings.view;
  $('sGhost').checked = save.settings.ghost;
}
function setView(v) {
  save.settings.view = v === 'fp' ? 'fp' : 'side';
  storage.store(save);
  $('mView').textContent = save.settings.view === 'fp' ? 'FIRST PERSON' : 'SIDE VIEW';
  $('sView').value = save.settings.view;
}
const toggleView = () => setView(save.settings.view === 'fp' ? 'side' : 'fp');
setView(save.settings.view);
$('sView').onchange = (e) => setView(e.target.value);
$('mView').onclick = () => { sfx.unlock(); toggleView(); };
$('viewBtn').addEventListener('click', (e) => { e.currentTarget.blur(); toggleView(); });
$('sVol').oninput = (e) => { save.settings.volume = +e.target.value; sfx.setVolume(save.settings.volume); storage.store(save); };
$('sShake').onchange = (e) => { save.settings.shake = e.target.checked; storage.store(save); };
$('sGhost').onchange = (e) => { save.settings.ghost = e.target.checked; storage.store(save); };
$('sTouch').onchange = (e) => { save.settings.touch = e.target.value; storage.store(save); updatePads(); };
$('sReset').onclick = () => {
  if (!confirm('Reset your record, best time and all stats?')) return;
  storage.reset();
  Object.assign(save, storage.load());
  fillSettings();
};

document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
  sfx.unlock();
  const go = b.dataset.go;
  if (go === 'climb' || go === 'safe' || go === 'random' || go === 'daily') start(0, go);
  else if (go === 'restart') again();
  else if (go === 'menu') { finishRun(); unpause(); show('menu'); }
  else show(go);
}));
$('pauseBtn').addEventListener('click', () => pause());
$('resume').addEventListener('click', () => { unpause(); show('play'); });
$('dead').addEventListener('pointerdown', (e) => { if (e.target === $('dead') && clock() - deadAt > 400) again(); });

// ---------------------------------------------------------------- run flow
// kind: 'climb' (one mistake = back to 0), 'safe' (a mistake costs 5 holds), 'practice' (back to section start),
// 'random' (like climb, but a new random tower every attempt; its own record)
const kindOf = (r) => (r.daily ? 'daily' : r.random ? 'random' : r.safe ? 'safe' : r.practice ? 'practice' : 'climb');
const bestOf = (r) => (r.daily ? save.daily.best : r.random ? save.randomBest : r.safe ? save.safeBest : save.best);
const bestScoreOf = (r) => (r.daily ? save.daily.score : r.practice ? 0 : save.scores[kindOf(r)] || 0);
const ghostFor = (kind) => { const g = save.ghosts[kind]; return g && (kind !== 'daily' || g.date === today()) ? g : null; };
const again = () => start(run.start, kindOf(run));

function start(from, kind) {
  endCine(false);
  finishRun();
  const practice = kind === 'practice', safe = kind === 'safe', random = kind === 'random', daily = kind === 'daily';
  if (daily) refreshDaily();
  const c = random ? randomCourse() : daily ? dailyCourse(save.daily.date) : course;
  useTower(c);
  run = newRun(c, from, practice, safe);
  run.random = random; run.daily = daily;
  run.trace = [[0, from]];
  run.splits = []; run.warned = new Set();
  splitRef = practice ? null : ghostFor(kind);
  ghostRun = save.settings.ghost ? splitRef : null;
  recordAtStart = practice ? 0 : bestOf(run);
  scoreAtStart = bestScoreOf(run);
  save.towerReset = false;
  if (kind === 'climb') save.attempts++;
  if (random) save.randomTries++;
  if (daily) { if (!save.daily.tries) save.dailyDays++; save.daily.tries++; }
  storage.store(save);
  lastZone = zoneAt(from);
  $('prompt').classList.add('hidden');
  $('attL').textContent = safe ? 'SLIPS' : random ? 'TOWER' : daily ? 'TRY' : 'ATTEMPT';
  $('attV').textContent = practice ? 'PRACTICE' : safe ? '0' : random ? '#' + save.randomTries : daily ? save.daily.tries : save.attempts;
  $('recV').textContent = practice ? 'PRACTICE'
    : daily ? 'DAILY TOWER' + (save.daily.best ? ' · ▲ ' + save.daily.best + ' m' : '')
    : safe ? 'SAFE MODE' + (save.safeBest ? ' · ▲ ' + save.safeBest + ' m' : '')
    : random ? 'RANDOM TOWER' + (save.randomBest ? ' · ▲ ' + save.randomBest + ' m' : '')
    : (save.best ? '▲ RECORD ' + save.best + ' m' : '');
  hint(from === 0 && save.attempts <= 3 && kind === 'climb' ? (coarse() ? 'TAP ← / → FOR THE GREEN HOLD' : `PRESS ${keyFor('L')} / ${keyFor('R')} FOR THE GREEN HOLD`) : '');
  show('play');
  banner('zoneBanner', 1600, ZONES[lastZone], lastZone);
}

/** Store stats from the run in progress (called on fall, win, quit). */
function finishRun() {
  if (run.saved) return;
  run.saved = true;
  save.reached = Math.max(save.reached, run.maxH);
  if (run.daily) {
    save.daily.best = Math.max(save.daily.best, Math.min(TOP, run.maxH));
    save.daily.score = Math.max(save.daily.score, run.score);
  } else if (run.random) save.randomBest = Math.max(save.randomBest, Math.min(TOP, run.maxH));
  else if (run.safe) save.safeBest = Math.max(save.safeBest, Math.min(TOP, run.maxH));
  else if (!run.practice) save.best = Math.max(save.best, Math.min(TOP, run.maxH));
  if (!run.practice && !run.daily) save.scores[kindOf(run)] = Math.max(save.scores[kindOf(run)] || 0, run.score);
  if (!run.practice) save.bestScore = Math.max(save.bestScore, run.score);
  save.bestCombo = Math.max(save.bestCombo, run.bestCombo);
  // the ghost: keep this run if it beats the one stored (a win beats any height; faster wins beat slower)
  if (!run.practice && run.t0 !== null && run.trace) {
    const kind = kindOf(run), won = run.mode === 'won', g = ghostFor(kind);
    const score = (w, h, t) => (w ? 1e7 - t : h);
    if (!g || score(won, run.maxH, run.time) > score(g.won, g.maxH, g.time)) {
      const end = won ? run.time : run.fall ? run.fall.t0 - run.t0 : performance.now() - run.t0;
      save.ghosts[kind] = { trace: run.trace, won, maxH: run.maxH, time: won ? run.time : 0, end: Math.round(end), date: kind === 'daily' ? save.daily.date : undefined };
      if (g) save.ghostBeaten++;
    }
  }
  unlocks();
  storage.store(save);
}

function pause() {
  if (screen !== 'play') return;
  pausedAt = performance.now();
  show('pause');
}
function unpause() {
  if (pausedAt) { pausedTotal += performance.now() - pausedAt; pausedAt = 0; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function hint(text) {
  $('hint').textContent = text;
  $('hint').classList.toggle('hidden', !text);
}

function banner(id, ms, zone, zi) {
  if (zone) { $('zoneNum').textContent = `SECTION ${zi + 1} / ${ZONES.length}`; $('zoneName').textContent = zone.name.toUpperCase(); }
  const el = $(id);
  el.classList.add('show');
  clearTimeout(bannerTimers[id]);
  bannerTimers[id] = setTimeout(() => el.classList.remove('show'), ms);
}

const EV_TEXT = {
  slip: ['SLIP!', 'CATCH YOURSELF'],
  rust: ['RUNG BREAKS!', 'GRAB THE ONE BELOW'],
  gust: ['GUST!', 'BRACE ON THE BEAT'],
  bird: ['BIRD!', 'DUCK'],
  debris: ['DEBRIS!', 'SWING AWAY FROM IT'],
};
const ARROW = { L: '←', R: '→', U: '↑', D: '↓', B: 'DUCK', G: 'BRACE' };
const CAUSE = {
  wrong: 'WRONG HOLD', slip: 'YOU SLIPPED', rust: 'THE RUNG BROKE', gust: 'BLOWN OFF', bird: 'HIT BY A BIRD',
  debris: 'HIT BY DEBRIS',
};

let ticked = 0; // beats of the current gust already ticked
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function handle(r, now) {
  if (!r || r === 'ignore') return;
  if (run.trace && run.t0 !== null && run.trace[run.trace.length - 1][1] !== run.h && run.mode !== 'falling' && run.mode !== 'down')
    run.trace.push([Math.round((run.mode === 'won' ? run.t0 + run.time : now) - run.t0), run.h]);
  renderer.onResult(r, run);
  const lvl = run.h / TOP;
  if (r === 'grab' || r === 'event' || r === 'win') {
    sfx.grab(lvl);
    save.holds++;
    if ($('hint').textContent) hint('');
    if (!run.practice && recordAtStart > 0 && !run.recordPassed && run.h > recordAtStart) {
      run.recordPassed = true;
      sfx.record();
      renderer.onResult('record', run);
      banner('recBanner', 1800);
    }
    const z = zoneAt(run.h);
    if (z !== lastZone && run.h === ZONES[z].from + 1) { lastZone = z; sfx.zone(); banner('zoneBanner', 2200, ZONES[z], z); split(ZONES[z].from, ZONES[z].name, now); }
    spanNotice();
    if (!run.practice) unlocks();
  }
  if (r === 'win') split(TOP, 'The top', run.t0 + run.time);
  if (r === 'event') {
    const ev = run.ev, [t, s] = EV_TEXT[ev.type];
    sfx.alarm(ev.type);
    $('pT').textContent = t; $('pS').textContent = s; $('pK').textContent = coarse() ? ARROW[ev.need] : keyFor(ev.need);
    $('pK').parentElement.classList.toggle('word', $('pK').textContent.length > 2);
    $('prompt').classList.toggle('beat', ev.type === 'gust');
    ticked = 0;
    $('pN').textContent = ev.count > 1 ? '×' + ev.count : '';
    $('pN').classList.toggle('hidden', ev.count <= 1);
    const p = $('prompt'); p.classList.remove('hidden', 'pop'); void p.offsetWidth; p.classList.add('pop');
    document.querySelectorAll('[data-pad]').forEach((m) => m.classList.toggle('want', m.dataset.pad === ev.need));
  }
  if (r === 'progress' || (r === 'save' && run.lastEv && run.lastEv.type === 'gust')) {
    const k = $('pK').parentElement; k.classList.remove('hit'); void k.offsetWidth; k.classList.add('hit');
  }
  if (r === 'progress') {
    sfx.progress();
    const left = run.ev.count - run.ev.got;
    $('pN').textContent = '×' + left;
  }
  if (r === 'save' || r === 'fall' || r === 'win') {
    $('prompt').classList.add('hidden');
    document.querySelectorAll('[data-pad]').forEach((m) => m.classList.remove('want'));
  }
  if (r === 'save') sfx.save();
  if (r === 'fall') {
    save.falls++;
    combo.className = 'broke';
    if (run.safe) sfx.slide();
    else { sfx.fall(); finishRun(); }
  }
  if (r === 'caught') {
    $('attV').textContent = run.slips;
    hint(`${CAUSE[run.cause] || 'SLIPPED'} · −${run.fall.from - run.fall.to} m`);
  }
  if (r === 'down') {
    sfx.thud();
    deadAt = now;
    const h = run.fall.from;
    $('dTitle').textContent = run.practice ? 'BACK TO THE START' : 'YOU FELL';
    $('dCause').textContent = CAUSE[run.cause] || '';
    $('dHeight').textContent = h + ' m';
    $('dFill').style.width = (h / TOP * 100) + '%';
    $('dRecMark').style.display = run.practice || !recordAtStart ? 'none' : '';
    $('dRecMark').style.left = (recordAtStart / TOP * 100) + '%';
    $('dPct').textContent = Math.floor(h / TOP * 100) + '% OF THE TOWER';
    $('dRec').textContent = run.practice ? 'PRACTICE: ' + ZONES[zoneAt(run.start)].name.toUpperCase()
      : h > recordAtStart ? 'NEW RECORD!' : `${run.daily ? 'TODAY\'S ' : run.random ? 'RANDOM ' : ''}RECORD ${bestOf(run)} m · ${Math.max(0, bestOf(run) - h)} m SHORT`;
    $('dScore').innerHTML = scoreLine();
    $('dShare').classList.toggle('hidden', !run.daily);
    show('dead');
  }
  if (r === 'win') {
    sfx.win();
    if (run.random) {
      save.randomWins++;
      if (!save.randomBestTime || run.time < save.randomBestTime) { save.randomBestTime = run.time; run.newBestTime = true; }
    } else if (run.safe) {
      save.safeWins++;
      if (!save.safeBestTime || run.time < save.safeBestTime) { save.safeBestTime = run.time; run.newBestTime = true; }
    } else if (run.daily) {
      save.dailyWins++;
      if (!save.daily.bestTime || run.time < save.daily.bestTime) { save.daily.bestTime = run.time; run.newBestTime = true; }
    } else if (!run.practice) {
      save.wins++;
      if (!save.bestTime || run.time < save.bestTime) { save.bestTime = run.time; run.newBestTime = true; }
    }
    finishRun();
    $('wTime').textContent = fmtTime(run.time);
    $('wScore').innerHTML = scoreLine();
    $('wSplits').innerHTML = run.splits.map((p) => `<div><span>${p.name.toUpperCase()}</span><b>${fmtTime(p.t)}</b>${p.d === null ? '<i></i>' : `<i class="${p.d <= 0 ? 'up' : 'down'}">${p.d <= 0 ? '−' : '+'}${(Math.abs(p.d) / 1000).toFixed(1)}</i>`}</div>`).join('');
    $('wShare').classList.toggle('hidden', !run.daily);
    $('wInfo').textContent = run.practice ? 'PRACTICE RUN'
      : run.daily ? 'DAILY TOWER' + (run.newBestTime ? ' · NEW BEST TIME TODAY!' : ` · TODAY'S BEST ${fmtTime(save.daily.bestTime)}`)
      : run.random ? 'RANDOM TOWER' + (run.newBestTime ? ' · NEW BEST TIME!' : ` · BEST ${fmtTime(save.randomBestTime)}`)
      : run.safe ? `SAFE MODE · ${run.slips} SLIP${run.slips === 1 ? '' : 'S'}` + (run.newBestTime ? ' · NEW BEST TIME!' : ` · BEST ${fmtTime(save.safeBestTime)}`) : (run.newBestTime ? 'NEW BEST TIME! · ' : `BEST ${fmtTime(save.bestTime)} · `) + `ATTEMPT ${save.attempts}`;
    startCine(now);
  }
}

// ---------------------------------------------------------------- points, splits, spans, unlocks
const combo = $('combo');
let shownMult = 1, splitRef = null, scoreAtStart = 0;
function scoreLine() {
  return `<b>${fmtNum(run.score)}</b> PTS · BEST COMBO ${run.bestCombo}` + (run.practice ? '' : run.score > scoreAtStart ? ' · <span class="new">NEW BEST SCORE!</span>' : ` · BEST ${fmtNum(scoreAtStart)}`);
}
/** Section time vs. your best run (its ghost), shown under the section banner. */
function split(h, name, at) {
  if (run.practice || run.t0 === null) return;
  const t = at - run.t0;
  let ref = null;
  if (splitRef) { const e = splitRef.trace.find((p) => p[1] >= h); if (e && (h < TOP || splitRef.won)) ref = e[0]; }
  const d = ref === null ? null : t - ref;
  run.splits.push({ name, t, d });
  $('splitV').innerHTML = `${fmtTime(t)}` + (d === null ? '' : ` <i class="${d <= 0 ? 'up' : 'down'}">${d <= 0 ? '−' : '+'}${(Math.abs(d) / 1000).toFixed(1)} s</i>`);
  if (h < TOP) banner('splitV', 2600);
}
const SPAN_TEXT = { dark: ['LIGHTS OUT AHEAD', 'HEADLAMP ONLY', 'LIGHTS BACK ON'] };
function spanNotice() {
  for (const sp of run.course.spans || []) {
    const key = sp.from;
    if (run.h >= sp.from - 5 && run.h < sp.from && !run.warned.has(key)) {
      run.warned.add(key);
      const [a, b] = SPAN_TEXT[sp.kind];
      $('spanBanner').innerHTML = `${a}<small>${b}</small>`; $('spanBanner').className = 'banner ' + sp.kind;
      banner('spanBanner', 2400); sfx.alarm('slip');
    }
    if (run.h === sp.to + 1 && !run.warned.has(-key)) {
      run.warned.add(-key);
      $('spanBanner').innerHTML = SPAN_TEXT[sp.kind][2]; $('spanBanner').className = 'banner';
      banner('spanBanner', 1400);
    }
  }
}
function unlocks() {
  const view = { ...save, reached: Math.max(save.reached, run.maxH), bestCombo: Math.max(save.bestCombo, run.bestCombo), bestScore: run.practice ? save.bestScore : Math.max(save.bestScore, run.score) };
  const got = checkUnlocks(save, view);
  if (!got.length) return;
  storage.store(save);
  const it = got[got.length - 1];
  $('unlockBanner').innerHTML = `<i style="background:${it.color}"></i>UNLOCKED: ${it.name.toUpperCase()} ${it.kind}<small>MENU → LOCKER</small>`;
  banner('unlockBanner', 2600);
  sfx.record();
}

// ---------------------------------------------------------------- locker
function fillLocker() {
  for (const [list, el, key] of [[HELMETS, 'lkHelmets', 'helmet'], [GHOSTS, 'lkGhosts', 'ghostColor']]) {
    const box = $(el); box.innerHTML = '';
    for (const it of list) {
      const open = isOpen(save, it), b = document.createElement('button');
      b.className = 'swatch' + (save.settings[key] === it.id ? ' on' : '') + (open ? '' : ' locked');
      b.innerHTML = `<i style="background:${it.color}"></i><span>${it.name}</span><small>${open ? (save.settings[key] === it.id ? 'WEARING' : '') : '🔒 ' + it.need}</small>`;
      b.disabled = !open;
      b.onclick = () => { save.settings[key] = it.id; storage.store(save); fillLocker(); };
      box.appendChild(b);
    }
  }
}

// ---------------------------------------------------------------- daily share
async function share() {
  const d = save.daily, won = d.bestTime > 0;
  const text = `MAST daily tower ${d.date}: ${won ? 'TOP in ' + fmtTime(d.bestTime) : d.best + ' m'} · ${fmtNum(d.score)} pts (${d.tries} ${d.tries === 1 ? 'try' : 'tries'})\nhttps://mauricestuder.github.io/mast/`;
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
    await navigator.clipboard.writeText(text);
    $('unlockBanner').textContent = 'COPIED · PASTE IT TO YOUR FRIENDS'; banner('unlockBanner', 2000);
  } catch { /* cancelled */ }
}
$('dShare').onclick = share; $('wShare').onclick = share;

// ---------------------------------------------------------------- finishing cutscene
const CINE_MS = 6800;
function startCine(now) {
  cineAt = now;
  $('cineSub').textContent = run.practice ? 'PRACTICE RUN' : run.daily ? 'DAILY TOWER' : run.random ? 'RANDOM TOWER' : run.safe ? 'SAFE MODE' : 'ATTEMPT ' + save.attempts;
  $('cine').classList.remove('hidden');
  void $('cine').offsetWidth;
  $('cine').classList.add('on');
  $('hud').classList.add('fade');
  updatePads();
}
function endCine(toWin = true) {
  if (!cineAt) return;
  cineAt = 0;
  $('cine').classList.remove('on');
  $('cine').classList.add('hidden');
  $('hud').classList.remove('fade');
  if (toWin && screen === 'play') show('win');
  else updatePads();
}
$('cine').addEventListener('pointerdown', () => { if (clock() - cineAt > 600) endCine(); });

initInput((k, t) => {
  sfx.unlock();
  const now = clock();
  if (cineAt) { if (now - cineAt > 600) endCine(); return; }
  if (screen === 'play') handle(press(run, k, now), now);
  else if (screen === 'dead' && (k === 'L' || k === 'R') && now - deadAt > 400) again();
}, (cmd) => {
  if (cmd === 'pause') { if (screen === 'play') pause(); else if (screen === 'pause') { unpause(); show('play'); } }
  if (cmd === 'restart' && (screen === 'play' || screen === 'dead' || screen === 'win' || screen === 'pause')) { unpause(); again(); }
  if (cmd === 'view') { toggleView(); return; }
  if (cmd === 'enter' && cineAt) { endCine(); return; }
  if (cmd === 'enter') { sfx.unlock(); if (screen === 'menu') start(0, 'climb'); else if (screen === 'dead' || screen === 'win') again(); }
});

// ---------------------------------------------------------------- loop
let last = performance.now();
let shown = {};
function setText(id, v) { if (shown[id] !== v) { shown[id] = v; $(id).textContent = v; } }

// ---------------------------------------------------------------- ghost
let ghostRun = null;
/** Where the ghost of your best is now: { h (eased), hi (hold), grabT, side, alpha }, or null. */
function ghostAt(now) {
  const g = ghostRun;
  if (!g || screen !== 'play' && screen !== 'pause') return null;
  const T = run.t0 === null ? 0 : (run.mode === 'won' ? run.time : (screen === 'pause' ? pausedAt - pausedTotal : now) - run.t0);
  const tr = g.trace;
  let lo = 0, hi = tr.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tr[m][0] <= T) lo = m; else hi = m - 1; }
  const [t1, h1] = tr[lo], prev = lo > 0 ? tr[lo - 1][1] : h1;
  const e = clamp01((T - t1) / 150); // a quick pull up to each new hold
  let h = prev + (h1 - prev) * (1 - (1 - e) * (1 - e)), alpha = 1;
  if (!g.won && T > g.end) { const k = clamp01((T - g.end) / 600); h -= k * k * 25; alpha = 1 - k; } // it fell here
  if (g.won && T > g.end) alpha = 1 - clamp01((T - g.end) / 800);
  return { h, hi: h1, grabT: now - (T - t1), side: run.course.sides[h1] || 'R', alpha, at: h1 };
}

function adrenaline() {
  if (screen !== 'play' || run.mode === 'down') return 0;
  let a = 0;
  if (!run.practice && recordAtStart > 25) a = Math.max(0, 1 - Math.max(0, recordAtStart - run.h) / 40);
  return Math.max(a, Math.min(1, Math.max(0, (run.h - 430) / 170)));
}

function frame(t) {
  requestAnimationFrame(frame); // first, so an error in one frame can't stop the game for good
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  const now = clock();
  if (screen === 'play') handle(update(run, now), now);
  if (cineAt && now - cineAt > CINE_MS) endCine();

  const adren = adrenaline();
  const gh = ghostAt(now);
  renderer.draw(run, screen === 'pause' ? pausedAt - pausedTotal : now, screen === 'pause' ? 0 : dt, { record: recordAtStart, adren, shake: save.settings.shake, view: save.settings.view, ghost: gh,
    helmet: helmetColor(save.settings.helmet), ghostColor: ghostColor(save.settings.ghostColor) });
  sfx.wind(run.h / TOP, run.mode === 'event' && run.ev.type === 'gust');

  if (screen === 'play' && adren > 0.15 && run.mode !== 'falling' && now > nextBeat) {
    sfx.heartbeat(0.4 + adren * 0.6);
    nextBeat = now + 60000 / (75 + adren * 105);
  }

  if (screen === 'play' || screen === 'dead' || screen === 'win') {
    const shownH = Math.max(0, Math.round(renderer.height));
    setText('altV', String(shownH));
    setText('hpsV', String(speed(run, now)));
    setText('timeV', run.t0 === null ? '0.0' : ((run.mode === 'won' ? run.time : (run.mode === 'climb' || run.mode === 'event' || run.safe) ? now - run.t0 : (run.fall ? run.fall.t0 - run.t0 : 0)) / 1000).toFixed(1));
    setText('zoneV', ZONES[zoneAt(run.h)].name.toUpperCase());
    setText('scoreV', fmtNum(run.score));
    const m = multOf(run.combo), left = comboLeft(run, now);
    if (m !== shownMult) { shownMult = m; $('comboX').textContent = '×' + m; if (m > 1) { combo.className = ''; void combo.offsetWidth; combo.className = 'pop'; } }
    setText('comboN', run.combo > 1 ? run.combo + ' COMBO' : 'CLIMB FAST FOR A COMBO');
    $('comboBar').style.width = (left * 100) + '%';
    combo.classList.toggle('hot', m >= 3);
    combo.classList.toggle('idle', run.combo < 2);
    const pct = Math.min(1, shownH / TOP) * 100;
    $('barFill').style.width = pct + '%';
    setText('progPct', Math.floor(pct) + '%');
    const rec = run.practice ? 0 : recordAtStart;
    $('barRec').style.display = rec > 0 ? '' : 'none';
    $('barRec').style.left = (rec / TOP * 100) + '%';
    $('barGhost').style.display = gh && gh.alpha > 0 ? '' : 'none';
    if (gh) $('barGhost').style.left = (clamp01(gh.h / TOP) * 100) + '%';
    const d = gh && run.t0 !== null && gh.alpha > 0 ? run.h - gh.at : null;
    setText('ghostV', d === null ? '' : d === 0 ? 'LEVEL WITH YOUR BEST' : `${d > 0 ? '+' : '−'}${Math.abs(d)} m ${d > 0 ? 'AHEAD OF' : 'BEHIND'} YOUR BEST`);
    $('ghostV').className = 'ghost ' + (d > 0 ? 'up' : d < 0 ? 'down' : '');
    if (run.mode === 'event') $('pBar').style.width = Math.max(0, 100 - (now - run.ev.t0) / run.ev.window * 100) + '%';
    if (run.mode === 'event' && run.ev.type === 'gust') {
      // the ring closes in on the key and lands on the beat: press then
      const ev = run.ev, at = beatAt(ev, ev.got), span = ev.got ? ev.beat : ev.lead;
      const k = clamp01(1 - (at - now) / span);
      $('pRing').style.transform = `scale(${1 + (1 - k) * 0.8})`;
      $('pRing').style.opacity = 0.35 + 0.65 * k;
      while (ticked < ev.count && now >= beatAt(ev, ticked)) { ticked++; sfx.tick(); }
    }
  }
}

/** Switch to a tower's height (the daily one is 200-300 m) and redo the section marks on the progress bar. */
function useTower(c) {
  setTower(c.top || TOP_FULL);
  $('progTop').textContent = TOP; $('altTop').textContent = '/ ' + TOP + ' m'; $('cineTop').textContent = TOP + ' M · THE TOP'; $('wTop').textContent = TOP + ' m. The whole tower.';
  for (const b of [...$('progTrack').querySelectorAll('b')]) b.remove();
  for (const z of ZONES.slice(1)) {
    const b = document.createElement('b');
    b.style.left = (z.from / TOP * 100) + '%';
    $('progTrack').appendChild(b);
  }
}
useTower(course);

show('menu');
requestAnimationFrame(frame);

// Test hook: ?debug exposes the run so automated checks can play the tower.
if (location.search.includes('debug')) window.__mast = { get run() { return run; }, get screen() { return screen; }, save };
