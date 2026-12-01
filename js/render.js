// Side view of the mast. Everything is drawn in "logical" pixels: the view is
// at least 900 tall and 720 wide, and the canvas is scaled to fit any screen.
import { grip, stub, poleClamp } from './grip.js';
import { TOP, ZONES, zoneAt, spanAt } from './course.js';
import { fallHeight, fallProgress, hanging, swingOut } from './game.js';
import { createFirstPerson } from './fp.js';
import { createSide3D } from './side3d.js';
import { createRig } from './rig.js';

export const RUNG = 58;   // pixels per metre (one hold per metre)
const PX = RUNG / 45;     // the mast is modelled in metres (models/mast.glb), so its sizes on screen grow with RUNG
const OFF = 2;            // hold i sits at i + OFF metres, so you start on the ladder
const HW = 170 * PX;      // half width of the mast
const LAD = 64 * PX;      // the two poles (no ladder: nothing to grab in the middle)
const lerp = (a, b, t) => a + (b - a) * t;
const HOLDX = 42 * PX;    // centre of a bar; bars stick inward from the poles
const BARW = 44 * PX;     // bar length: from the pole (LAD) inward to LAD - BARW
const FOOTX = LAD - 30 * PX; // feet against the inside of the poles (the 2D legs are short)

const SKY = [ // [at height fraction, top, middle, bottom]
  [0.0, '#1b2350', '#7a3f6a', '#f6a35c'],
  [0.4, '#141a44', '#55306c', '#c2605a'],
  [0.7, '#0a0f2c', '#272050', '#563052'],
  [0.86, '#05060d', '#121522', '#262836'],
  [1.0, '#05060d', '#101320', '#20222e'],
];

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

