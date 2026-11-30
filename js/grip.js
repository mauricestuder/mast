// One climbing grip: a steel handle on a bracket bolted to the ladder rail.
// Shared by the side view and the first-person view (which passes its projected size).
// kind: 'steel' | 'rust' | 'ice'. next = the hold you must grab now.

const PAL = {
  steel: ['#f4f7fa', '#b9c3cc', '#6f7a85', '#3c444d'], // bright steel: the broken stumps are the dark ones
  rust: ['#d98a4c', '#a0532a', '#6b3016', '#3a1a0b'],
  ice: ['#f2fdff', '#9ee3ff', '#4aa8dc', '#245f86'],
};

// small repeatable "random" so every hold keeps its own pits and frost
const rnd = (i, k) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

/**
 * cx, cy: centre of the grip in pixels. w, h: its size. side: -1 left, 1 right.
 * arm: pixels from the grip's inner end back to the rail (0 = no bracket).
 */
export function grip(x, { cx, cy, w, h, side, arm = 0, kind = 'steel', next = false, now = 0, i = 0 }) {
  const pal = PAL[kind], r = h / 2, L = cx - w / 2, T = cy - h / 2;
  const inner = cx - side * w / 2; // end that points at the ladder
  x.save();

  // bracket: a flat arm back to the rail and a bolted plate on it
  if (arm > 0) {
    const railX = inner - side * arm;
    x.fillStyle = kind === 'rust' ? '#5a2a12' : '#2f363e';
    x.fillRect(Math.min(railX, inner), cy - h * 0.22, Math.abs(arm), h * 0.44);
    x.fillStyle = kind === 'rust' ? '#7a3a18' : '#46505a';
    x.fillRect(Math.min(railX, inner), cy - h * 0.22, Math.abs(arm), h * 0.12);
    const pw = h * 0.7, ph = h * 1.5;
    x.fillStyle = kind === 'rust' ? '#6b3016' : '#4c5661';
    x.beginPath(); x.roundRect(railX - pw / 2, cy - ph / 2, pw, ph, h * 0.15); x.fill();
    x.fillStyle = kind === 'rust' ? '#c07040' : '#aab4be';
    for (const by of [-1, 1]) { x.beginPath(); x.arc(railX, cy + by * ph * 0.28, Math.max(1, h * 0.12), 0, 7); x.fill(); }
  }

  // the hold you need now: soft pulse behind it so it still pops at a glance
  if (next) {
    const p = 0.5 + 0.5 * Math.sin(now / 110);
    x.save();
    x.shadowColor = '#7dffb0'; x.shadowBlur = h * (0.8 + p * 0.6);
    x.fillStyle = `rgba(125,255,176,${0.22 + p * 0.16})`;
    x.beginPath(); x.roundRect(L - h * 0.55, T - h * 0.55, w + h * 1.1, h * 2.1, r * 2); x.fill();
    x.restore();
    if (kind === 'steel') {
      x.strokeStyle = `rgba(125,255,176,${0.5 + p * 0.5})`; x.lineWidth = Math.max(1.5, h * 0.12);
      x.beginPath(); x.roundRect(L - h * 0.55, T - h * 0.55, w + h * 1.1, h * 2.1, r * 2); x.stroke();
    }
  }

  // drop shadow on the tower
  x.fillStyle = 'rgba(0,0,0,.35)';
  x.beginPath(); x.roundRect(L + h * 0.12, T + h * 0.3, w, h, r); x.fill();

  // round bar: lit from above like a metal tube
  const g = x.createLinearGradient(0, T, 0, T + h);
  g.addColorStop(0, pal[0]); g.addColorStop(0.35, pal[1]); g.addColorStop(0.75, pal[2]); g.addColorStop(1, pal[3]);
  x.fillStyle = g;
  x.beginPath(); x.roundRect(L, T, w, h, r); x.fill();

  x.save();
  x.beginPath(); x.roundRect(L, T, w, h, r); x.clip();

  if (next && kind === 'steel') {
    // green grip tape with a diagonal wrap
    const tw = w * 0.62, tl = cx - tw / 2;
    const tg = x.createLinearGradient(0, T, 0, T + h);
    tg.addColorStop(0, '#c8ffdf'); tg.addColorStop(0.35, '#5df09c'); tg.addColorStop(1, '#13804a');
    x.fillStyle = tg; x.fillRect(tl, T, tw, h);
    x.strokeStyle = 'rgba(0,60,30,.45)'; x.lineWidth = Math.max(1, h * 0.12);
    x.beginPath();
    for (let s = tl - h; s < tl + tw; s += h * 0.55) { x.moveTo(s, T + h); x.lineTo(s + h, T); }
    x.save(); x.beginPath(); x.rect(tl, T, tw, h); x.clip(); x.stroke(); x.restore();
  }

  if (kind === 'rust') {
    // pits and flaking
    for (let k = 0; k < 7; k++) {
      x.fillStyle = k % 2 ? 'rgba(40,14,4,.7)' : 'rgba(255,150,80,.55)';
      x.beginPath(); x.ellipse(L + rnd(i, k) * w, T + (0.25 + rnd(i, k + 9) * 0.65) * h, h * (0.08 + rnd(i, k + 3) * 0.1), h * 0.07, 0, 0, 7); x.fill();
    }
  }
  if (kind === 'ice') {
    // frost crust along the top
    x.fillStyle = 'rgba(255,255,255,.9)';
    for (let k = 0; k < 9; k++) { x.beginPath(); x.arc(L + rnd(i, k) * w, T + rnd(i, k + 5) * h * 0.25, h * (0.06 + rnd(i, k + 2) * 0.08), 0, 7); x.fill(); }
  }

  // shine along the top of the tube
  x.fillStyle = kind === 'rust' ? 'rgba(255,210,170,.35)' : 'rgba(255,255,255,.7)';
  x.beginPath(); x.roundRect(L + r * 0.8, T + h * 0.14, w - r * 1.6, h * 0.16, h * 0.08); x.fill();
  x.restore();

  // collars where the bar meets its mounts
  for (const e of [-1, 1]) {
    const ex = cx + e * (w / 2 - h * 0.45);
    const cg = x.createLinearGradient(0, T - h * 0.1, 0, T + h * 1.1);
    cg.addColorStop(0, kind === 'rust' ? '#b86a3a' : '#d7dee4'); cg.addColorStop(1, kind === 'rust' ? '#3a1a0b' : '#2b3138');
    x.fillStyle = cg;
    x.beginPath(); x.roundRect(ex - h * 0.18, T - h * 0.1, h * 0.36, h * 1.2, h * 0.1); x.fill();
  }

  // outline so it reads against any sky
  x.strokeStyle = 'rgba(10,14,20,.55)'; x.lineWidth = Math.max(1, h * 0.08);
  x.beginPath(); x.roundRect(L, T, w, h, r); x.stroke();

  if (kind === 'rust') {
    // a crack right through it
    x.strokeStyle = '#ffb070'; x.lineWidth = Math.max(1.2, h * 0.11);
    x.beginPath(); x.moveTo(cx - w * 0.12, T - h * 0.05); x.lineTo(cx - w * 0.02, cy + h * 0.1); x.lineTo(cx + w * 0.1, cy - h * 0.05); x.lineTo(cx + w * 0.16, T + h * 1.05); x.stroke();
    // flakes falling off
    x.fillStyle = '#b0552a';
    for (let d = 0; d < 2; d++) {
      const t = (now / 900 + d / 2 + i * 0.31) % 1;
      x.save(); x.globalAlpha *= 1 - t;
      x.translate(cx + (d - 0.5) * w * 0.4 + Math.sin(t * 9 + d) * h * 0.4, T + h + t * h * 2.4); x.rotate(t * 6 + d);
      x.fillRect(-h * 0.12, -h * 0.08, h * 0.24, h * 0.16); x.restore();
    }
  }
  if (kind === 'ice') {
    // icicles hanging under the bar, with drips falling off them
    x.fillStyle = 'rgba(220,248,255,.95)';
    for (let k = 0; k < 4; k++) {
      const ix = L + w * (0.18 + k * 0.21), len = h * (0.5 + rnd(i, k + 20) * 0.6);
      x.beginPath(); x.moveTo(ix - h * 0.13, T + h * 0.9); x.lineTo(ix + h * 0.13, T + h * 0.9); x.lineTo(ix, T + h * 0.9 + len); x.closePath(); x.fill();
    }
    x.fillStyle = '#8fdcff';
    for (let d = 0; d < 3; d++) {
      const t = (now / 700 + d / 3 + i * 0.37) % 1;
      x.save(); x.globalAlpha *= 1 - t;
      x.beginPath(); x.ellipse(L + w * (0.29 + d * 0.21), T + h * 1.8 + t * h * 2.2, h * 0.12, h * 0.19, 0, 0, 7); x.fill();
      x.restore();
    }
  }

  // next hold with trouble on it: green bracket ring so you still know it's the one
  if (next && kind !== 'steel') {
    x.strokeStyle = '#7dffb0'; x.lineWidth = Math.max(2, h * 0.16);
    x.beginPath(); x.roundRect(L - h * 0.4, T - h * 0.4, w + h * 0.8, h * 1.8, r * 1.6); x.stroke();
  }
  x.restore();
}

