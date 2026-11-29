const KEY = 'mast-save-v1';

const DEFAULTS = {
  best: 0, bestTime: 0, attempts: 0, safeBest: 0, safeBestTime: 0, safeWins: 0, falls: 0, holds: 0, reached: 0, wins: 0,
  settings: { volume: 0.8, shake: true, touch: 'auto', view: 'side', layout: null }, // layout: null = default, else { size, L, R, U, D: [x, y] as screen fractions }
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
