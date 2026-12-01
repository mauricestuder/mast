// First-person view: you hang on the ladder and look up the mast.
// A tiny hand-made 3D renderer on Canvas 2D (no library, so the game still works offline).
// World units are metres: X across the ladder, Y up (hold i sits at i + OFF), Z away from you.
import { stubLook } from './grip.js';
import { TOP, ZONES, zoneAt } from './course.js';
import { hanging, fallProgress, swingOut } from './game.js';

const OFF = 2;
// Sizes come from the side view (in metres), squeezed across by K: the side view's climber is a
// giant who spans the ladder, in first person you are a normal size. The 3D mast is squeezed the same way.
const K = 0.4;
const CAMZ = -0.8;  // your eyes, in front of the ladder
const NEAR = 0.06;
const WARN = 12;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function createFirstPerson(front, dims) {
  let x = front;
  const LAD = dims.LAD * K;  // half width of the ladder
  const HX = dims.HX * K;    // holds sit just outside the ladder
  const W = dims.W * K;      // half width of the mast
  const D = dims.W * 1.6 * K; // depth of the mast
  let LW = 1600, LH = 900, f = 500, cx0 = 800, cy0 = 450;
  let pitch = 0.9, sp = 0, cp = 1, ey = 0;
  let pitchNow = 0.9, roll = 0;

  // camera space: [right, up, forward]
  function cam(X, Y, Z) {
    const dy = Y - ey, dz = Z - CAMZ;
    return [X, dy * cp - dz * sp, dy * sp + dz * cp];
  }
  const scr = (c) => [cx0 + f * c[0] / c[2], cy0 - f * c[1] / c[2]];
  function project(X, Y, Z) { const c = cam(X, Y, Z); return c[2] > NEAR ? [...scr(c), c[2]] : null; }

  // a 3D line, clipped at the near plane; width in metres
  function line(a, b, w, min = 1) {
    let A = cam(...a), B = cam(...b);
    if (A[2] < NEAR && B[2] < NEAR) return;
    if (A[2] < NEAR || B[2] < NEAR) {
      const t = (NEAR - A[2]) / (B[2] - A[2]);
      const P = [lerp(A[0], B[0], t), lerp(A[1], B[1], t), NEAR];
      if (A[2] < NEAR) A = P; else B = P;
    }
    const p = scr(A), q = scr(B);
    x.lineWidth = clamp(w * f / ((A[2] + B[2]) / 2), min, Math.max(min, w * 90));
    x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke();
  }

  function quad(pts) {
    const P = pts.map((p) => project(...p));
    if (P.some((p) => !p)) return false;
    x.beginPath(); x.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) x.lineTo(P[i][0], P[i][1]);
    x.closePath(); x.fill();
    return true;
  }


  // ---------- round metal tubes in perspective (the bars) ----------
  const PALS = {
    steel: ['#ffffff', '#d3dae1', '#8a959f', '#3a424b'],
    rust: ['#e39a5c', '#a8582c', '#6b3016', '#2e1408'],
    ice: ['#ffffff', '#b8ecff', '#4aa8dc', '#1f5578'],
    tape: ['#d8ffe8', '#62f2a0', '#1fa05c', '#0b4d2a'],
    dark: ['#8a929c', '#4f5862', '#2c333a', '#14181c'],
    broken: ['#6c7078', '#34373d', '#1a1c20', '#08090b'],
  };
  const hash = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  // a lit cylinder between two 3D points; returns its screen ends, radii and the "up" normal
  function tube(A, B, rad, pal, caps = true) {
    let a = cam(...A), b = cam(...B);
    if (a[2] < NEAR && b[2] < NEAR) return null;
    if (a[2] < NEAR || b[2] < NEAR) {
      const t = (NEAR - a[2]) / (b[2] - a[2]), P = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), NEAR];
      if (a[2] < NEAR) a = P; else b = P;
    }
    const p = scr(a), q = scr(b), ra = rad * f / a[2], rb = rad * f / b[2];
    const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
    let nx = -dy / L, ny = dx / L;
    if (ny > 0) { nx = -nx; ny = -ny; } // n points up the screen: the lit side
    const rm = Math.max(ra, rb), mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    const g = x.createLinearGradient(mx + nx * rm, my + ny * rm, mx - nx * rm, my - ny * rm);
    g.addColorStop(0, pal[1]); g.addColorStop(0.18, pal[0]); g.addColorStop(0.42, pal[1]); g.addColorStop(0.78, pal[2]); g.addColorStop(1, pal[3]);
    const body = () => {
      x.beginPath();
      x.moveTo(p[0] + nx * ra, p[1] + ny * ra); x.lineTo(q[0] + nx * rb, q[1] + ny * rb);
      x.lineTo(q[0] - nx * rb, q[1] - ny * rb); x.lineTo(p[0] - nx * ra, p[1] - ny * ra); x.closePath();
    };
    const ang = Math.atan2(dy, dx);
    x.fillStyle = g; body(); x.fill();
    if (caps) for (const [c, r] of [[p, ra], [q, rb]]) { x.beginPath(); x.ellipse(c[0], c[1], r * 0.38, r, ang, 0, 7); x.fill(); }
    x.strokeStyle = 'rgba(8,10,14,.55)'; x.lineWidth = Math.max(0.8, rm * 0.12);
    body(); x.stroke();
    return { p, q, ra, rb, nx, ny, ang };
  }
  // the standoff from the pole and a clamp round it
  function mount(sd, y, X, rad, rust) {
    const pal = rust ? PALS.rust : PALS.dark;
    tube([sd * LAD, y - rad * 1.5, 0], [sd * LAD, y + rad * 1.5, 0], rad * 1.35, pal);
    tube([sd * LAD, y, 0], [X, y, BZ], rad * 0.6, pal);
  }
  const BH = dims.HL / 2 * K, BR = BH * 0.17, BZ = -0.2 * K; // bar half length, radius, depth in front of the pole
  // one whole bar on pole sd; returns where a glove closes round it
  function bar(sd, y, kind, next, now, i, swing = null) {
    let out = sd * (HX + BH), inn = sd * (HX - BH);
    if (swing !== null) { // a swinging bar turns round its pole: from in reach to pointing outward
      const dx = sd * (LAD - HX) * (1 - Math.cos(swing * Math.PI)) * 1.0 + sd * BH * 2 * swing;
      out += dx; inn += dx;
      const pp = project(sd * LAD, y, 0);
      if (pp) {
        const r = Math.max(8, (LAD - HX + BH) * f / pp[2]);
        x.save(); x.strokeStyle = `rgba(255,216,74,${0.35 + 0.4 * (1 - swing)})`; x.lineWidth = 3; x.setLineDash([6, 6]);
        x.beginPath(); x.ellipse(pp[0], pp[1], r, r * 0.25, 0, 0, 7); x.stroke(); x.restore();
      }
    }
    mount(sd, y, out, BR, kind === 'rust');
    if (next) {
      const a = project(out, y, BZ), b = project(inn, y, BZ);
      if (a && b) {
        const pl = 0.5 + 0.5 * Math.sin(now / 110), r = BR * f / a[2];
        x.save(); x.lineCap = 'round'; x.shadowColor = '#7dffb0'; x.shadowBlur = r * (2 + pl * 2);
        x.strokeStyle = `rgba(125,255,176,${0.35 + pl * 0.3})`; x.lineWidth = r * (3 + pl);
        x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.restore();
      }
    }
    const t = tube([out, y, BZ], [inn, y, BZ], BR, PALS[kind]);
    if (!t) return null;
    const at = (u) => [lerp(t.p[0], t.q[0], u), lerp(t.p[1], t.q[1], u)], rAt = (u) => lerp(t.ra, t.rb, u);
    if (next && kind === 'steel') {
      // green grip tape round the middle, with a spiral wrap
      const tp = tube([lerp(out, inn, 0.2), y, BZ], [lerp(out, inn, 0.8), y, BZ], BR * 1.06, PALS.tape, false);
      if (tp) {
        x.strokeStyle = 'rgba(0,60,30,.5)'; x.lineWidth = Math.max(1, tp.ra * 0.22);
        for (let k = 1; k < 8; k++) {
          const u = k / 8, c = [lerp(tp.p[0], tp.q[0], u), lerp(tp.p[1], tp.q[1], u)], r = lerp(tp.ra, tp.rb, u) * 0.95;
          x.beginPath(); x.moveTo(c[0] + tp.nx * r + 4 * Math.cos(tp.ang) * r * 0.2, c[1] + tp.ny * r); x.lineTo(c[0] - tp.nx * r - Math.cos(tp.ang) * r * 0.5, c[1] - tp.ny * r); x.stroke();
        }
      }
    }
    if (kind === 'rust') {
      for (let k = 0; k < 9; k++) {
        const u = 0.08 + hash(i, k) * 0.84, c = at(u), r = rAt(u), o = (hash(i, k + 9) - 0.4) * r * 1.4;
        x.fillStyle = k % 2 ? 'rgba(40,14,4,.75)' : 'rgba(255,160,90,.6)';
        x.beginPath(); x.ellipse(c[0] - t.nx * o, c[1] - t.ny * o, r * (0.18 + hash(i, k + 3) * 0.2), r * 0.14, t.ang, 0, 7); x.fill();
      }
      // a crack right through it
      const c = at(0.5), r = rAt(0.5);
      x.strokeStyle = '#ffb070'; x.lineWidth = Math.max(1, r * 0.2);
      x.beginPath(); x.moveTo(c[0] - r * 0.4 + t.nx * r, c[1] + t.ny * r); x.lineTo(c[0] + r * 0.2, c[1]); x.lineTo(c[0] - r * 0.1 - t.nx * r, c[1] - t.ny * r); x.stroke();
    }
    if (kind === 'ice') {
      x.fillStyle = 'rgba(255,255,255,.95)';
      for (let k = 0; k < 10; k++) { const u = hash(i, k), c = at(u), r = rAt(u); x.beginPath(); x.arc(c[0] + t.nx * r * 0.75, c[1] + t.ny * r * 0.75, r * (0.15 + hash(i, k + 2) * 0.2), 0, 7); x.fill(); }
      // icicles underneath
      x.fillStyle = 'rgba(220,248,255,.9)';
      for (let k = 0; k < 4; k++) {
        const u = 0.15 + k * 0.23, c = at(u), r = rAt(u), l = r * (1.2 + hash(i, k + 7) * 1.6);
        x.beginPath(); x.moveTo(c[0] - r * 0.3, c[1] + r * 0.8); x.lineTo(c[0] + r * 0.3, c[1] + r * 0.8); x.lineTo(c[0], c[1] + r * 0.8 + l); x.fill();
      }
    }
    // the hold you grab first: it looks slightly worn shiny where hands go
    return { at: at(0.5), h: rAt(0.5) * 2 };
  }
  // the other pole's bar has snapped: a dark bent stump with a glowing torn end and sparks
  function broken(sd, y, now, i) {
    const { len, bend } = stubLook(i), L = BH * 2 * len, out = sd * (HX + BH);
    mount(sd, y, out, BR, false);
    const end = [out - sd * Math.cos(bend) * L, y - Math.sin(bend) * L, BZ];
    const t = tube([out, y, BZ], end, BR * 0.92, PALS.broken, false);
    if (!t) return;
    const [qx, qy] = t.q, r = t.rb;
    x.save();
    const glow = x.createRadialGradient(qx, qy, 0, qx, qy, r * 3.2);
    glow.addColorStop(0, 'rgba(255,200,90,.85)'); glow.addColorStop(0.35, 'rgba(255,110,20,.45)'); glow.addColorStop(1, 'rgba(255,80,0,0)');
    x.fillStyle = glow; x.beginPath(); x.arc(qx, qy, r * 3.2, 0, 7); x.fill();
    // jagged torn face
    x.translate(qx, qy); x.rotate(t.ang);
    x.fillStyle = '#ff8a20';
    x.beginPath(); x.moveTo(-r * 0.2, -r); x.lineTo(r * 0.35, -r * 0.45); x.lineTo(-r * 0.05, -r * 0.05); x.lineTo(r * 0.45, r * 0.35); x.lineTo(0, r); x.lineTo(-r * 0.4, r * 0.2); x.closePath(); x.fill();
    x.strokeStyle = '#fff3c0'; x.lineWidth = Math.max(1, r * 0.22);
    x.beginPath(); x.moveTo(-r * 0.2, -r); x.lineTo(r * 0.35, -r * 0.45); x.lineTo(-r * 0.05, -r * 0.05); x.lineTo(r * 0.45, r * 0.35); x.lineTo(0, r); x.stroke();
    x.restore();
    for (let d = 0; d < 4; d++) {
      const u = (now / 650 + d / 4 + hash(i, 50)) % 1;
      x.fillStyle = `rgba(255,${180 + d * 18},60,${1 - u})`;
      x.beginPath(); x.arc(qx + (d - 1.5) * r * 0.4 + Math.sin(u * 7 + d) * r * 0.3, qy + r + u * r * 6, Math.max(1, r * 0.16), 0, 7); x.fill();
    }
  }

  function setup(run, now, a, st) {
    LW = a.LW; LH = a.LH;
    const portrait = LH > LW * 1.2;
    f = Math.min(LW * (portrait ? 0.5 : 0.58), LH * 0.72);
    // pitch: look up the ladder; look down while falling
    let target = portrait ? 0.82 : 0.9;
    roll = 0;
    if (run.mode === 'falling') {
      if (run.safe) target = 0.55;
      else if (hanging(run, now)) target = 1.05; // your eyes go to the hands slipping off
      else {
        const p = fallProgress(run, now), L = run.fall.look, hit = L.hit !== null && p > L.hit ? 1 : 0;
        target = L.pitch + hit * 0.35 * Math.sin((now - run.fall.t0) / 40);
        roll = L.dir * (Math.sin((now - run.fall.t0) / (150 / L.wobble)) * (0.15 + 0.4 * p) + p * 0.6 * L.spin) - hit * L.dir * 0.5;
      }
    }
    if (run.mode === 'down') target = -1.1;
    pitchNow += (target - pitchNow) * Math.min(1, a.dt * (run.mode === 'falling' ? 18 : 5));
    pitch = pitchNow; sp = Math.sin(pitch); cp = Math.cos(pitch);
    cx0 = LW / 2;
    // put the ladder's vanishing point near the top of the screen (while climbing)
    cy0 = LH * (portrait ? 0.1 : 0.08) + f / Math.tan(portrait ? 0.82 : 0.9);
    const bob = run.mode === 'climb' || run.mode === 'event' ? (1 - clamp((now - a.grabT) / 180)) * 0.08 : 0;
    ey = a.dh + OFF - 0.8 - bob; // the hold you hang on is above your head
  }

  // ---------- scenery ----------
  function ground(f01, dh, footing = true) {
    // horizon: where a level line of sight lands on screen
    const hy = cy0 + f * Math.tan(pitch);
    if (hy > LH + 10) return;
    const g = x.createLinearGradient(0, Math.max(0, hy), 0, LH);
    const dark = clamp(f01 * 1.6);
    const near = clamp(1 - dh / 25); // close to the ground: dusty brown
    g.addColorStop(0, `rgb(${Math.round(lerp(184, 42, dark))},${Math.round(lerp(121, 28, dark))},${Math.round(lerp(78, 38, dark))})`);
    g.addColorStop(1, near > 0 ? '#c88a58' : `rgb(${Math.round(lerp(107, 18, dark))},${Math.round(lerp(62, 12, dark))},${Math.round(lerp(42, 20, dark))})`);
    x.fillStyle = g; x.fillRect(0, Math.max(0, hy), LW, LH - Math.max(0, hy) + 10);
    if (!footing) return;
    // concrete footing under the mast
    x.fillStyle = '#6d6a72';
    quad([[-W - 0.6, 0.02, -1.2], [W + 0.6, 0.02, -1.2], [W + 0.6, 0.02, D + 0.6], [-W - 0.6, 0.02, D + 0.6]]);
  }

  function clouds(dh, now) {
    const k = clamp(1 - Math.abs(dh - 300) / 55);
    if (k <= 0) return;
    // a few cloud banks drifting past at their height
    for (let i = 0; i < 7; i++) {
      const m = 258 + i * 13 + OFF, p = project(Math.sin(i * 2.1) * 6 + Math.sin(now / 9000 + i) * 2, m, 5 + (i % 3) * 3);
      if (!p) continue;
      const r = 3.2 * f / p[2];
      x.fillStyle = 'rgba(235,215,230,.25)';
      x.beginPath(); x.ellipse(p[0], p[1], r * 2.2, r * 0.45, 0, 0, 7); x.fill();
    }
  }

  function fog(dh) {
    const k = clamp(1 - Math.abs(dh - 300) / 45);
    if (k <= 0) return;
    x.fillStyle = `rgba(228,206,222,${0.45 * k})`; x.fillRect(0, 0, LW, LH);
  }

  // ---------- the mast ----------
  function tower(run, now, dh, gl) {
    if (gl) return labels();
    const lo = Math.max(0, Math.floor(ey - 3)), hi = Math.min(TOP + OFF + 0.5, ey + 70);
    const fade = (y) => clamp(1.15 - (y - ey) / 70, 0.15);
    x.lineCap = 'butt';
    // back legs and back / side bracing (drawn first: they are behind)
    x.strokeStyle = '#2e2536';
    for (let m = Math.floor(lo / 4) * 4; m <= hi; m += 4) {
      if (m >= TOP + OFF) continue;
      x.globalAlpha = fade(m);
      line([-W, m, D], [W, m, D], 0.08);
      line([-W, m, D], [W, m + 4, D], 0.06); line([W, m, D], [-W, m + 4, D], 0.06);
      for (const sd of [-1, 1]) {
        line([sd * W, m, 0], [sd * W, m, D], 0.08);
        line([sd * W, m, 0], [sd * W, m + 4, D], 0.06); line([sd * W, m, D], [sd * W, m + 4, 0], 0.06);
      }
      line([-W, m, 0], [W, m, 0], 0.08); // front: only a horizontal frame, the ladder runs up the middle
    }
    x.globalAlpha = 1;
    x.strokeStyle = '#241c2a';
    for (const sd of [-1, 1]) { line([sd * W, lo, D], [sd * W, hi, D], 0.16); line([sd * W, lo, 0], [sd * W, hi, 0], 0.18); }
    // rust streaks (decoration, fixed per metre)
    x.fillStyle = 'rgba(150,65,25,.45)';
    for (let m = lo; m <= hi; m++) if ((m * 7919) % 23 === 0) { const sd = m % 2 ? 1 : -1; quad([[sd * W - 0.09, m, -0.01], [sd * W + 0.09, m, -0.01], [sd * W + 0.09, m - 0.55, -0.01], [sd * W - 0.09, m - 0.55, -0.01]]); }

    // two separate climbing poles, nothing to grab between them
    const lhi = Math.min(TOP + OFF + 0.5, ey + 60);
    x.strokeStyle = '#4a3e52';
    for (const sd of [-1, 1]) line([sd * LAD, lo, 0], [sd * LAD, lhi, 0], 0.08);

    // aviation lights every 50 m
    const blink = (now % 1500) < 900;
    for (let m = 50; m <= TOP; m += 50) {
      const y = m + OFF;
      if (y < ey - 4 || y > ey + 80) continue;
      for (const sd of [-1, 1]) {
        const p = project(sd * W, y, -0.05);
        if (!p) continue;
        const r = Math.max(3, 0.13 * f / p[2]);
        x.save(); x.shadowColor = '#ff2020'; x.shadowBlur = blink ? 30 : 6; x.fillStyle = blink ? '#ff3a30' : '#601010';
        x.beginPath(); x.arc(p[0], p[1], r, 0, 7); x.fill(); x.restore();
        if (sd > 0) {
          x.fillStyle = 'rgba(255,255,255,.45)'; x.font = `bold ${Math.round(clamp(0.28 * f / p[2], 11, 40))}px system-ui, sans-serif`; x.textAlign = 'left';
          x.fillText(m + ' m', p[0] + r + 8, p[1] + 5);
        }
      }
    }

    // the top: platform overhead with a hatch for the ladder, then the antenna
    const py = TOP + OFF + 0.5;
    if (py < ey + 80) {
      x.fillStyle = '#3a3242';
      const a = -W - 0.6, b = W + 0.6, z0 = -1.0, z1 = D + 0.6;
      quad([[a, py, z0], [-0.55, py, z0], [-0.55, py, z1], [a, py, z1]]);
      quad([[0.55, py, z0], [b, py, z0], [b, py, z1], [0.55, py, z1]]);
      quad([[-0.55, py, 0.35], [0.55, py, 0.35], [0.55, py, z1], [-0.55, py, z1]]);
      x.strokeStyle = '#4a4054';
      line([a, py, z0], [b, py, z0], 0.1);
      x.strokeStyle = '#241c2a'; line([0, py, D / 2], [0, py + 9, D / 2], 0.2);
      const p = project(0, py + 9.2, D / 2);
      if (p) {
        x.save(); x.shadowColor = '#ff2020'; x.shadowBlur = blink ? 50 : 10; x.fillStyle = blink ? '#ff4030' : '#702020';
        x.beginPath(); x.arc(p[0], p[1], Math.max(4, 0.25 * f / p[2]), 0, 7); x.fill(); x.restore();
      }
    }
  }

  // with the 3D mast: only the height signs next to its aviation lights
  function labels() {
    for (let m = 50; m <= TOP; m += 50) {
      const y = m + OFF;
      if (y < ey - 4 || y > ey + 80) continue;
      const p = project(W, y, -0.05);
      if (!p) continue;
      x.fillStyle = 'rgba(255,255,255,.55)'; x.font = `bold ${Math.round(clamp(0.28 * f / p[2], 11, 40))}px system-ui, sans-serif`; x.textAlign = 'left';
      x.fillText(m + ' m', p[0] + Math.max(10, 0.2 * f / p[2]), p[1] + 5);
    }
  }

  function recordRing(record) {
    if (record <= 3 || record >= TOP) return;
    const y = record + OFF;
    if (y < ey - 2 || y > ey + 60) return;
    x.save(); x.setLineDash([14, 10]); x.strokeStyle = '#ffd84a'; x.shadowColor = '#ffd84a'; x.shadowBlur = 12;
    const m = 0.25;
    line([-W - m, y, -m], [W + m, y, -m], 0.06, 2);
    line([-W - m, y, -m], [-W - m, y, D + m], 0.06, 2);
    line([W + m, y, -m], [W + m, y, D + m], 0.06, 2);
    x.restore();
    const p = project(W + m, y, -m);
    if (p) {
      x.fillStyle = '#ffd84a'; x.font = `bold ${Math.round(clamp(0.3 * f / p[2], 12, 30))}px system-ui, sans-serif`; x.textAlign = 'left';
      x.fillText('RECORD ' + record + ' m', p[0] + 10, p[1] + 6);
    }
  }

  // ---------- holds ----------
  function holds(run, now, flash) {
    if ((run.mode === 'falling' && !hanging(run, now)) || run.mode === 'down') return;
    const c = run.course;
    let look = ZONES[zoneAt(run.h)].look;
    if (flash > 0.3) look += 4;
    // k starts at 1: the hold you are already holding is not drawn, it only gets in the way under your glove
    for (let k = look; k >= 1; k--) {
      const i = run.h + k;
      if (i > TOP || i < 1) continue;
      const y = i + OFF, side = c.sides[i] === 'L' ? -1 : 1, X = side * HX;
      const rusty = c.events[i] && c.events[i].type === 'rust' && !run.done.has(i);
      const slick = c.events[i] && c.events[i].type === 'slip' && !run.done.has(i);
      const so = swingOut(run, i, now);
      const next = k === 1 && (run.mode === 'climb' || so !== null);
      const kind = rusty ? 'rust' : slick ? 'ice' : 'steel';
      x.save();
      x.globalAlpha = k <= 1 ? 1 : clamp(1.05 - k * 0.13, 0.25);
      broken(-side, y, now, i); // the other pole: its bar has broken
      bar(side, y, kind, next, now, i, so);
      x.restore();
    }
  }

  // ---------- warnings ahead (same rules as the side view) ----------
  function warnings(run, now, flash) {
    if (run.mode === 'falling' || run.mode === 'down') return;
    const c = run.course, look = ZONES[zoneAt(run.h)].look + (flash > 0.3 ? 4 : 0);
    for (let k = WARN; k >= 1; k--) {
      const i = run.h + k, e = c.events[i];
      if (i > TOP || !e || run.done.has(i)) continue;
      const y = i + OFF, sd = e.side === 'L' ? -1 : 1;
      x.save();
      x.globalAlpha = clamp(1.15 - k * 0.04, 0.6) * (0.85 + 0.15 * Math.sin(now / 120));
      if (e.type === 'gust') {
        const p = project(sd * (W + 1.0), y, 0);
        if (p) {
          const u = clamp(f / p[2] * 0.012, 0.25, 2.2);
          x.translate(p[0], p[1]); x.scale(u, u);
          x.strokeStyle = '#dff4ff'; x.lineWidth = 6; x.lineCap = 'round'; x.shadowColor = '#9fd8ff'; x.shadowBlur = 12;
          for (let n = 0; n < 3; n++) {
            const off = ((now / 260 + n / 3) % 1) * 30, yy = -22 + n * 22, len = 80 - n * 14;
            x.beginPath(); x.moveTo(sd * (40 - off), yy); x.lineTo(-sd * (len - 40 + off), yy);
            x.arc(-sd * (len - 40 + off), yy - 7, 7, Math.PI / 2, sd > 0 ? Math.PI * 1.6 : -Math.PI * 0.6, sd > 0);
            x.stroke();
          }
          x.fillStyle = '#dff4ff'; const ax = -sd * 64;
          x.beginPath(); x.moveTo(ax - sd * 30, 0); x.lineTo(ax, -18); x.lineTo(ax, 18); x.fill();
        }
      } else if (e.type === 'bird') {
        const p = project(sd * W, y + 0.1, -0.1);
        if (p) {
          const u = clamp(f / p[2] * 0.016, 0.35, 3);
          x.translate(p[0], p[1] - Math.abs(Math.sin(now / 180 + i)) * 5 * u); x.scale(-sd * u, u);
          perched(now);
        }
      } else if (e.type === 'debris') {
        const p = project(sd * W * 0.8, y + 0.3, -0.05);
        if (p) { const u = clamp(f / p[2] * 0.014, 0.3, 2.5); chunk(p[0], p[1], u, Math.sin(now / 160 + i) * 0.35, true); }
      } else if (e.type === 'swing') {
        // the bar itself shows it, swinging
      } else if (k > look) {
        const p = project(0, y, -0.02);
        if (p) {
          const u = clamp(f / p[2] * 0.012, 0.3, 2);
          x.translate(p[0], p[1]); x.scale(u, u);
          if (e.type === 'slip') {
            x.fillStyle = '#5cc8ff'; x.shadowColor = '#9fe4ff'; x.shadowBlur = 14;
            x.beginPath(); x.moveTo(0, -14); x.quadraticCurveTo(11, 2, 0, 10); x.quadraticCurveTo(-11, 2, 0, -14); x.fill();
          } else {
            x.fillStyle = '#b0552a'; x.shadowColor = '#ff7a2a'; x.shadowBlur = 12;
            x.beginPath(); x.moveTo(-12, -6); x.lineTo(4, -10); x.lineTo(12, 2); x.lineTo(-2, 9); x.lineTo(-10, 4); x.fill();
          }
        }
      }
      x.restore();
    }
  }

  // a chunk of loose plate with a bolt (warning on the tower, and what falls at you)
  function chunk(px, py, u, rot, warn = false) {
    x.save(); x.translate(px, py); x.scale(u, u); x.rotate(rot);
    x.shadowColor = '#ff8a3a'; x.shadowBlur = 14; x.fillStyle = '#6b4a3a';
    x.beginPath(); x.moveTo(-16, -10); x.lineTo(12, -14); x.lineTo(18, 6); x.lineTo(2, 14); x.lineTo(-14, 8); x.closePath(); x.fill();
    x.shadowBlur = 0; x.fillStyle = '#a8705a'; x.fillRect(-10, -8, 18, 4);
    x.fillStyle = '#d8d8d8'; x.beginPath(); x.arc(6, 4, 3, 0, 7); x.fill();
    x.restore();
    if (warn) { x.save(); x.fillStyle = '#ffc531'; x.font = '800 24px "Barlow Condensed", sans-serif'; x.textAlign = 'center'; x.fillText('!', px, py - 22 * u); x.restore(); }
  }
  function debris(run, now, drops) {
    if (run.mode === 'event' && run.ev.type === 'debris') {
      const ev = run.ev, t = clamp((now - ev.t0) / ev.window), sd = ev.side === 'L' ? -1 : 1;
      // it drops straight down the pole on its side, toward your hand
      const p = project(sd * HX, lerp(ey + 9, ey + 0.9, t * t), -0.12);
      if (p) chunk(p[0], p[1], clamp(f / p[2] * 0.02, 0.4, 6), now / 90);
      if (t < 0.6) {
        x.fillStyle = `rgba(255,197,49,${0.6 + 0.4 * Math.sin(now / 50)})`; x.font = 'bold 70px system-ui, sans-serif'; x.textAlign = 'center';
        x.fillText('▼', sd < 0 ? LW * 0.3 : LW * 0.7, 80);
      }
    }
    for (const d of drops || []) {
      const t = (now - d.t) / 900, p = project(d.sd * (HX + t * 0.5), ey + 0.9 - t * t * 10, -0.12 - t * 0.3);
      if (p) chunk(p[0], p[1], clamp(f / p[2] * 0.02, 0.4, 6), now / 80);
    }
  }

  function perched(now) {
    x.fillStyle = 'rgba(255,90,60,.28)'; x.beginPath(); x.arc(2, -4, 26 + Math.sin(now / 120) * 3, 0, 7); x.fill();
    x.shadowColor = '#ff7a5a'; x.shadowBlur = 16; x.fillStyle = '#1a1218';
    x.beginPath(); x.ellipse(0, 0, 16, 11, -0.3, 0, 7); x.fill();
    x.beginPath(); x.arc(12, -12, 7, 0, 7); x.fill();
    x.beginPath(); x.moveTo(-12, 2); x.lineTo(-28, 10); x.lineTo(-10, 8); x.fill();
    x.fillStyle = '#d9a04a'; x.beginPath(); x.moveTo(17, -13); x.lineTo(28, -9); x.lineTo(17, -8); x.fill();
    x.fillStyle = '#ff5a3c'; x.beginPath(); x.arc(14, -14, 2, 0, 7); x.fill();
    x.strokeStyle = '#d9a04a'; x.lineWidth = 2; x.shadowBlur = 0;
    x.beginPath(); x.moveTo(-3, 10); x.lineTo(-3, 16); x.moveTo(4, 10); x.lineTo(4, 16); x.stroke();
  }

  function flying(px, py, u, dir, flap) {
    x.save(); x.translate(px, py); x.scale(dir * u, u);
    x.shadowColor = 'rgba(255,220,200,.9)'; x.shadowBlur = 10; x.fillStyle = '#1a1218';
    x.beginPath(); x.ellipse(0, 0, 26, 9, 0, 0, 7); x.fill();
    x.beginPath(); x.arc(24, -6, 8, 0, 7); x.fill();
    x.fillStyle = '#d9a04a'; x.beginPath(); x.moveTo(30, -6); x.lineTo(44, -2); x.lineTo(30, -1); x.fill();
    x.fillStyle = '#1a1218';
    const w = Math.sin(flap) * 34;
    x.beginPath(); x.moveTo(-6, -2); x.quadraticCurveTo(-20, -30 - w, -60, -20 - w); x.lineTo(-20, 4); x.fill();
    x.restore();
  }

  function birds(run, now, flyby) {
    if (run.mode === 'event' && run.ev.type === 'bird') {
      const ev = run.ev, t = clamp((now - ev.t0) / ev.window), sd = ev.side === 'L' ? -1 : 1;
      // it comes straight at you from its side and gets bigger
      const p = project(lerp(sd * 4.5, sd * 0.55, t), lerp(ey + 6, ey + 1.2, t), lerp(2, -0.25, t));
      if (p) flying(p[0], p[1] + Math.sin(now / 120) * 6, clamp(f / p[2] * 0.012, 0.3, 6), -sd, now / 70);
      if (t < 0.5) {
        x.fillStyle = `rgba(255,80,60,${0.6 + 0.4 * Math.sin(now / 50)})`; x.font = 'bold 70px system-ui, sans-serif'; x.textAlign = 'center';
        x.fillText('!', sd < 0 ? 40 : LW - 40, LH * 0.45);
      }
    }
    for (const b of flyby) {
      const sd = b.side === 'L' ? -1 : 1, t = b.t;
      const p = project(sd * 0.55 - sd * t * 9, ey + 1.2 + t * 4, -0.25 + t * 2);
      if (p) flying(p[0], p[1], clamp(f / p[2] * 0.012, 0.3, 6), -sd, now / 70);
    }
  }

  function particles(parts, cxSide, rung) {
    for (const p of parts) {
      const q = project((p.x - cxSide) / rung * 0.3, p.m, -0.15);
      if (!q) continue;
      x.globalAlpha = 1 - p.t / p.life; x.fillStyle = p.color;
      const sz = clamp(p.size * f / q[2] * 0.004, 1, 10);
      x.fillRect(q[0], q[1], sz, sz);
    }
    x.globalAlpha = 1;
  }

  // ---------- your hands ----------
  // Hand over hand: one glove on the hold just grabbed, the other on the hold below it.
  // The held bars are drawn here, right under the gloves, so the hands really close round them.
  function heldBar(run, now, i) {
    if (i < 1 || i > TOP) return null;
    const c = run.course, sd = c.sides[i] === 'L' ? -1 : 1, y = i + OFF;
    if (!project(sd * HX, y, BZ)) return null;
    const ev = run.mode === 'event' && run.ev && run.ev.i === i ? run.ev.type : null;
    const kind = ev === 'rust' ? 'rust' : ev === 'slip' ? 'ice' : 'steel';
    let g = null;
    const b = { draw() { x.save(); g = bar(sd, y, kind, false, now, i); x.restore(); if (g) { b.at = g.at; b.h = g.h; } }, side: sd };
    const p = project(sd * HX, y, BZ);
    b.at = [p[0], p[1]]; b.h = BR * 2 * f / p[2];
    return b;
  }
  function hands(run, now, grabT) {
    if (run.mode === 'down') return;
    const u = Math.min(LW / 720, LH / 900);
    const side = run.lastSide === 'L' ? -1 : 1;
    const ev = run.mode === 'event' ? run.ev : null;
    const floorY = LH * 0.97;
    const at = (X, Y, Z) => {
      const p = project(X, Y, Z);
      if (!p) return [cx0 + Math.sign(X) * LW * 0.3, floorY];
      return [p[0], Math.min(p[1], floorY)];
    };
    const hang = hanging(run, now), onLadder = run.mode !== 'falling' || hang;
    // where each hand holds on: a bar, or a ladder rail below the first hold
    const spot = (j, railSide) => {
      const b = onLadder ? heldBar(run, now, j) : null;
      if (b) return { p: b.at, bar: b, side: b.side };
      return { p: at(railSide * LAD, j + OFF, -0.04), bar: null, side: railSide };
    };
    const sU = run.h >= 1 ? (run.course.sides[run.h] === 'L' ? -1 : 1) : side;
    const top = spot(run.h, sU);
    // the lower hold is often already below the bottom of the screen: then that hand rests on the
    // ladder rail just under you, where you can still see it
    let low = spot(run.h - 1, -sU);
    if (!low.bar || low.p[1] > LH * 0.9) {
      // the poles stand wide apart: hold the pole a little higher up so the glove stays in view
      const q = at(-sU * LAD, run.h + OFF + 0.3, -0.04);
      low = { p: [clamp(q[0], LW * 0.1, LW * 0.9), q[1]], bar: null, side: -sU };
    }
    let up = top.p, dn = low.p;
    // reach: the new hand travels up from two holds down to the hold just grabbed
    const climbing = run.mode === 'climb' || run.mode === 'event';
    const p = climbing ? clamp((now - grabT) / 150) : 1, e = 1 - (1 - p) * (1 - p);
    if (p < 1) {
      const from = spot(run.h - 2, sU).p;
      up = [lerp(from[0], up[0], e) + sU * Math.sin(Math.PI * p) * 40 * u, lerp(from[1], up[1], e)];
    }
    if (ev && ev.type === 'slip') { const s = 40 * u + Math.sin(now / 40) * 10 * u; up = [up[0], up[1] + s]; dn = [dn[0], dn[1] + s * 0.6]; }
    if (ev && ev.type === 'rust') up = [up[0] + Math.sin(now / 30) * 8 * u, up[1] + 30 * u];
    if (ev && ev.type === 'gust') { const g = (ev.side === 'L' ? 1 : -1) * Math.sin(now / 60) * 10 * u; up = [up[0] + g, up[1]]; dn = [dn[0] + g, dn[1]]; }
    let slid = 0;
    if (hang) { // the grip goes: both gloves slide off their bars
      const k = (now - run.fall.t0) / run.fall.hang; slid = k;
      const d = k * k * 150 * u, j = Math.sin(now / 22) * 6 * u * k;
      up = [up[0] + j, up[1] + d]; dn = [dn[0] - j, dn[1] + d * 0.8];
    }
    if (run.mode === 'falling' && !run.safe && !hang) {
      up = [cx0 + side * LW * 0.28 + Math.sin(now / 70) * 40 * u, LH * 0.55 + Math.cos(now / 80) * 60 * u];
      dn = [cx0 - side * LW * 0.3 + Math.cos(now / 70) * 40 * u, LH * 0.6 + Math.sin(now / 90) * 60 * u];
    }
    // bars first, then the arms on top of them; the lower bar sits further down, so it goes first
    if (low.bar) low.bar.draw();
    if (top.bar) top.bar.draw();
    // the arm comes from the shoulder on the side of the hold; with both holds on one side, cross over
    const armSideU = sU, armSideD = low.side === sU ? -sU : low.side;
    const gripped = (h, b) => !!b && Math.hypot(h[0] - b.at[0], h[1] - b.at[1]) < 6 * u + slid * 40 * u && slid < 0.35;
    arm(dn, armSideD, u, gripped(dn, low.bar) ? low.bar.h : 0);
    arm(up, armSideU, u, gripped(up, top.bar) ? top.bar.h : 0);
  }

  function arm(h, side, u, front) {
    const sx = h[0] + side * 240 * u, sy = LH + 120 * u; // arms come up from your shoulders, below the screen
    // forearm (sleeve) from below the screen to the wrist, with a slight elbow
    const mx = (sx + h[0]) / 2 + side * 50 * u, my = (sy + h[1]) / 2 + 30 * u;
    x.save(); x.lineCap = 'round'; x.lineJoin = 'round';
    x.strokeStyle = '#14101a'; x.lineWidth = 58 * u;
    x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(mx, my, h[0], h[1] + 26 * u); x.stroke();
    x.strokeStyle = '#3d6b8a'; x.lineWidth = 44 * u;
    x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(mx, my, h[0], h[1] + 30 * u); x.stroke();
    x.strokeStyle = '#2c5068'; x.lineWidth = 46 * u; // cuff
    const cx = lerp(mx, h[0], 0.75), cy = lerp(my, h[1] + 30 * u, 0.75);
    x.beginPath(); x.moveTo(cx, cy); x.lineTo(lerp(cx, h[0], 0.3), lerp(cy, h[1] + 30 * u, 0.3)); x.stroke();
    // glove. barH > 0: closed round a bar of that thickness — the palm sits under it and the
    // fingers curl over the top, so the bar shows between the knuckles and the cuff
    const barH = front;
    x.fillStyle = '#e0a321';
    if (barH > 0) {
      u *= Math.min(1.8, Math.max(1, barH / (24 * u))); // a near, thick bar gets a bigger hand
      const t = Math.max(barH, 14 * u);
      x.beginPath(); x.ellipse(h[0], h[1] + t * 0.55 + 12 * u, 28 * u, 20 * u, 0, 0, 7); x.fill(); // palm under the bar
      x.fillStyle = '#c98d14';
      for (let k = 0; k < 4; k++) { // fingers wrapped over the top of the bar
        const fx = h[0] - 18 * u + k * 12 * u;
        x.beginPath(); x.roundRect(fx - 6 * u, h[1] - t * 0.62, 12 * u, t * 1.05, 6 * u); x.fill();
      }
      x.fillStyle = 'rgba(0,0,0,.25)';
      for (let k = 0; k < 4; k++) { x.beginPath(); x.ellipse(h[0] - 18 * u + k * 12 * u, h[1] - t * 0.55, 5 * u, 3 * u, 0, 0, 7); x.fill(); } // knuckles
      x.fillStyle = '#e0a321';
      x.beginPath(); x.ellipse(h[0] - side * 26 * u, h[1] + t * 0.2, 8 * u, 13 * u, side * 0.5, 0, 7); x.fill(); // thumb round the front
    } else {
      x.beginPath(); x.ellipse(h[0], h[1] + 8 * u, 30 * u, 26 * u, 0, 0, 7); x.fill();
      x.fillStyle = '#c98d14';
      for (let k = 0; k < 4; k++) { x.beginPath(); x.ellipse(h[0] - 18 * u + k * 12 * u, h[1] - 10 * u, 6.5 * u, 9 * u, 0, 0, 7); x.fill(); }
      x.fillStyle = '#e0a321';
      x.beginPath(); x.ellipse(h[0] - side * 24 * u, h[1] + 6 * u, 9 * u, 14 * u, side * 0.5, 0, 7); x.fill(); // thumb
    }
    x.restore();
  }

  // the ghost of your best run: a see-through figure on the poles above you when it is ahead
  let ghostCol = '#a8ecff';
  function ghostFP(g) {
    if (!g || g.alpha <= 0.01) return;
    const y = g.h + OFF;
    if (y < ey + 0.9 || y > ey + 45) return;
    const Z = -0.22, P = (X, Y) => project(X, Y, Z);
    const head = P(0, y - 0.32), sh = P(0, y - 0.55), hip = P(0, y - 1.15);
    if (!head || !sh || !hip) return;
    const s = f / head[2], k = g.hi % 2 ? 1 : -1;
    const hands = [P(-LAD, y - (k > 0 ? 0 : 1)), P(LAD, y - (k > 0 ? 1 : 0))];
    const feet = [P(-LAD, y - 1.9), P(LAD, y - 1.75)];
    x.save();
    const fade = g.alpha * clamp((y - ey - 0.9) / 3.5, 0.15); // right above you it fades, so it never blocks the view
    x.globalAlpha = 0.42 * fade; x.strokeStyle = x.fillStyle = ghostCol; x.shadowColor = ghostCol; x.shadowBlur = 16;
    x.lineCap = 'round'; x.lineJoin = 'round';
    const seg = (a, b, w) => { if (!a || !b) return; x.lineWidth = Math.max(2, w * s); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); };
    seg(sh, hip, 0.12);
    for (const h of hands) seg(sh, h, 0.045);
    for (const ft of feet) seg(hip, ft, 0.055);
    x.beginPath(); x.arc(head[0], head[1], Math.max(3, 0.09 * s), 0, 7); x.fill();
    x.globalAlpha = 0.85 * Math.max(fade, 0.5 * g.alpha); x.shadowBlur = 0; x.fillStyle = '#c8f4ff'; x.textAlign = 'center';
    x.font = `700 ${Math.round(clamp(0.16 * s, 11, 22))}px "Barlow Condensed", sans-serif`;
    x.fillText('BEST', head[0], head[1] - Math.max(8, 0.2 * s));
    x.restore();
  }

  /** a.gl: draw the mast in 3D (the side view's model); a.back is then the 2D layer behind it */
  function draw(run, now, st, a) {
    setup(run, now, a, st);
    if (a.ghostCol) ghostCol = a.ghostCol;
    const f01 = clamp(a.dh / TOP);
    if (a.gl) {
      x = a.back; ground(f01, a.dh, false); x = front;
      a.gl({ K, ey, camZ: CAMZ, pitch, roll: a.sway * 4 + roll, f: f * a.px, cx: cx0 * a.px, cy: cy0 * a.px, near: NEAR });
    } else ground(f01, a.dh);
    clouds(a.dh, now);
    x.save();
    // gusts tilt your head
    x.translate(cx0, cy0); x.rotate(a.sway * 4 + roll); x.translate(-cx0, -cy0);
    tower(run, now, a.dh, !!a.gl);
    recordRing(st.record);
    holds(run, now, a.flash);
    warnings(run, now, a.flash);
    ghostFP(st.ghost);
    birds(run, now, a.flyby);
    debris(run, now, a.drops);
    particles(a.parts, a.cxSide, a.rung);
    x.restore();
    hands(run, now, a.grabT);
    fog(a.dh);
  }

  return { draw };
}
