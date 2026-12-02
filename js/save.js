const KEY = 'mast-save-v1';
const COURSE_V = 3; // bump when the fixed tower changes: its records and ghosts no longer fit

const DEFAULTS = {
  best: 0, bestTime: 0, attempts: 0, safeBest: 0, safeBestTime: 0, safeWins: 0, randomBest: 0, randomBestTime: 0, randomWins: 0, randomTries: 0, falls: 0, holds: 0, reached: 0, wins: 0,
  ghosts: {}, // per kind: your best run as [ms since start, height] steps, replayed as a see-through ghost
  scores: { climb: 0, safe: 0, random: 0 }, bestScore: 0, bestCombo: 0, ghostBeaten: 0,
  daily: { date: '', best: 0, bestTime: 0, score: 0, tries: 0 }, dailyDays: 0, dailyWins: 0,
  unlocked: [], courseV: COURSE_V,
  settings: { volume: 0.8, shake: true, touch: 'auto', view: 'side', layout: null, keys: null, ghost: true, helmet: 'orange', ghostColor: 'ice' },
  // layout: null = default, else { size, L, R, U, D, B, G: [x, y] as screen fractions }
  // keys: null = DEFAULT_KEYS, else { L, R, U, D, B, G, pause, restart, view: [KeyboardEvent.code, ...] }
};

export function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    const d = structuredClone(DEFAULTS);
    const out = { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) }, scores: { ...d.scores, ...(s.scores || {}) }, daily: { ...d.daily, ...(s.daily || {}) } };
    if (s.best !== undefined && s.courseV !== COURSE_V) { // the tower changed: its records start over
      Object.assign(out, { best: 0, bestTime: 0, safeBest: 0, safeBestTime: 0, courseV: COURSE_V });
      delete out.ghosts.climb; delete out.ghosts.safe;
      out.scores.climb = 0; out.scores.safe = 0;
      out.towerReset = true;
    }
    return out;
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function store(data) {
  try { const { towerReset, ...d } = data; localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private mode: play without saving */ }
}

export function reset() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
