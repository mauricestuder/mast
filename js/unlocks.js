// Things you earn: helmet colours and ghost colours. `test` gets the save (plus the run so far).
export const HELMETS = [
  { id: 'orange', name: 'Orange', color: '#ff8a1f' },
  { id: 'white', name: 'White', color: '#f2f0eb', need: 'Reach 100 m', test: (s) => s.reached >= 100 },
  { id: 'red', name: 'Red', color: '#e5392a', need: 'Reach 300 m', test: (s) => s.reached >= 300 },
  { id: 'blue', name: 'Blue', color: '#3b7dff', need: 'Combo of 50', test: (s) => s.bestCombo >= 50 },
  { id: 'green', name: 'Green', color: '#3ee08a', need: 'Play the daily tower on 3 days', test: (s) => s.dailyDays >= 3 },
  { id: 'black', name: 'Black', color: '#2a2a31', need: 'Score 20,000 in one run', test: (s) => s.bestScore >= 20000 },
  { id: 'purple', name: 'Purple', color: '#9b5cff', need: 'Reach the top in safe mode', test: (s) => s.safeWins >= 1 },
  { id: 'gold', name: 'Gold', color: '#ffc531', need: 'Reach the top', test: (s) => s.wins + s.randomWins + s.dailyWins >= 1 },
];
export const GHOSTS = [
  { id: 'ice', name: 'Ice', color: '#a8ecff' },
  { id: 'green', name: 'Green', color: '#7dffb0', need: 'Beat your ghost', test: (s) => s.ghostBeaten >= 1 },
  { id: 'pink', name: 'Pink', color: '#ff8ad8', need: 'Reach 200 m', test: (s) => s.reached >= 200 },
  { id: 'red', name: 'Red', color: '#ff6a5a', need: 'Fall 100 times', test: (s) => s.falls >= 100 },
  { id: 'gold', name: 'Gold', color: '#ffd84a', need: 'Score 50,000 in one run', test: (s) => s.bestScore >= 50000 },
];
export const isOpen = (save, it) => !it.test || save.unlocked.includes(it.id + ':' + (HELMETS.includes(it) ? 'h' : 'g'));
/** Unlock whatever `s` now earns; returns the newly unlocked items. */
export function checkUnlocks(save, s) {
  const out = [];
  for (const [list, t] of [[HELMETS, 'h'], [GHOSTS, 'g']]) for (const it of list) {
    const key = it.id + ':' + t;
    if (it.test && !save.unlocked.includes(key) && it.test(s)) { save.unlocked.push(key); out.push({ ...it, kind: t === 'h' ? 'HELMET' : 'GHOST' }); }
  }
  return out;
}
export const helmetColor = (id) => (HELMETS.find((h) => h.id === id) || HELMETS[0]).color;
export const ghostColor = (id) => (GHOSTS.find((h) => h.id === id) || GHOSTS[0]).color;
