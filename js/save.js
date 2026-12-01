const KEY = 'mast-save-v1';

const DEFAULTS = {
  best: 0, bestTime: 0, attempts: 0, safeBest: 0, safeBestTime: 0, safeWins: 0, randomBest: 0, randomBestTime: 0, randomWins: 0, randomTries: 0, falls: 0, holds: 0, reached: 0, wins: 0,
  ghosts: {}, // per kind: your best run as [ms since start, height] steps, replayed as a see-through ghost
  settings: { volume: 0.8, shake: true, touch: 'auto', view: 'side', layout: null, keys: null },
  // layout: null = default, else { size, L, R, U, D, B, G: [x, y] as screen fractions }
  // keys: null = DEFAULT_KEYS, else { L, R, U, D, B, G, pause, restart, view: [KeyboardEvent.code, ...] }
};

export function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULTS, ...s, settings: { ...DEFAULTS.settings, ...(s.settings || {}) } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function store(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* private mode: play without saving */ }
}

export function reset() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
