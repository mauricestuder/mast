// Keyboard + touch → 'L' | 'R' | 'U' | 'D' and a few commands.
const KEYMAP = {
  ArrowLeft: 'L', KeyA: 'L', ArrowRight: 'R', KeyD: 'R',
  ArrowUp: 'U', KeyW: 'U', Space: 'U', ArrowDown: 'D', KeyS: 'D',
};

export function initInput(onKey, onCmd) {
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const k = KEYMAP[e.code];
    if (k) { e.preventDefault(); onKey(k, performance.now()); return; }
    if (e.code === 'Escape' || e.code === 'KeyP') onCmd('pause');
    else if (e.code === 'KeyR') onCmd('restart');
    else if (e.code === 'Enter') onCmd('enter');
    else if (e.code === 'KeyV') onCmd('view');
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
