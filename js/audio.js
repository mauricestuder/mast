// All sound is synthesized: no audio files.
let ctx = null, master = null, windGain = null, windFilter = null, noiseBuf = null, strainGain = null;
let volume = 0.8;

export function setVolume(v) { volume = v; if (master) master.gain.value = v; }

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = volume; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6; }
  // endless wind bed
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 400; windFilter.Q.value = 0.7;
  windGain = ctx.createGain(); windGain.gain.value = 0;
  src.connect(windFilter).connect(windGain).connect(master); src.start();
  // the mast groaning as bars tear off below you
  const s2 = ctx.createBufferSource(); s2.buffer = noiseBuf; s2.loop = true; s2.playbackRate.value = 0.5;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 170; bp.Q.value = 4;
  strainGain = ctx.createGain(); strainGain.gain.value = 0;
  s2.connect(bp).connect(strainGain).connect(master); s2.start();
}

/** 0..1: how close the falling bars are. */
export function strain(k) {
  if (!ctx) return;
  strainGain.gain.setTargetAtTime(k * k * 0.6, ctx.currentTime, 0.2);
}

/** A bar snapping off its pole; k = 0..1 how close to you. */
export function snap(k) {
  if (!ctx || k <= 0.02) return;
  tone(1900 + Math.random() * 600, 'square', 0.05 * k, 0.04);
  tone(420, 'triangle', 0.12 * k, 0.3, 0.01, 140);
  noise(2600, 2, 0.18 * k, 0.1, 0, 'bandpass');
}

/** 0..1 height, gust boosts it. */
export function wind(level, gust) {
  if (!ctx) return;
  const t = ctx.currentTime;
  windGain.gain.setTargetAtTime(0.03 + level * 0.22 + (gust ? 0.35 : 0), t, 0.25);
  windFilter.frequency.setTargetAtTime(300 + level * 500 + (gust ? 700 : 0), t, 0.3);
}

function env(node, t, a, peak, d) {
  node.gain.setValueAtTime(0.0001, t);
  node.gain.exponentialRampToValueAtTime(peak, t + a);
  node.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

function tone(freq, type, peak, d, when = 0, slideTo) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + d);
  const g = ctx.createGain(); env(g, t, 0.005, peak, d);
  o.connect(g).connect(master); o.start(t); o.stop(t + d + 0.05);
}

function noise(freq, q, peak, d, when = 0, type = 'bandpass', slideTo) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  s.playbackRate.value = 1;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + d);
  const g = ctx.createGain(); env(g, t, 0.004, peak, d);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + d + 0.05);
}

/** Metal clank of a grab, pitch rises a little with height. */
export function grab(level) {
  const f = 900 + Math.random() * 250 + level * 400;
  tone(f, 'triangle', 0.09, 0.07);
  tone(f * 2.71, 'sine', 0.03, 0.12);
  noise(3000, 1.5, 0.06, 0.03);
}

export function alarm(type) {
  if (type === 'slip') { noise(5000, 2, 0.25, 0.35, 0, 'bandpass', 1500); tone(520, 'square', 0.07, 0.12); }
  else if (type === 'rust') { tone(140, 'sawtooth', 0.15, 0.25, 0, 60); noise(1200, 3, 0.25, 0.2); }
  else if (type === 'gust') { noise(600, 0.6, 0.5, 0.9, 0, 'bandpass', 1500); }
  else if (type === 'bird') { tone(1600, 'sawtooth', 0.08, 0.35, 0, 900); tone(1500, 'sawtooth', 0.06, 0.3, 0.12, 800); }
}

export function progress() { tone(700, 'triangle', 0.08, 0.06); }
export function tick() { tone(1200, 'sine', 0.05, 0.03); } // a gust's beat
export function save() { tone(660, 'triangle', 0.12, 0.08); tone(990, 'triangle', 0.1, 0.12, 0.06); }

export function fall() {
  // the grip goes: a metal clank and a gasp of scraping, then the wind rushing past
  tone(220, 'square', 0.16, 0.09, 0, 110);
  tone(1320, 'triangle', 0.09, 0.25, 0);
  noise(1600, 0.35, 0.35, 0.18, 0, 'bandpass', 3000);
  noise(500, 0.9, 0.75, 0.9, 0.02, 'bandpass', 3200);
  tone(700, 'sine', 0.14, 0.9, 0.02, 110);
}

/** Safe mode: short scrape down the ladder, then a clank when you catch a rung. */
export function slide() {
  noise(220, 0.4, 0.35, 0.4, 0, 'bandpass', 1800);
  tone(140, 'square', 0.08, 0.12, 0.42, 90);
  tone(880, 'triangle', 0.06, 0.15, 0.42);
}

export function thud() { tone(70, 'sine', 0.8, 0.6, 0, 30); tone(140, 'square', 0.12, 0.12, 0, 50); noise(300, 0.7, 0.7, 0.45, 0, 'lowpass'); noise(3000, 1, 0.25, 0.25, 0.01, 'bandpass'); }

export function heartbeat(loud) {
  tone(58, 'sine', 0.35 * loud, 0.12, 0, 40);
  tone(55, 'sine', 0.25 * loud, 0.12, 0.16, 38);
}

export function record() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 'triangle', 0.12, 0.25, i * 0.08)); }
export function zone() { tone(330, 'sine', 0.12, 0.6); tone(495, 'sine', 0.08, 0.6, 0.1); }
export function win() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 'triangle', 0.14, 0.4, i * 0.11)); }
export function thunder() { noise(120, 0.5, 0.6, 2.2, 0.1, 'lowpass', 60); }