/**
 * The bar you must NOT grab: it has broken. Anchored at the pole end (cx + side * w / 2) and
 * pointing inward, like the real bars. Every metre looks a bit different:
 * bent down, snapped off at a slant, or only a short stump left.
 */
export function stubLook(i) {
  const v = Math.floor(rnd(i, 42) * 3);
  if (v === 0) return { len: 0.38 + rnd(i, 40) * 0.08, bend: 0.55 + rnd(i, 41) * 0.25 }; // bent down
  if (v === 1) return { len: 0.3 + rnd(i, 40) * 0.06, bend: 0.12 + rnd(i, 41) * 0.1 };   // snapped at a slant
  return { len: 0.2 + rnd(i, 40) * 0.04, bend: 0.05 };                                    // short stump
}

export function stub(x, { cx, cy, w, h, side, i = 0, now = 0 }) {
  const outer = cx + side * w / 2, r = h * 0.45, { len: lf, bend } = stubLook(i), len = w * lf;
  x.save();
  x.globalAlpha = Math.min(1, x.globalAlpha * 1.35); // broken bars stay easy to see further up
  x.translate(outer, cy);
  x.scale(-side, 1);             // +x now points inward, away from the pole
  x.rotate(bend);                // positive = bent down
  const shape = () => {
    x.beginPath();
    x.moveTo(0, -r);
    x.lineTo(len, -r);
    // torn, jagged end
    x.lineTo(len - h * 0.25, -r * 0.35);
    x.lineTo(len + h * 0.1, r * 0.1);
    x.lineTo(len - h * 0.3, r * 0.55);
    x.lineTo(len - h * 0.05, r);
    x.lineTo(0, r);
    x.closePath();
  };
  // scorched dark metal (the good bars are bright, rust is brown), glowing hot where it tore
  const g = x.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, '#6c7078'); g.addColorStop(0.45, '#2e3136'); g.addColorStop(1, '#0e0f12');
  x.save(); x.shadowColor = 'rgba(255,120,20,.85)'; x.shadowBlur = h * 1.1;
  shape(); x.fillStyle = g; x.fill(); x.restore();
  x.save(); shape(); x.clip();
  const hot = x.createLinearGradient(len * 0.35, 0, len + h * 0.1, 0);
  hot.addColorStop(0, 'rgba(255,90,0,0)'); hot.addColorStop(0.7, 'rgba(255,110,10,.85)'); hot.addColorStop(1, 'rgba(255,230,120,1)');
  x.fillStyle = hot; x.fillRect(0, -r, len + h, r * 2);
  x.restore();
  shape(); x.strokeStyle = 'rgba(0,0,0,.8)'; x.lineWidth = Math.max(1, h * 0.09); x.stroke();
  // white-hot edge of the tear
  x.strokeStyle = '#fff3c0'; x.lineWidth = Math.max(1.5, h * 0.16);
  x.beginPath(); x.moveTo(len - h * 0.25, -r * 0.35); x.lineTo(len + h * 0.1, r * 0.1); x.lineTo(len - h * 0.3, r * 0.55); x.stroke();
  // a few sparks dropping off the tear
  for (let d = 0; d < 3; d++) {
    const t = (now / 650 + d / 3 + rnd(i, 50) ) % 1;
    x.globalAlpha *= 1;
    x.fillStyle = `rgba(255,${180 + d * 25},60,${1 - t})`;
    x.beginPath(); x.arc(len + (d - 1) * h * 0.25 + Math.sin(t * 7 + d) * h * 0.2, r + t * h * 2.6, Math.max(1, h * 0.11), 0, 7); x.fill();
  }
  x.restore();
}

/** The clamp that bolts a bar to its pole. */
export function poleClamp(x, { px, cy, h }) {
  x.save();
  x.fillStyle = '#4c5661';
  x.beginPath(); x.roundRect(px - h * 0.55, cy - h * 0.95, h * 1.1, h * 1.9, h * 0.2); x.fill();
  x.fillStyle = '#aab4be';
  for (const by of [-1, 1]) { x.beginPath(); x.arc(px, cy + by * h * 0.55, Math.max(1, h * 0.13), 0, 7); x.fill(); }
  x.restore();
}