export function createRenderer(canvas, hooks = {}) {
  const front = canvas.getContext('2d');
  let x = front;
  // 3D side view: a WebGL layer between a 2D background (sky, far ground, clouds)
  // and the 2D foreground (warnings, particles, weather). Falls back to plain 2D.
  const backCanvas = document.createElement('canvas'), glCanvas = document.createElement('canvas');
  for (const c of [backCanvas, glCanvas]) { c.setAttribute('aria-hidden', 'true'); canvas.before(c); }
  const back = backCanvas.getContext('2d');
  const flat = new URLSearchParams(location.search).has('flat'); // ?flat forces the old 2D drawing
  const g3 = flat ? null : createSide3D(glCanvas, { RUNG, OFF, TOP, HW, LAD, HOLDX });
  if (!g3) { backCanvas.remove(); glCanvas.remove(); }
  const rig = createRig(); rig.setUnit(RUNG);
  let use3d = false;
  // safety net: if the 3D view is too slow on this device, fall back to 2D for this session
  const force3d = new URLSearchParams(location.search).has('3d');
  let slow3d = false, perfT = 0, perfN = 0;
  const DEPTH = { '#3d6b8a': 0.72, '#2c5068': 0.76 }; // z of each climber part (m): backpack sticks out towards us
  const depthOf = (c) => DEPTH[c] ?? 0.42;
  let LW = 1600, LH = 900, s = 1, dpr = 1, cx = 700, anchorY = 560;
  let dh = 0;                  // displayed height (smoothed)
  let shake = 0, flash = 0, nextBolt = 0, sway = 0;
  let parts = [], flyby = [];
  let prevMode = 'climb';
  let lastH = 0, grabT = -1e9;  // climbing animation: when the last hold was grabbed
  let wonAt = null, zoom = 1;    // finishing cutscene
  let lastNow = 0;
  let helmetCol = '#ff8a1f', ghostCol = '#a8ecff';
  let drops = [];                // debris you dodged, still falling past
  let darkK = 0, mirK = 0;       // how dark / how mirrored it is right now (eased)
  const fp = createFirstPerson(x, { LAD: LAD / RUNG, HX: HOLDX / RUNG, W: HW / RUNG, HL: BARW / RUNG });

  let sizedW = 0, sizedH = 0;    // window size the canvases were last sized for
  function resize() {
    const W = window.innerWidth || document.documentElement.clientWidth;
    const H = window.innerHeight || document.documentElement.clientHeight;
    // The window can report 0 x 0 at start-up (app launched from the home screen, a background
    // tab). Sizing for that gives NaN layout values and a black screen, so wait for a real size:
    // draw() calls resize() again as soon as the window has one.
    if (!(W > 0 && H > 0)) return;
    sizedW = window.innerWidth; sizedH = window.innerHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    s = Math.min(H / 900, W / 720);
    LW = W / s; LH = H / s;
    for (const c of g3 ? [canvas, backCanvas, glCanvas] : [canvas]) {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      c.style.width = W + 'px'; c.style.height = H + 'px';
    }
    if (g3) g3.resize(canvas.width, canvas.height);
    cx = LW > 1150 ? LW * 0.42 : LW / 2;
    anchorY = LH * (LH > LW * 1.2 ? 0.57 : 0.6); // portrait: leave room for touch buttons
  }

  const sy = (m) => anchorY - (m - (dh + OFF)) * RUNG; // screen y of a world height in metres

  // ---------- effects ----------
  function burst(m, xpos, n, color, spread = 4, up = 2) {
    for (let i = 0; i < n; i++) {
      parts.push({ x: xpos, m, vx: (Math.random() - 0.5) * spread * 60, vm: (Math.random() * up - up * 0.3) * 3,
        life: 0.6 + Math.random() * 0.6, t: 0, color, size: 2 + Math.random() * 3 });
    }
  }

  function onResult(r, run) {
    const hm = run.h + OFF;
    if (r === 'event') {
      const ev = run.ev;
      if (ev.type === 'slip') { burst(hm - 0.5, cx, 16, '#ffd27a', 5); shake = Math.max(shake, 6); }
      if (ev.type === 'rust') { burst(hm, cx + (run.lastSide === 'L' ? -HOLDX : HOLDX), 24, '#b0552a', 3, 0.5); shake = Math.max(shake, 8); }
      if (ev.type === 'gust') shake = Math.max(shake, 4);
    }
    if (r === 'save' && run.lastEv && run.lastEv.type === 'bird') {
      flyby.push({ side: run.lastEv.side, t: 0, m: hm + 0.6 });
    }
    if (r === 'save' && run.lastEv && run.lastEv.type === 'debris') {
      run.lastEv.at = lastNow;
      drops.push({ sd: run.lastEv.side === 'L' ? -1 : 1, t: lastNow, m: hm + 0.3 });
      shake = Math.max(shake, 5);
    }
    if (r === 'save' && run.lastEv && run.lastEv.type === 'swing') { burst(hm, cx + (run.lastSide === 'L' ? -HOLDX : HOLDX), 12, '#ffd84a', 3, 1); shake = Math.max(shake, 5); }
    if (r === 'fall') { shake = Math.max(shake, run.safe ? 10 : 24); if (!run.safe) { jolt = 1; burst(hm, cx, 30, '#ffd27a', 7, 2.5); } }
    if (r === 'caught') { shake = Math.max(shake, 9); burst(hm, cx, 18, '#ffd27a', 5, 0.8); }
    if (r === 'down') { shake = 40; impact = 1; crackAt = performance.now(); crackSeed = Math.random() * 1000; burst(run.fall.to + 0.2, cx, 40, '#c9925e', 9, 1.5); }
    if (r === 'record') burst(hm + 1, cx, 50, '#ffd84a', 10, 3);
    if (r === 'win') for (let i = 0; i < 6; i++) setTimeout(() => burst(TOP + OFF + 6 + Math.random() * 4, cx + (Math.random() - 0.5) * 500, 40, ['#ffd84a', '#7dffb0', '#ff6a8a', '#8ad8ff'][i % 4], 8, 3), i * 260);
  }

  // ---------- layers ----------
  function sky(f, now) {
    let a = SKY[0], b = SKY[SKY.length - 1];
    for (let i = 0; i < SKY.length - 1; i++) if (f >= SKY[i][0] && f <= SKY[i + 1][0]) { a = SKY[i]; b = SKY[i + 1]; break; }
    const t = (f - a[0]) / Math.max(0.0001, b[0] - a[0]);
    const g = x.createLinearGradient(0, 0, 0, LH);
    g.addColorStop(0, mix(a[1], b[1], t)); g.addColorStop(0.55, mix(a[2], b[2], t)); g.addColorStop(1, mix(a[3], b[3], t));
    x.fillStyle = g; x.fillRect(0, 0, LW, LH);

    const stars = clamp((f - 0.45) / 0.25) * (1 - clamp((f - 0.85) / 0.06));
    if (stars > 0) {
      for (let i = 0; i < 90; i++) {
        const tw = 0.6 + 0.4 * Math.sin(now / 600 + i * 1.7);
        x.fillStyle = `rgba(255,255,255,${stars * 0.8 * tw})`;
        x.fillRect((i * 397.3) % LW, (i * 211.7) % (LH * 0.7), 2, 2);
      }
    }
    // sun sets as you climb (the higher you are, the further you see it sink)
    if (f < 0.6) drawSun(LW * 0.78, LH * (0.5 + f * 0.95), 70, 1 - f / 0.6, f / 0.6, now);
  }

  // A low desert sun: wide warm haze, slowly turning rays, a bright core, and a disc that gets
  // redder and squashed by the haze as it sinks (low: 0 = high, 1 = on the horizon).
  function drawSun(sx, sy, r, alpha, low, now) {
    if (alpha <= 0) return;
    x.save();
    x.globalCompositeOperation = 'lighter';
    const haze = x.createRadialGradient(sx, sy, r * 0.5, sx, sy, r * 7);
    haze.addColorStop(0, `rgba(255,170,90,${0.42 * alpha})`); haze.addColorStop(0.35, `rgba(255,120,60,${0.16 * alpha})`); haze.addColorStop(1, 'rgba(255,90,40,0)');
    x.fillStyle = haze; x.fillRect(sx - r * 7, sy - r * 7, r * 14, r * 14);
    x.translate(sx, sy);
    x.save();
    x.rotate(now / 40000);
    for (let i = 0; i < 14; i++) {   // rays, uneven lengths
      const a = i / 14 * Math.PI * 2, len = r * (3.2 + 1.6 * Math.sin(i * 2.7)), w = 0.06 + 0.03 * Math.sin(i * 1.3);
      const g = x.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
      g.addColorStop(0, `rgba(255,214,150,${0.16 * alpha})`); g.addColorStop(1, 'rgba(255,180,110,0)');
      x.fillStyle = g; x.beginPath(); x.moveTo(0, 0);
      x.arc(0, 0, len, a - w, a + w); x.closePath(); x.fill();
    }
    x.restore();
    const glow = x.createRadialGradient(0, 0, r * 0.8, 0, 0, r * 2.2);
    glow.addColorStop(0, `rgba(255,228,170,${0.55 * alpha})`); glow.addColorStop(1, 'rgba(255,170,90,0)');
    x.fillStyle = glow; x.beginPath(); x.arc(0, 0, r * 2.2, 0, 7); x.fill();
    x.globalCompositeOperation = 'source-over';
    x.globalAlpha = alpha;
    x.scale(1, 1 - 0.12 * low);
    const disc = x.createRadialGradient(-r * 0.15, -r * 0.2, r * 0.1, 0, 0, r);
    disc.addColorStop(0, '#fffbe8'); disc.addColorStop(0.55, mix('#ffe7a8', '#ffc078', low)); disc.addColorStop(1, mix('#ffc070', '#ff8a4a', low));
    x.fillStyle = disc; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill();
    x.restore();
  }

  function farGround(f) {
    // the desert sinks away slowly as you climb
    const hy = LH * 0.7 + (1 - Math.exp(-dh / 90)) * LH * 0.22 + f * LH * 0.25;
    if (hy > LH + 10) return;
    const g = x.createLinearGradient(0, hy, 0, LH);
    const dark = clamp(f * 1.6);
    g.addColorStop(0, mix('#b8794e', '#2a1c26', dark)); g.addColorStop(1, mix('#6b3e2a', '#120c14', dark));
    x.fillStyle = g; x.beginPath(); x.moveTo(0, hy + 10);
    for (let i = 0; i <= LW + 40; i += 40) x.lineTo(i, hy + Math.sin(i * 0.01) * 8 + Math.sin(i * 0.037) * 4);
    x.lineTo(LW, LH); x.lineTo(0, LH); x.fill();
    // tiny road and town far below, shrinking with height
    const k = 1 / (1 + dh / 60);
    x.strokeStyle = `rgba(40,25,20,${0.5 * (1 - dark)})`; x.lineWidth = 2;
    x.beginPath(); x.moveTo(cx - 600, LH); x.lineTo(cx + 100 * k, hy + 20 * k + 6); x.lineTo(LW, hy + 50 * k + 10); x.stroke();
    if (f > 0.55) { // town lights at night
      x.fillStyle = `rgba(255,200,120,${clamp((f - 0.55) * 4) * 0.8})`;
      for (let i = 0; i < 26; i++) x.fillRect(cx + 120 * k + ((i * 37) % 160) * k, hy + 14 + ((i * 13) % 20) * k, 2, 2);
    }
  }

  function nearGround() {
    const gy = sy(0);
    if (gy > LH + 20) return;
    const g = x.createLinearGradient(0, gy, 0, gy + 300);
    g.addColorStop(0, '#c88a58'); g.addColorStop(1, '#7a4a30');
    x.fillStyle = g; x.fillRect(0, gy, LW, LH - gy + 400);
    x.fillStyle = 'rgba(90,50,30,.35)';
    for (let i = 0; i < 30; i++) x.fillRect((i * 173) % LW, gy + 10 + ((i * 47) % 200), 18 + (i % 5) * 6, 3);
    // concrete footing
    x.fillStyle = '#6d6a72'; x.fillRect(cx - HW - 40, gy - 6, HW * 2 + 80, 26);
    x.fillStyle = '#55525a'; x.fillRect(cx - HW - 40, gy + 14, HW * 2 + 80, 8);
    // fence + hut
    x.strokeStyle = 'rgba(60,40,40,.7)'; x.lineWidth = 2;
    for (let i = -8; i <= 8; i++) { const px = cx + i * 50 + (i > 0 ? 220 : -220); x.beginPath(); x.moveTo(px, gy); x.lineTo(px, gy - 40); x.stroke(); }
    x.beginPath(); x.moveTo(cx - 620, gy - 30); x.lineTo(cx - 220, gy - 30); x.moveTo(cx + 220, gy - 30); x.lineTo(cx + 620, gy - 30); x.stroke();
    x.fillStyle = '#8a8590'; x.fillRect(cx + 300, gy - 70, 110, 70);
    x.fillStyle = '#5c5860'; x.fillRect(cx + 290, gy - 78, 130, 10);
    x.fillStyle = '#2a2830'; x.fillRect(cx + 340, gy - 45, 24, 45);
  }

  function cloudsBehind() {
    // cloud deck around 260–340 m that you climb through
    for (let i = 0; i < 9; i++) {
      const m = 255 + ((i * 37) % 90);
      const y = sy(m * 0.6 + dh * 0.4 + OFF); // parallax: moves slower than the tower
      if (y < -80 || y > LH + 80) continue;
      x.fillStyle = 'rgba(230,200,220,.18)';
      x.beginPath(); x.ellipse((i * 313) % LW, y, 220 + (i % 3) * 80, 26, 0, 0, 7); x.fill();
    }
  }

  function cloudsFront() {
    for (let i = 0; i < 6; i++) {
      const m = 290 + i * 9;
      const y = sy(m * 1.25 - dh * 0.25 + OFF);
      if (y < -120 || y > LH + 120) continue;
      x.fillStyle = 'rgba(235,215,230,.32)';
      x.beginPath(); x.ellipse(((i * 487) % (LW + 400)) - 200, y, 380, 50, 0, 0, 7); x.fill();
    }
  }

  function tower(run, now) {
    const ext = (1 / zoom - 1) * LH; // the cutscene zooms out: draw more of the tower
    const mLo = Math.max(0, Math.floor(dh + OFF - (LH - anchorY + ext) / RUNG) - 2);
    const mHi = Math.min(TOP + OFF + 1, Math.ceil(dh + OFF + (anchorY + ext) / RUNG) + 2);
    const steel = '#241c2a', brace = '#2e2536';

    // guy wires, anchored far out on the ground
    x.strokeStyle = 'rgba(25,18,30,.5)'; x.lineWidth = 2;
    for (const m of [90, 230, 380, 530]) {
      const y = sy(m), y0 = sy(0), reach = m * RUNG * 0.8;
      for (const sd of [-1, 1]) { x.beginPath(); x.moveTo(cx + sd * HW, y); x.lineTo(cx + sd * (HW + reach), y0); x.stroke(); }
    }

    if (mHi >= mLo) {
      const top = sy(mHi), bot = Math.min(LH + 20 + ext, sy(mLo));
      x.lineCap = 'butt';
      // bracing every 4 m
      x.strokeStyle = brace;
      for (let m = Math.floor(mLo / 4) * 4; m <= mHi; m += 4) {
        if (m < 0 || m >= TOP + OFF) continue;
        const a = sy(m), b = sy(m + 4);
        x.lineWidth = 8; x.beginPath(); x.moveTo(cx - HW, a); x.lineTo(cx + HW, a); x.stroke();
        x.lineWidth = 6; x.beginPath(); x.moveTo(cx - HW, a); x.lineTo(cx + HW, b); x.moveTo(cx + HW, a); x.lineTo(cx - HW, b); x.stroke();
      }
      x.strokeStyle = steel; x.lineWidth = 14;
      const railTop = Math.max(top, sy(TOP + OFF + 0.5));
      x.beginPath(); x.moveTo(cx - HW, bot); x.lineTo(cx - HW, railTop); x.moveTo(cx + HW, bot); x.lineTo(cx + HW, railTop); x.stroke();
      // two separate climbing poles, no rungs between them
      x.strokeStyle = '#3b3040'; x.lineWidth = 9;
      x.beginPath(); x.moveTo(cx - LAD, bot); x.lineTo(cx - LAD, railTop); x.moveTo(cx + LAD, bot); x.lineTo(cx + LAD, railTop); x.stroke();
      // rust streaks (decoration, fixed per metre)
      x.fillStyle = 'rgba(150,65,25,.45)';
      for (let m = mLo; m <= mHi; m++) if ((m * 7919) % 23 === 0) x.fillRect(cx + ((m % 2) ? HW - 5 : -HW - 5), sy(m), 10, 26);
    }

    // aviation lights every 50 m
    const blink = (now % 1500) < 900;
    for (let m = 50; m <= TOP; m += 50) {
      const y = sy(m + OFF);
      if (y < -30 - (1 / zoom - 1) * LH || y > LH + 30 + (1 / zoom - 1) * LH) continue;
      x.save(); x.shadowColor = '#ff2020'; x.shadowBlur = blink ? 30 : 6; x.fillStyle = blink ? '#ff3a30' : '#601010';
      x.beginPath(); x.arc(cx - HW, y, 9, 0, 7); x.arc(cx + HW, y, 9, 0, 7); x.fill(); x.restore();
      x.fillStyle = 'rgba(255,255,255,.35)'; x.font = 'bold 16px system-ui, sans-serif'; x.textAlign = 'left';
      x.fillText(m + ' m', cx + HW + 18, y + 5);
    }

    // the top: platform, antenna, beacon
    const py = sy(TOP + OFF + 0.5);
    if (py > -400 && py < LH + 40) {
      x.fillStyle = '#3a3242'; x.fillRect(cx - HW - 50, py - 10, HW * 2 + 100, 16);
      x.strokeStyle = '#3a3242'; x.lineWidth = 3;
      for (let i = -HW - 50; i <= HW + 50; i += 30) { x.beginPath(); x.moveTo(cx + i, py - 10); x.lineTo(cx + i, py - 44); x.stroke(); }
      x.beginPath(); x.moveTo(cx - HW - 50, py - 44); x.lineTo(cx + HW + 50, py - 44); x.stroke();
      x.strokeStyle = steel; x.lineWidth = 12;
      x.beginPath(); x.moveTo(cx, py - 10); x.lineTo(cx, py - 380); x.stroke();
      x.lineWidth = 4;
      for (let k = 0; k < 4; k++) { const yy = py - 80 - k * 70; x.beginPath(); x.moveTo(cx - 40 + k * 6, yy); x.lineTo(cx + 40 - k * 6, yy); x.stroke(); }
      x.save(); x.shadowColor = '#ff2020'; x.shadowBlur = blink ? 50 : 10; x.fillStyle = blink ? '#ff4030' : '#702020';
      x.beginPath(); x.arc(cx, py - 388, 12, 0, 7); x.fill(); x.restore();
    }
  }

  function recordLine(record) {
    if (record <= 3 || record >= TOP) return;
    const y = sy(record + OFF);
    if (y < -20 || y > LH + 20) return;
    x.save(); x.setLineDash([16, 10]); x.strokeStyle = '#ffd84a'; x.shadowColor = '#ffd84a'; x.shadowBlur = 12; x.lineWidth = 4;
    x.beginPath(); x.moveTo(cx - HW - 50, y); x.lineTo(cx + HW + 50, y); x.stroke(); x.restore();
    x.fillStyle = '#ffd84a'; x.font = 'bold 18px system-ui, sans-serif'; x.textAlign = 'left';
    x.fillText('RECORD ' + record + ' m', cx + HW + 60, y + 6);
  }

  // a swinging bar turns round its pole: its centre moves from inside (in reach) to outside
  function swingX(side, out) { const th = out * Math.PI; return side * LAD - side * (LAD - HOLDX) * Math.cos(th); }
  function holds(run, now) {
    if ((run.mode === 'falling' && !hanging(run, now)) || run.mode === 'down') return;
    const c = run.course;
    let look = ZONES[zoneAt(run.h)].look;
    if (flash > 0.3) look += 4; // lightning shows what's ahead
    // k = 0 and -1 are the two holds in your hands
    for (let k = look; k >= -1; k--) {
      const i = run.h + k;
      if (i > TOP || i < 1) continue;
      const y = sy(i + OFF), side = c.sides[i] === 'L' ? -1 : 1, so = swingOut(run, i, now);
      const hx = cx + (so === null ? side * HOLDX : swingX(side, so));
      const live = k > 0 || (run.ev && run.ev.i === i); // a held hold only shows its trouble while it happens
      const rusty = live && c.events[i] && c.events[i].type === 'rust' && !run.done.has(i);
      const slick = live && c.events[i] && c.events[i].type === 'slip' && !run.done.has(i);
      const next = k === 1 && (run.mode === 'climb' || so !== null);
      x.save();
      x.globalAlpha = k <= 1 ? 1 : clamp(1.05 - k * 0.13, 0.25);
      if (so !== null) swingMarks(cx + side * LAD, y, side, so, now);
      stub(x, { cx: cx - side * HOLDX, cy: y, w: BARW, h: 16, side: -side, i, now });
      poleClamp(x, { px: cx - side * LAD, cy: y, h: 16 });
      grip(x, { cx: hx, cy: y, w: BARW, h: 16, side, kind: rusty ? 'rust' : slick ? 'ice' : 'steel', next, now, i });
      poleClamp(x, { px: cx + side * LAD, cy: y, h: 16 });
      x.restore();
    }
  }

  // Warnings for every encounter on screen above you, so nothing comes as a surprise.
  // They show the type (and for gust/bird the side it comes from), never which side the hold is on.
  const WARN = 12;
  function warnings(run, now) {
    if (run.mode === 'falling' || run.mode === 'down') return;
    const c = run.course, look = ZONES[zoneAt(run.h)].look + (flash > 0.3 ? 4 : 0);
    for (let k = WARN; k >= 1; k--) {
      const i = run.h + k, e = c.events[i];
      if (i > TOP || !e || run.done.has(i)) continue;
      const y = sy(i + OFF), sd = e.side === 'L' ? -1 : 1;
      x.save();
      x.globalAlpha = clamp(1.15 - k * 0.04, 0.6) * (0.85 + 0.15 * Math.sin(now / 120));
      if (e.type === 'gust') {
        // wind swirls blowing in toward the tower from its side
        const bx = cx + sd * (HW + 70);
        x.strokeStyle = '#dff4ff'; x.lineWidth = 6; x.lineCap = 'round';
        x.shadowColor = '#9fd8ff'; x.shadowBlur = 12;
        for (let n = 0; n < 3; n++) {
          const off = ((now / 260 + n / 3) % 1) * 30;
          const yy = y - 22 + n * 22, len = 80 - n * 14;
          x.beginPath();
          x.moveTo(bx + sd * (40 - off), yy);
          x.lineTo(bx - sd * (len - 40 + off), yy);
          x.arc(bx - sd * (len - 40 + off), yy - 7, 7, Math.PI / 2, sd > 0 ? Math.PI * 1.6 : -Math.PI * 0.6, sd > 0);
          x.stroke();
        }
        // arrow pointing the way the wind pushes
        const ax = cx + sd * (HW + 6);
        x.fillStyle = '#dff4ff';
        x.beginPath(); x.moveTo(ax - sd * 30, y); x.lineTo(ax, y - 18); x.lineTo(ax, y + 18); x.fill();
      } else if (e.type === 'bird') {
        // a bird perched on the outer rail on its side, bobbing, watching you
        const bx = cx + sd * (HW + 34), by = y - 8 + Math.abs(Math.sin(now / 180 + i)) * -5;
        x.translate(bx, by); x.scale(-sd * 1.6, 1.6);
        x.fillStyle = 'rgba(255,90,60,.28)'; x.beginPath(); x.arc(2, -4, 26 + Math.sin(now / 120) * 3, 0, 7); x.fill();
        x.shadowColor = '#ff7a5a'; x.shadowBlur = 16;
        x.fillStyle = '#1a1218';
        x.beginPath(); x.ellipse(0, 0, 16, 11, -0.3, 0, 7); x.fill();
        x.beginPath(); x.arc(12, -12, 7, 0, 7); x.fill();
        x.beginPath(); x.moveTo(-12, 2); x.lineTo(-28, 10); x.lineTo(-10, 8); x.fill();
        x.fillStyle = '#d9a04a'; x.beginPath(); x.moveTo(17, -13); x.lineTo(28, -9); x.lineTo(17, -8); x.fill();
        x.fillStyle = '#ff5a3c'; x.beginPath(); x.arc(14, -14, 2, 0, 7); x.fill();
        x.strokeStyle = '#d9a04a'; x.lineWidth = 2; x.shadowBlur = 0;
        x.beginPath(); x.moveTo(-3, 10); x.lineTo(-3, 16); x.moveTo(4, 10); x.lineTo(4, 16); x.stroke();
      } else if (e.type === 'debris') {
        // a loose piece of the tower above, rocking on its side: it will come down there
        debrisIcon(cx + sd * (HW - 20), y - 30, now, i, 1.3);
      } else if (e.type === 'swing' && k + 1 > look) {
        x.translate(cx + (c.sides[i + 1] === 'L' ? -1 : 1) * HOLDX, y - RUNG);
        swingIcon(now);
      } else if (e.type === 'swing') {
        // the bar itself shows it: it swings in and out
      } else if (k > look) {
        // hold not visible yet: mark the height on the ladder
        x.translate(cx, y);
        if (e.type === 'slip') {
          x.fillStyle = '#5cc8ff'; x.shadowColor = '#9fe4ff'; x.shadowBlur = 14;
          x.beginPath(); x.moveTo(0, -14); x.quadraticCurveTo(11, 2, 0, 10); x.quadraticCurveTo(-11, 2, 0, -14); x.fill();
        } else {
          x.fillStyle = '#b0552a'; x.shadowColor = '#ff7a2a'; x.shadowBlur = 12;
          x.beginPath(); x.moveTo(-12, -6); x.lineTo(4, -10); x.lineTo(12, 2); x.lineTo(-2, 9); x.lineTo(-10, 4); x.fill();
        }
      }
      x.restore();
    }
  }

  // a chunk of rusty plate with a bolt, rocking (also what falls)
  function debrisIcon(px, py, now, i, sc = 1, rot = null) {
    x.save(); x.translate(px, py); x.scale(sc, sc);
    x.rotate(rot === null ? Math.sin(now / 160 + i) * 0.35 : rot);
    x.shadowColor = '#ff8a3a'; x.shadowBlur = 14;
    x.fillStyle = '#6b4a3a';
    x.beginPath(); x.moveTo(-16, -10); x.lineTo(12, -14); x.lineTo(18, 6); x.lineTo(2, 14); x.lineTo(-14, 8); x.closePath(); x.fill();
    x.shadowBlur = 0; x.fillStyle = '#a8705a'; x.fillRect(-10, -8, 18, 4);
    x.fillStyle = '#d8d8d8'; x.beginPath(); x.arc(6, 4, 3, 0, 7); x.fill();
    x.restore();
    if (rot === null) { // warning mark
      x.save(); x.fillStyle = '#ffc531'; x.font = '800 24px "Barlow Condensed", sans-serif'; x.textAlign = 'center';
      x.fillText('!', px, py - 22 * sc); x.restore();
    }
  }
  function swingIcon(now) {
    x.strokeStyle = '#ffd84a'; x.lineWidth = 4; x.lineCap = 'round'; x.shadowColor = '#ffd84a'; x.shadowBlur = 10;
    const a = Math.sin(now / 240) * 0.6;
    x.beginPath(); x.arc(0, 0, 18, Math.PI + a - 0.7, Math.PI + a + 0.7); x.stroke();
    x.beginPath(); x.arc(0, 0, 18, a - 0.7, a + 0.7); x.stroke();
  }
  // motion arcs round a swinging bar's pole, so it reads as swinging
  function swingMarks(px, y, side, out, now) {
    x.save();
    x.strokeStyle = `rgba(255,216,74,${0.35 + 0.4 * (1 - out)})`; x.lineWidth = 3; x.setLineDash([6, 6]);
    x.beginPath(); x.ellipse(px, y, LAD - HOLDX + BARW / 2, 10, 0, 0, Math.PI * 2); x.stroke();
    x.restore();
  }
  // debris coming down at you during the encounter, and the ones you dodged falling past
  function debris(run, now) {
    if (run.mode === 'event' && run.ev.type === 'debris') {
      const ev = run.ev, p = clamp((now - ev.t0) / ev.window), sd = ev.side === 'L' ? -1 : 1;
      const hy = sy(dh + OFF), py = lerp(-60, hy - 40, p * p);
      x.save(); x.globalAlpha = 0.35 + 0.4 * p; x.fillStyle = '#000';
      x.beginPath(); x.ellipse(cx + sd * HOLDX, hy - 20, 30 * (0.4 + p), 8, 0, 0, 7); x.fill(); x.restore();
      debrisIcon(cx + sd * HOLDX, py, now, ev.i, 1.8 + p, now / 90);
      if (p < 0.6) {
        x.fillStyle = `rgba(255,197,49,${0.6 + 0.4 * Math.sin(now / 50)})`; x.font = 'bold 70px system-ui, sans-serif'; x.textAlign = 'center';
        x.fillText('▼', cx + sd * HOLDX, 70);
      }
    }
    drops = drops.filter((d) => now - d.t < 900);
    for (const d of drops) {
      const t = (now - d.t) / 900;
      debrisIcon(cx + d.sd * HOLDX + d.sd * t * 40, sy(d.m - t * t * 14), now, 0, 2.2, now / 80);
    }
  }
  // lights out: only your headlamp; mirrored: purple pulsing edges
  function spans(run, now, dt, first) {
    const on = (kind) => {
      if (run.mode === 'down' || wonAt !== null) return 0;
      const h = run.mode === 'falling' ? fallHeight(run, now) : run.h + 1;
      const sp = spanAt(run.course, Math.round(h));
      return sp && sp.kind === kind ? 1 : 0;
    };
    darkK += (on('dark') - darkK) * Math.min(1, dt * 3);
    mirK += (on('mirror') - mirK) * Math.min(1, dt * 5);
    if (darkK > 0.01) {
      const hx = first ? LW / 2 : cx, hy = first ? LH * 0.4 : sy(dh + OFF) - RUNG * 1.1;
      const R = first ? LH * 0.42 : RUNG * 3.2;
      const g = x.createRadialGradient(hx, hy, R * 0.25, hx, hy, R);
      g.addColorStop(0, 'rgba(0,0,6,0)'); g.addColorStop(0.7, `rgba(0,0,6,${0.75 * darkK})`); g.addColorStop(1, `rgba(0,0,6,${0.96 * darkK})`);
      x.fillStyle = g; x.fillRect(0, 0, LW, LH);
      // the headlamp's warm cone
      x.save(); x.globalCompositeOperation = 'lighter';
      const c = x.createRadialGradient(hx, hy, 0, hx, hy, R * 0.8);
      c.addColorStop(0, `rgba(255,230,170,${0.12 * darkK})`); c.addColorStop(1, 'rgba(255,230,170,0)');
      x.fillStyle = c; x.fillRect(0, 0, LW, LH); x.restore();
    }
    if (mirK > 0.01) {
      const pl = 0.5 + 0.5 * Math.sin(now / 160);
      const R = Math.hypot(LW, LH) / 2;
      const g = x.createRadialGradient(LW / 2, LH / 2, R * 0.35, LW / 2, LH / 2, R);
      g.addColorStop(0, 'rgba(122,60,255,0)'); g.addColorStop(0.6, `rgba(140,70,255,${0.18 * mirK})`); g.addColorStop(1, `rgba(150,80,255,${(0.55 + 0.3 * pl) * mirK})`);
      x.fillStyle = g; x.fillRect(0, 0, LW, LH);
    }
  }

  // two straight segments with the joint pushed outward (knee / elbow)
  function joint(ax, ay, bx, by, out) {
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    return [(ax + bx) / 2 + (-dy / len) * out, (ay + by) / 2 + (dx / len) * out];
  }
  function limb(ax, ay, bx, by, out, w) {
    const [jx, jy] = joint(ax, ay, bx, by, out);
    x.lineWidth = w; x.beginPath(); x.moveTo(ax, ay); x.lineTo(jx, jy); x.lineTo(bx, by); x.stroke();
  }
  // The 3D view swaps the stick figure for the modelled climber (models/climber.glb) posed on these joints.
  // Depths (m in front of the ladder): on the ladder the hands are on the holds, the feet on the rungs,
  // and elbows and knees stick out towards the camera; anywhere else the body is upright and flat.
  // (knees point at the ladder, elbows out and back, like a real climber)
  const Z_LADDER = { neck: 0.75, pelvis: 0.8, shL: 0.75, shR: 0.75, elL: 0.9, elR: 0.9, hL: 0.4, hR: 0.4,
    hipA: 0.8, hipB: 0.8, kneeA: 0.3, kneeB: 0.3, footA: 0.36, footB: 0.36 };
  const Z_FREE = { neck: 0.5, pelvis: 0.5, shL: 0.5, shR: 0.5, elL: 0.6, elR: 0.6, hL: 0.55, hR: 0.55,
    hipA: 0.5, hipB: 0.5, kneeA: 0.4, kneeB: 0.4, footA: 0.5, footB: 0.5 };
  function pose3d(sh, hip, hl, hr, fA, fB, kA, kB, z, extra = {}) {
    if (!x.pose) return;
    const sL = [-22, sh + 6], sR = [22, sh + 6], pA = [fA[0] < fB[0] ? -10 : 10, hip], pB = [-pA[0], hip];
    x.pose({ neck: [0, sh], pelvis: [0, hip],
      shL: sL, elL: joint(sL[0], sL[1], hl[0], hl[1], 14), hL: hl,
      shR: sR, elR: joint(sR[0], sR[1], hr[0], hr[1], -14), hR: hr,
      hipA: pA, kneeA: joint(pA[0], pA[1], fA[0], fA[1], kA), footA: fA,
      hipB: pB, kneeB: joint(pB[0], pB[1], fB[0], fB[1], kB), footB: fB }, z, { ladder: z === Z_LADDER, ...extra });
  }

  // g: draw the ghost of your best run instead ({ h: eased height, grabT }); always plain 2D
  function climber(run, now, g = null) {
    const camH = g ? g.h : dh, gT = g ? g.grabT : grabT;
    const handsY = sy(camH + OFF);
    let lean = 0, rot = 0, jit = 0;
    const ev = run.mode === 'event' ? run.ev : null;
    if (ev && ev.type === 'gust') lean = (ev.side === 'L' ? 1 : -1) * (26 + Math.sin(now / 60) * 8) * (1 - ev.got / ev.count * 0.7);
    if (ev && ev.type === 'bird') lean = (ev.need === 'L' ? -1 : 1) * 6;
    if (ev && (ev.type === 'slip' || ev.type === 'rust')) jit = Math.sin(now / 25) * 4;
    if (ev && ev.type === 'debris') lean = (ev.side === 'L' ? 1 : -1) * 4 + Math.sin(now / 40) * 2;
    if (!g && run.lastEv && run.lastEv.type === 'debris' && run.mode === 'climb' && now - run.lastEv.at < 450) lean = (run.lastEv.side === 'L' ? 1 : -1) * 60 * Math.sin(Math.PI * (now - run.lastEv.at) / 450);
    if (run.mode === 'falling') rot = run.safe ? Math.sin((now - run.fall.t0) / 45) * 0.12 : hanging(run, now) ? Math.sin((now - run.fall.t0) / 28) * 0.1 : (now - run.fall.t0 - run.fall.hang) / 230 * run.fall.look.spin * run.fall.look.dir + (run.fall.look.hit !== null && fallProgress(run, now) > run.fall.look.hit ? run.fall.look.dir * -1.3 : 0);
    const side = run.lastSide === 'L' ? -1 : 1;

    const X0 = x; if (use3d && !g) x = rig;
    x.save();
    x.translate(cx + lean + jit, handsY);
    if (run.mode === 'falling') { if (!run.safe) x.translate(run.fall.look.drift * 90 * fallProgress(run, now), 0); x.translate(0, 90); x.rotate(rot); x.translate(0, -90); }
    if (run.mode === 'down') { x.translate(0, 150); x.rotate(Math.PI / 2 * 0.95); x.translate(0, -150); }
    x.strokeStyle = '#14101a'; x.fillStyle = '#14101a'; x.lineCap = 'round'; x.lineJoin = 'round';

    const slipping = ev && ev.type === 'slip';
    const drop = slipping ? 22 + Math.sin(now / 40) * 4 : 0;
    const flail = (run.mode === 'falling' && !hanging(run, now)) || run.mode === 'down';
    // climbing motion: the new hand reaches up to its hold, the body pulls up after it, a foot steps
    const climbing = run.mode === 'climb' || run.mode === 'event';
    // same side as the hold before: a two-step move (see the hand targets below)
    const repeat = climbing && run.h >= 2 && run.course.sides[run.h] === run.course.sides[run.h - 1];
    const p = climbing ? clamp((now - gT) / (repeat ? 200 : 150)) : 1, e = 1 - (1 - p) * (1 - p);
    const reachY = -(run.h - camH) * RUNG; // where the hold is right now (the camera is still catching up)
    const breathe = p >= 1 && run.mode === 'climb' ? Math.sin(now / 420) * 2 : 0;
    // hand targets: hand over hand, one glove on the hold just grabbed and one on the hold below it.
    // Below the first hold the hands are on the ladder rails.
    const sideOf = (j) => (run.course.sides[j] === 'L' ? -1 : 1);
    const sU = run.h >= 1 ? sideOf(run.h) : side;
    const on = (j, railSide) => j >= 1
      ? [sideOf(j) * (HOLDX - 8 * PX), reachY + (run.h - j) * RUNG]
      : [railSide * LAD, reachY + (run.h - j) * RUNG];
    // Each hand stays on its own side, like the buttons. Where the hold below the top one is on the
    // same side, the other hand holds the rail beside it instead.
    const lower = (j, sTop) => j - 1 >= 1 && sideOf(j - 1) === sTop
      ? [-sTop * LAD, reachY + (run.h - j + 1) * RUNG] : on(j - 1, -sTop);
    const hold0 = on(run.h, sU), hold1 = lower(run.h, sU);
    let hU, hD = hold1;
    if (!repeat) { // the reaching hand comes up from below the last hold, swinging out a little on the way
      const from = lower(run.h - 1, -sU);
      hU = [lerp(from[0], hold0[0], e) + sU * Math.sin(Math.PI * p) * 16, lerp(from[1], hold0[1], e)];
    } else {
      // Same side twice: this hand is already on the last hold. First the other hand lets go and comes
      // up to the rail beside it, then this hand reaches for the new hold.
      const ease = (t) => 1 - (1 - t) * (1 - t);
      const a = clamp(p / 0.4), b = clamp((p - 0.4) / 0.6), ea = ease(a), eb = ease(b);
      const d0 = lower(run.h - 1, sU), u0 = on(run.h - 1, sU);
      hD = [lerp(d0[0], hold1[0], ea) - sU * Math.sin(Math.PI * a) * 16, lerp(d0[1], hold1[1], ea) - Math.sin(Math.PI * a) * 6];
      hU = [lerp(u0[0], hold0[0], eb) + sU * Math.sin(Math.PI * b) * 16, lerp(u0[1], hold0[1], eb)];
    }
    if (slipping) { hU = [side * 70, -10]; hD = [-side * 95, 40 + Math.sin(now / 50) * 20]; }
    if (ev && ev.type === 'rust') { hU = [side * 80, 30 + Math.sin(now / 30) * 10]; hD = [-side * (HOLDX - 8 * PX), RUNG]; }
    if (flail) { hU = [-90, -30 + Math.sin(now / 70) * 30]; hD = [90, -20 + Math.cos(now / 70) * 30]; }
    const sh = 62 + drop + (1 - e) * 12 + breathe; // shoulders lag behind the reaching hand
    // legs: no rungs any more, the feet push against the two poles (stemming)
    const hip = sh + 78, FX = FOOTX;
    const step = Math.sin(Math.PI * p);
    let fA = [side * FX, hip + 78 - breathe], fB = [-side * (FX - step * 10), hip + 38 - step * 26 - breathe];
    if (slipping) { fA = [side * 50, hip + 90]; fB = [-side * 60, hip + 70]; }
    if (flail) { fA = [-60, hip + 70 + Math.sin(now / 80) * 20]; fB = [60, hip + 60]; }
    const knee = (f) => (f[0] >= 0 ? -1 : 1) * 16;
    limb(side * 6, hip, fA[0], fA[1], knee(fA), 12);
    limb(-side * 6, hip, fB[0], fB[1], knee(fB), 12);
    // torso
    x.lineWidth = 16; x.beginPath(); x.moveTo(0, sh); x.lineTo(0, hip); x.stroke();
    // backpack (we see the climber from behind)
    x.fillStyle = '#3d6b8a'; x.beginPath(); x.roundRect(-16, sh + 8, 32, 46, 6); x.fill();
    x.fillStyle = '#2c5068'; x.fillRect(-16, sh + 30, 32, 5);
    // arms
    x.strokeStyle = '#14101a';
    const hl = hU[0] < hD[0] ? hU : hD, hr = hl === hU ? hD : hU;
    limb(-10, sh + 4, hl[0], hl[1], 14, 10);
    limb(10, sh + 4, hr[0], hr[1], -14, 10);
    // gloves
    x.fillStyle = '#e0a321';
    for (const h of [hU, hD]) { x.beginPath(); x.arc(h[0], h[1], 7, 0, 7); x.fill(); }
    // head + helmet
    x.fillStyle = '#14101a'; x.beginPath(); x.arc(0, sh - 18, 16, 0, 7); x.fill();
    x.fillStyle = helmetCol; x.beginPath(); x.arc(0, sh - 21, 17, Math.PI, 0); x.fill(); x.fillRect(-19, sh - 22, 38, 4);
    pose3d(sh, hip, hl, hr, fA, fB, knee(fA), knee(fB), flail ? Z_FREE : Z_LADDER);
    x.restore();
    x = X0;

    if (slipping) {
      x.strokeStyle = 'rgba(255,255,255,.6)'; x.lineWidth = 3;
      for (const dx of [-80, 95, -60]) { x.beginPath(); x.moveTo(cx + dx, handsY - 20); x.lineTo(cx + dx, handsY + 30); x.stroke(); }
    }
  }

  // ---------- the ghost: your personal best as a see-through figure ----------
  let gcan = null, gx = null;
  function ghost(run, now, g) {
    if (!g || g.alpha <= 0.01) return;
    const y = sy(g.h + OFF);
    if (y < -300 || y > LH + 400) return;
    if (!gcan) { gcan = document.createElement('canvas'); gx = gcan.getContext('2d'); }
    const W = x.canvas.width, H = x.canvas.height;
    if (gcan.width !== W || gcan.height !== H) { gcan.width = W; gcan.height = H; }
    gx.setTransform(1, 0, 0, 1, 0, 0); gx.clearRect(0, 0, W, H);
    gx.setTransform(x.getTransform());
    const X0 = x; x = gx;
    climber({ mode: 'climb', ev: null, lastSide: g.side, h: g.hi, course: run.course }, now, g);
    x = X0;
    // one flat colour, so it reads as a shadow of you and not a second climber
    gx.setTransform(1, 0, 0, 1, 0, 0);
    gx.globalCompositeOperation = 'source-in'; gx.fillStyle = ghostCol; gx.fillRect(0, 0, W, H);
    gx.globalCompositeOperation = 'source-over';
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 0.45 * g.alpha; x.shadowColor = ghostCol; x.shadowBlur = 18 * dpr; x.drawImage(gcan, 0, 0);
    x.restore();
    // label
    x.save(); x.globalAlpha = 0.8 * g.alpha; x.fillStyle = '#c8f4ff'; x.font = '700 15px "Barlow Condensed", sans-serif'; x.textAlign = 'center';
    x.fillText('BEST', cx, y - 40); x.restore();
  }

  // ---------- finishing cutscene ----------
  // 0–0.7 s pull up over the edge, 0.7–1.3 s stand up, then cheer and plant a flag while the camera pulls back.
  function finale(now) {
    const T = (now - wonAt) / 1000;
    const py = sy(TOP + OFF + 0.5) - 10; // platform floor
    if (T < 0.7) { // hanging on the edge, pulling up
      const k = T / 0.7, e = k * k * (3 - 2 * k);
      figure(cx, py + 150 * (1 - e) + 20, 0.35 + e * 0.15, now, 'pull', e);
      return;
    }
    const st = clamp((T - 0.7) / 0.6);
    figure(cx - 75 * st, py, 0.5 + st * 0.5, now, T > 1.3 ? 'cheer' : 'stand', T);
    // flag planted at 1.8 s
    if (T > 1.8) {
      const fx = cx - 160, k = clamp((T - 1.8) / 0.25);
      x.strokeStyle = '#d8d2de'; x.lineWidth = 4;
      x.beginPath(); x.moveTo(fx, py); x.lineTo(fx, py - 120 * k); x.stroke();
      if (k >= 1) {
        x.fillStyle = '#ff8a1f';
        x.beginPath(); x.moveTo(fx, py - 120);
        for (let i = 0; i <= 6; i++) x.lineTo(fx + i * 12, py - 120 + Math.sin(now / 110 + i * 0.9) * 5 * (i / 6));
        for (let i = 6; i >= 0; i--) x.lineTo(fx + i * 12, py - 86 + Math.sin(now / 110 + i * 0.9) * 5 * (i / 6));
        x.fill();
      }
    }
  }

  // A standing / pulling-up climber seen from behind. feetY = where the feet are, up = 0..1 how straight.
  function figure(fx, feetY, up, now, pose, k) {
    const X0 = x; if (use3d) x = rig;
    x.save(); x.translate(fx, feetY);
    x.strokeStyle = '#14101a'; x.fillStyle = '#14101a'; x.lineCap = 'round'; x.lineJoin = 'round';
    const hip = -150 * up, sh = hip - 78;
    let hl, hr;
    if (pose === 'pull') { const ey = -(feetY - (sy(TOP + OFF + 0.5) - 10)); hl = [-70, ey]; hr = [70, ey]; }
    else if (pose === 'stand') { hl = [-34, sh + 70]; hr = [34, sh + 70]; }
    else { const w = Math.sin(now / 160) * 14; hl = [-64 - w, sh - 66 + w * 0.5]; hr = [64 + w, sh - 66 - w * 0.5]; }
    // legs
    const legs = pose === 'pull' ? [[-40, hip + 90, 16], [30, hip + 70, -16]]
      : [[-22, 0, (1 - up) * 50 + 4], [22, 0, -(1 - up) * 50 - 4]];
    limb(-6, hip, legs[0][0], legs[0][1], legs[0][2], 12); limb(6, hip, legs[1][0], legs[1][1], legs[1][2], 12);
    x.lineWidth = 16; x.beginPath(); x.moveTo(0, sh); x.lineTo(0, hip); x.stroke();
    x.fillStyle = '#3d6b8a'; x.beginPath(); x.roundRect(-16, sh + 8, 32, 46, 6); x.fill();
    x.fillStyle = '#2c5068'; x.fillRect(-16, sh + 30, 32, 5);
    limb(-10, sh + 4, hl[0], hl[1], 14, 10);
    limb(10, sh + 4, hr[0], hr[1], -14, 10);
    x.fillStyle = '#e0a321';
    for (const h of [hl, hr]) { x.beginPath(); x.arc(h[0], h[1], 7, 0, 7); x.fill(); }
    x.fillStyle = '#14101a'; x.beginPath(); x.arc(0, sh - 18, 16, 0, 7); x.fill();
    x.fillStyle = helmetCol; x.beginPath(); x.arc(0, sh - 21, 17, Math.PI, 0); x.fill(); x.fillRect(-19, sh - 22, 38, 4);
    pose3d(sh, hip, hl, hr, legs[0], legs[1], legs[0][2], legs[1][2], Z_FREE, { face: true }); // at the top he turns to us
    x.restore();
    x = X0;
  }

  // sunrise behind the tower while the camera pulls back
  function dawn(now) {
    const T = (now - wonAt) / 1000, k = clamp((T - 1.2) / 3.5);
    if (k <= 0) return;
    const g = x.createLinearGradient(0, 0, 0, LH);
    g.addColorStop(0, `rgba(40,60,130,${0.55 * k})`); g.addColorStop(0.6, `rgba(230,120,110,${0.55 * k})`); g.addColorStop(1, `rgba(255,190,120,${0.8 * k})`);
    x.fillStyle = g; x.fillRect(0, 0, LW, LH);
    const sunY = LH * (1.05 - 0.22 * k);
    drawSun(LW * 0.8, sunY, 90, k, 1 - k * 0.6, now);
  }

  function bird(run, now) {
    const draw = (bx, by, dir, flap) => {
      x.save(); x.translate(bx, by); x.scale(dir, 1);
      x.shadowColor = 'rgba(255,220,200,.9)'; x.shadowBlur = 10;
      x.fillStyle = '#1a1218';
      x.beginPath(); x.ellipse(0, 0, 26, 9, 0, 0, 7); x.fill();
      x.beginPath(); x.arc(24, -6, 8, 0, 7); x.fill();
      x.fillStyle = '#d9a04a'; x.beginPath(); x.moveTo(30, -6); x.lineTo(44, -2); x.lineTo(30, -1); x.fill();
      x.fillStyle = '#1a1218';
      const w = Math.sin(flap) * 34;
      x.beginPath(); x.moveTo(-6, -2); x.quadraticCurveTo(-20, -30 - w, -60, -20 - w); x.lineTo(-20, 4); x.fill();
      x.restore();
    };
    if (run.mode === 'event' && run.ev.type === 'bird') {
      const ev = run.ev, p = clamp((now - ev.t0) / ev.window), sd = ev.side === 'L' ? -1 : 1;
      const bx = cx + sd * (60 + (LW * 0.55) * (1 - p)), by = sy(dh + OFF) + 20 + Math.sin(now / 120) * 10;
      draw(bx, by, -sd, now / 70);
      if (p < 0.5) { // warning at the screen edge
        x.fillStyle = `rgba(255,80,60,${0.6 + 0.4 * Math.sin(now / 50)})`; x.font = 'bold 70px system-ui, sans-serif'; x.textAlign = 'center';
        x.fillText('!', sd < 0 ? 40 : LW - 40, by + 25);
      }
    }
    for (const f of flyby) {
      const sd = f.side === 'L' ? -1 : 1;
      draw(cx + sd * 60 - sd * f.t * 1400, sy(f.m) - f.t * 120, -sd, now / 70);
    }
  }

  function weather(run, now, dt, f) {
    const ev = run.mode === 'event' ? run.ev : null;
    const gust = ev && ev.type === 'gust';
    const dir = gust ? (ev.side === 'L' ? 1 : -1) : 1;
    const n = Math.floor(6 + f * 18 + (gust ? 40 : 0));
    x.strokeStyle = `rgba(255,255,255,${gust ? 0.35 : 0.15})`; x.lineWidth = 2;
    for (let i = 0; i < n; i++) {
      const sp = gust ? 2.6 : 0.6;
      const px = (((i * 137.1 + now * sp * dir) % (LW + 300)) + LW + 300) % (LW + 300) - 150;
      const py = (i * 97.3 + Math.sin(i) * 40) % LH;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px - dir * (gust ? 220 : 110), py + 8); x.stroke();
    }
    if (dh >= ZONES[4].from - 15) { // storm: rain + lightning
      const k = clamp((dh - ZONES[4].from + 15) / 15);
      x.strokeStyle = `rgba(180,200,255,${0.35 * k})`; x.lineWidth = 1.5;
      for (let i = 0; i < 120 * k; i++) {
        const px = (i * 53.7 + now * 0.3) % LW, py = (i * 91.3 + now * 1.6) % LH;
        x.beginPath(); x.moveTo(px, py); x.lineTo(px - 8, py + 26); x.stroke();
      }
      if (now > nextBolt) {
        if (nextBolt) { flash = 1; hooks.thunder && hooks.thunder(); }
        nextBolt = now + 2500 + Math.random() * 4500;
      }
    }
    if (flash > 0) {
      x.fillStyle = `rgba(220,230,255,${flash * 0.7})`; x.fillRect(0, 0, LW, LH);
      flash = Math.max(0, flash - dt * 2.2);
    }
  }

  function particles(dt, show = true) {
    parts = parts.filter((p) => (p.t += dt) < p.life);
    if (show) for (const p of parts) {
      p.x += p.vx * dt; p.m += p.vm * dt; p.vm -= 14 * dt;
      x.globalAlpha = 1 - p.t / p.life; x.fillStyle = p.color; x.fillRect(p.x, sy(p.m), p.size, p.size);
    }
    x.globalAlpha = 1;
    flyby = flyby.filter((f) => (f.t += dt) < 1.2);
  }

  function vignette(adren, now) {
    const pulse = adren > 0 ? 0.5 + 0.5 * Math.sin(now / (600 - adren * 280) * Math.PI * 2) : 0;
    const a = 0.35 + adren * (0.25 + pulse * 0.2);
    const g = x.createRadialGradient(LW / 2, LH / 2, LH * 0.35, LW / 2, LH / 2, Math.max(LW, LH) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(${Math.round(40 + adren * 120)},0,0,${a})`);
    x.fillStyle = g; x.fillRect(0, 0, LW, LH);
  }

  // a real fall: red jolt when the grip goes, then speed lines and a closing tunnel, white flash on impact
  let impact = 0, jolt = 0, crackAt = 0, crackSeed = 0;
  // cracked-glass lines from where you hit, drawn over the "you fell" screen
  function cracks(now) {
    const k = clamp((now - crackAt) / 120);
    const ox = LW * (0.4 + 0.2 * h01(crackSeed, 1)), oy = LH * (0.45 + 0.2 * h01(crackSeed, 2)), R = Math.hypot(LW, LH);
    x.save(); x.lineJoin = 'round';
    for (let j = 0; j < 14; j++) {
      let a = (j / 14) * Math.PI * 2 + h01(crackSeed + j, 3) * 0.4, px = ox, py = oy;
      const len = R * (0.25 + 0.5 * h01(crackSeed + j, 4)) * k;
      x.beginPath(); x.moveTo(px, py);
      for (let s = 0; s < 6; s++) { a += (h01(crackSeed + j * 7 + s, 5) - 0.5) * 0.6; px += Math.cos(a) * len / 6; py += Math.sin(a) * len / 6; x.lineTo(px, py); }
      x.strokeStyle = 'rgba(0,0,0,.45)'; x.lineWidth = 4; x.stroke();
      x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 1.5; x.stroke();
    }
    x.fillStyle = 'rgba(255,255,255,.5)'; x.beginPath(); x.arc(ox, oy, 10 * k, 0, 7); x.fill();
    x.restore();
  }
  const h01 = (i, k) => { const v = Math.sin(i * 91.7 + k * 47.3) * 43758.5453; return v - Math.floor(v); };
  function fallFx(run, now, dt) {
    if (run.mode === 'falling' && !run.safe) {
      const t = now - run.fall.t0;
      if (hanging(run, now)) {
        x.fillStyle = `rgba(255,30,10,${0.32 * (1 - t / run.fall.hang) + 0.08})`; x.fillRect(0, 0, LW, LH);
        shake = Math.max(shake, 7);
      } else {
        const p = fallProgress(run, now), v = clamp(0.7 + p * 0.8);
        x.save(); x.lineCap = 'round';
        const n = Math.round(30 + 50 * v);
        for (let i = 0; i < n; i++) {
          const sd = i % 2 ? 1 : -1, px = LW / 2 + sd * LW * (0.12 + 0.4 * h01(i, 1));
          const len = LH * (0.06 + 0.32 * v) * (0.5 + h01(i, 2));
          const span = LH + len * 2, py = LH + len - ((now * (0.9 + h01(i, 3)) * (0.5 + 2.6 * v) + h01(i, 4) * span) % span);
          x.strokeStyle = `rgba(255,255,255,${(0.12 + 0.35 * v) * (0.4 + 0.6 * h01(i, 5))})`;
          x.lineWidth = 1 + h01(i, 6) * 3 * v;
          x.beginPath(); x.moveTo(px, py); x.lineTo(px, py + len); x.stroke();
        }
        x.restore();
        const R = Math.hypot(LW, LH) / 2;
        const g = x.createRadialGradient(LW / 2, LH / 2, R * (0.42 - 0.25 * v), LW / 2, LH / 2, R);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.55, `rgba(25,0,0,${0.35 + 0.3 * v})`); g.addColorStop(1, `rgba(10,0,0,${0.75 + 0.2 * v})`);
        x.fillStyle = g; x.fillRect(0, 0, LW, LH);
        shake = Math.max(shake, 3 + 6 * v);
        const L = run.fall.look;
        if (L.hit !== null && !L.hitDone && p > L.hit) { // clipped a crossbeam on the way down
          L.hitDone = true; jolt = Math.max(jolt, 0.7); shake = Math.max(shake, 30);
          burst(fallHeight(run, now) + OFF, cx, 26, '#ffd27a', 8, 2);
          hooks.clank && hooks.clank();
        }
      }
    }
    if (jolt > 0) { // the moment you miss: a red slam
      x.fillStyle = `rgba(255,20,0,${jolt * 0.55})`; x.fillRect(0, 0, LW, LH);
      jolt = Math.max(0, jolt - dt * 4);
    }
    if (run.mode === 'down' && !run.safe && crackAt) cracks(now);
    if (impact > 0) {
      x.fillStyle = `rgba(255,245,235,${impact * 0.95})`; x.fillRect(0, 0, LW, LH);
      impact = Math.max(0, impact - dt * 3.2);
    }
  }

  // ---------- frame ----------
  function draw(run, now, dt, st) {
    lastNow = now;
    if (st.helmet) helmetCol = st.helmet;
    if (st.ghostColor) ghostCol = st.ghostColor;
    if (g3 && g3.setGear) g3.setGear(helmetCol);
    if (window.innerWidth !== sizedW || window.innerHeight !== sizedH) resize(); // catches a missed resize event
    const target = run.mode === 'falling' ? fallHeight(run, now) : run.mode === 'down' ? run.fall.to : run.h;
    if (run.mode === 'falling' || run.mode === 'down' || prevMode === 'down') dh = target;
    else dh += (target - dh) * Math.min(1, dt * 24);
    prevMode = run.mode;
    if (run.h !== lastH) { if (run.h > lastH) grabT = now; lastH = run.h; }
    if (run.mode === 'won') { if (wonAt === null) wonAt = now; } else wonAt = null;
    const T = wonAt === null ? 0 : (now - wonAt) / 1000;
    const zk = clamp((T - 2) / 3.2);
    zoom = 1 - 0.55 * zk * zk * (3 - 2 * zk);
    const f = clamp(dh / TOP);

    const first = st.view === 'fp' && wonAt === null; // the finishing cutscene always plays in side view

    use3d = !!g3 && !slow3d; // first person uses the same 3D mast
    if (use3d && !force3d && dt > 0 && dt < 0.5 && perfN < 150) {
      perfT += dt; perfN++;
      if (perfN === 150 && perfT / perfN > 0.04) { slow3d = true; use3d = false; } // under ~25 fps
    }
    if (g3) { glCanvas.style.visibility = use3d ? 'visible' : 'hidden'; backCanvas.style.visibility = use3d ? 'visible' : 'hidden'; }

    // background: on its own layer behind the 3D mast, or straight onto the one canvas
    x = use3d ? back : front;
    x.setTransform(s * dpr, 0, 0, s * dpr, 0, 0);
    sky(f, now);
    if (wonAt !== null) dawn(now);
    if (!first) { farGround(f); cloudsBehind(); }
    if (use3d) { x = front; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, canvas.width, canvas.height); x.setTransform(s * dpr, 0, 0, s * dpr, 0, 0); }

    x.save();
    if (shake > 0 && st.shake) x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    shake = Math.max(0, shake - dt * 30);
    const ev = run.mode === 'event' ? run.ev : null;
    const targetSway = ev && ev.type === 'gust' ? (ev.side === 'L' ? 1 : -1) * 0.025 : Math.sin(now / 1800) * 0.004 * f;
    sway += (targetSway - sway) * Math.min(1, dt * 4);
    if (first) {
      particles(dt, false);
      const gl = use3d ? (c) => g3.frameFP({ ...c, sky: f, now, flash }) : null;
      fp.draw(run, now, st, { LW, LH, dt, dh, grabT, flash, sway, parts, flyby, drops, cxSide: cx, rung: RUNG, gl, back, px: s * dpr, ghostCol });
      x.restore();
      spans(run, now, dt, true);
      weather(run, now, dt, f);
      vignette(st.adren, now);
      fallFx(run, now, dt);
      return;
    }
    x.translate(cx, LH); x.rotate(sway); x.translate(-cx, -LH);
    if (zoom < 1) { const py = sy(TOP + OFF); x.translate(cx, py); x.scale(zoom, zoom); x.translate(-cx, -py); }

    if (use3d) {
      const M = x.getTransform(), inv = M.inverse();
      const plane = (X, Y) => { const p = M.transformPoint(new DOMPoint(cx + X * RUNG, sy(Y))); return [p.x, p.y]; };
      // climber: the same drawing code, recorded as 3D parts
      rig.begin((lx, ly) => [(lx - cx) / RUNG, dh + OFF - (ly - anchorY) / RUNG], depthOf);
      if (wonAt !== null) finale(now); else climber(run, now);
      g3.frame({ plane, f, now, flash, holds: holdList(run, now), shapes: rig.shapes() });
      const proj = (X, Y, Z) => { const p = g3.project(X, Y, Z); if (!p) return null; const q = inv.transformPoint(new DOMPoint(p[0], p[1])); return [q.x, q.y]; };
      lights3d(now, proj);
      recordLine(st.record);
      holdRings(run, now, proj);
      if (wonAt === null) ghost(run, now, st.ghost);
      warnings(run, now);
    } else {
      nearGround();
      tower(run, now);
      recordLine(st.record);
      holds(run, now);
      warnings(run, now);
      if (wonAt === null) ghost(run, now, st.ghost);
      if (wonAt !== null) finale(now); else climber(run, now);
    }
    bird(run, now);
    debris(run, now);
    particles(dt);
    x.restore();
    spans(run, now, dt, false);

    cloudsFront();
    if (wonAt === null || T < 1.2) weather(run, now, dt, f);
    vignette(st.adren, now);
    fallFx(run, now, dt);
  }

  // ---------- 3D helpers (2D bits drawn on top of the 3D mast) ----------
  function holdList(run, now) {
    const out = [];
    if ((run.mode === 'falling' && !hanging(run, now)) || run.mode === 'down' || wonAt !== null) return out;
    const c = run.course;
    let look = ZONES[zoneAt(run.h)].look;
    if (flash > 0.3) look += 4;
    for (let k = look; k >= -1; k--) { // k = 0 and -1: the holds in your hands
      const i = run.h + k;
      if (i > TOP || i < 1) continue;
      const live = k > 0 || (run.ev && run.ev.i === i);
      const e = live && c.events[i] && !run.done.has(i) ? c.events[i].type : null;
      const sd = c.sides[i] === 'L' ? -1 : 1, so = swingOut(run, i, now);
      const X = sd * HOLDX / RUNG, alpha = k <= 1 ? 1 : clamp(1.05 - k * 0.13, 0.25);
      out.push({ i, X: so === null ? X : swingX(sd, so) / RUNG, Y: i + OFF, kind: e === 'rust' ? 'rust' : e === 'slip' ? 'ice' : 'steel', next: k === 1 && (run.mode === 'climb' || so !== null), alpha, swing: so });
      out.push({ i, X: -X, Y: i + OFF, kind: 'steel', broken: true, next: false, alpha }); // the other side: snapped off
    }
    return out;
  }

  // pulsing ring around the hold you need next, so it still pops at a glance
  function holdRings(run, now, proj) {
    for (const h of holdList(run, now)) {
      if (h.swing !== null && h.swing !== undefined && !h.broken) { // dashed arc round the pole: it swings
        const sd = h.X < 0 ? -1 : 1, c = proj(sd * LAD / RUNG, h.Y, 0.3), e = proj(sd * (LAD - HOLDX + BARW / 2 + LAD) / RUNG, h.Y, 0.3);
        if (c && e) {
          x.save(); x.strokeStyle = `rgba(255,216,74,${(0.35 + 0.4 * (1 - h.swing)) * h.alpha})`; x.lineWidth = 3; x.setLineDash([6, 6]);
          x.beginPath(); x.ellipse(c[0], c[1], Math.abs(e[0] - c[0]), 9, 0, 0, 7); x.stroke(); x.restore();
        }
      }
      if (!h.next) continue;
      const p = proj(h.X, h.Y, 0.32);
      if (!p) continue;
      const k = 0.5 + 0.5 * Math.sin(now / 110), w = 66, hh = 36;
      x.save();
      x.strokeStyle = `rgba(125,255,176,${h.kind === 'steel' ? 0.45 + k * 0.5 : 1})`; x.lineWidth = h.kind === 'steel' ? 2.5 : 3.5;
      x.shadowColor = '#7dffb0'; x.shadowBlur = 10 + k * 10;
      x.beginPath(); x.roundRect(p[0] - w / 2, p[1] - hh / 2, w, hh, hh / 2); x.stroke();
      x.restore();
    }
  }

  // glow + labels for the aviation lights (the lamps themselves are 3D)
  function lights3d(now, proj) {
    const blink = (now % 1500) < 900;
    if (!blink) return;
    for (let m = 50; m <= TOP; m += 50) {
      const y = sy(m + OFF);
      if (y < -200 / zoom || y > LH + 200 / zoom) continue;
      x.save(); x.fillStyle = 'rgba(255,60,40,.9)'; x.shadowColor = '#ff2020'; x.shadowBlur = 30;
      for (const [lx, lz] of g3.legs) {
        const p = proj(lx, m + OFF, lz + (lz === 0 ? 0.25 : -0.25));
        if (p) { x.beginPath(); x.arc(p[0], p[1], lz === 0 ? 6 : 4, 0, 7); x.fill(); }
      }
      x.restore();
      const p = proj(HW / RUNG, m + OFF, 0);
      if (p) { x.fillStyle = 'rgba(255,255,255,.4)'; x.font = 'bold 16px system-ui, sans-serif'; x.textAlign = 'left'; x.fillText(m + ' m', p[0] + 18, p[1] + 5); }
    }
    const b = proj(0, g3.YT + 8.6, g3.ZC);
    if (b) { x.save(); x.fillStyle = 'rgba(255,70,50,.9)'; x.shadowColor = '#ff2020'; x.shadowBlur = 50; x.beginPath(); x.arc(b[0], b[1], 8, 0, 7); x.fill(); x.restore(); }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, onResult, resize, get height() { return dh; } };
}
