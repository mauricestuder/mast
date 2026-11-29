// Keyboard + touch → 'L' | 'R' | 'U' | 'D' | 'B' (duck: bird) | 'G' (brace: wind) and a few commands.
// Keyboard keys can be rebound.
export const DEFAULT_KEYS = {
  L: ['ArrowLeft', 'KeyA'], R: ['ArrowRight', 'KeyD'], U: ['ArrowUp', 'KeyW', 'Space'], D: ['ArrowDown', 'KeyS'],
  B: ['KeyE'], G: ['KeyQ'],
  pause: ['KeyP'], restart: ['KeyR'], view: ['KeyV'],
};
export const ACTIONS = ['L', 'R', 'U', 'D', 'B', 'G', 'pause', 'restart', 'view'];
const DIRS = new Set(['L', 'R', 'U', 'D', 'B', 'G']);

let keymap = {};     // code -> action
let capture = null;  // while rebinding: the next key goes here instead of the game

/** keys: { action: [code, ...] } or null for the defaults */
export function setBindings(keys) {
  const k = keys || DEFAULT_KEYS;
  keymap = {};
  for (const a of ACTIONS) for (const c of k[a] || []) if (c) keymap[c] = a;
  // keys saved before an action existed: give it its default keys, unless they're already used
  for (const a of ACTIONS) if (!k[a]) for (const c of DEFAULT_KEYS[a]) if (!keymap[c]) keymap[c] = a;
}

/** Hand the next key press to cb(code) instead of the game. */
export function captureNext(cb) { capture = cb; }
export function cancelCapture() { capture = null; }

const NAMES = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'SPACE', Escape: 'ESC', Enter: 'ENTER',
  ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL', AltLeft: 'L-ALT', AltRight: 'R-ALT',
  MetaLeft: 'L-CMD', MetaRight: 'R-CMD', Tab: 'TAB', CapsLock: 'CAPS', Comma: ',', Period: '.', Slash: '/', Semicolon: ';',
  Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', IntlBackslash: '<',
};
/** Short label for a KeyboardEvent.code, e.g. KeyA → A, ArrowLeft → ←. */
export function keyLabel(code) {
  if (!code) return '—';
  if (NAMES[code]) return NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return 'NUM ' + code.slice(6).toUpperCase();
  return code.toUpperCase();
}

export function initInput(onKey, onCmd) {
  window.addEventListener('keydown', (e) => {
    if (capture) {
      e.preventDefault();
      if (e.repeat) return;
      const cb = capture; capture = null; cb(e.code);
      return;
    }
    if (e.repeat) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !keymap[e.code]) return;
    const a = keymap[e.code];
    if (a && DIRS.has(a)) { e.preventDefault(); onKey(a, performance.now()); return; }
    if (a) { e.preventDefault(); onCmd(a); return; }
    // always on, so a bad rebind can never lock you out
    if (e.code === 'Escape') onCmd('pause');
    else if (e.code === 'Enter') onCmd('enter');
  });

  // Touch: each on-screen pad is its own button so several fingers work at once.
  document.querySelectorAll('[data-pad]').forEach((el) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.classList.add('down');
      el.classList.remove('tap'); void el.offsetWidth; el.classList.add('tap'); // restart the ripple
      onKey(el.dataset.pad, performance.now());
    });
    const up = () => el.classList.remove('down');
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  });
}
