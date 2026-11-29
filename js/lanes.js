// Lane view (hero.html): the climber on the left, and on the right a note highway like a rhythm game.
// There's no music and no timing: the notes are the holds ahead (← / →) and they move down one slot
// for every hold you climb. Encounters come down as full-width bars in their own slot; a gust's
// beats fall in time onto the hit line. The lanes show exactly what the tower shows: holds only as
// far ahead as the section lets you see, encounters from 12 holds ahead.

import { ZONES, zoneAt, TOP, gustPresses } from './course.js';
import { beatAt } from './game.js';

const WARN = 12;
const EV = {
  slip: { need: 'U', icon: '↑', label: 'CATCH', col: '#8fd8ff', ink: '#062433' },
  rust: { need: 'D', icon: '↓', label: 'GRAB BELOW', col: '#d0763a', ink: '#2a1206' },
  gust: { need: 'G', icon: '≋', label: 'BRACE ON THE BEAT', col: '#eef6ff', ink: '#14202c' },
  bird: { need: 'B', icon: '▼', label: 'DUCK', col: '#ff6a5a', ink: '#330a06' },
};
const STRIP = ['U', 'D', 'B', 'G'];
const STRIP_TXT = { U: ['↑', 'CATCH'], D: ['↓', 'GRAB'], B: ['▼', 'DUCK'], G: ['≋', 'BRACE'] };
const LANE = { L: { col: '#4fc8ff', dark: '#0d3a52', glyph: '←' }, R: { col: '#ff9a4a', dark: '#4f260b', glyph: '→' } };
const GREEN = '#7dffb0';
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const FONT = (px, w = 900) => `${w} ${px}px "Segoe UI", system-ui, -apple-system, Roboto, sans-serif`;

export function createLanes(canvas, { onPress, keyFor, touch }) {
  const x = canvas.getContext('2d');
  let sizedFor = '', w = 300, h = 500, dpr = 1;
  let course = null, P = null; // P[j] = slot of hold j; an encounter at hold i takes slot P[i] + 1
  let cur = 0;                 // slot at the hit line (smoothed)
  const flashes = {};          // key -> { t, ok }
  let sparks = [];
  let enabled = false;

  // geometry inside the panel (css px)
  let hitY = 0, yTop = 0, S = 60, stripY = 0;
  const STRIP_H = 58;

  const stats = document.getElementById('stats');
  const sizeKey = () => innerWidth + 'x' + innerHeight + 'x' + Math.round(stats ? stats.getBoundingClientRect().bottom : 0);
  function resize() {
    const W = innerWidth, H = innerHeight;
    if (!(W > 0 && H > 0)) return;
    sizedFor = sizeKey();
    const portrait = H > W * 1.2, narrow = W <= 620;
    w = portrait ? Math.round(W * 0.47) : Math.round(clamp(W * 0.34, 280, 470));
    const left = portrait ? W - w - 10 : Math.min(W - w - 16, Math.round(W * 0.73 - w / 2));
    // below the HUD: on narrow screens its stats are stacked down the right side
    const hud = stats && stats.getBoundingClientRect();
    const top = Math.max(narrow ? 168 : 96, hud && hud.height ? Math.round(hud.bottom + 10) : 0);
    h = Math.max(260, H - top - 14);
    dpr = Math.min(2, devicePixelRatio || 1);
    Object.assign(canvas.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px', right: 'auto', bottom: 'auto' });
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    stripY = h - STRIP_H;
    hitY = stripY - 58;
    yTop = 26;
    S = (hitY - yTop) / 6.4;
  }

  function setCourse(c) {
    course = c;
    P = new Array(TOP + 2).fill(0);
    for (let j = 1; j <= TOP + 1; j++) P[j] = P[j - 1] + 1 + (c.events[j - 1] ? 1 : 0);
  }
  const slotAt = (v) => { // P at a fractional hold number
    const j = clamp(Math.floor(v), 0, TOP), f = clamp(v - j, 0, 1);
    return P[j] + (P[Math.min(TOP + 1, j + 1)] - P[j]) * f;
  };

  // perspective: the highway narrows towards the top
  const depth = (y) => clamp((hitY - y) / (hitY - yTop), -0.3, 1.2);
  const scaleAt = (y) => 1 - 0.38 * depth(y);
  const laneX = (side, y) => w / 2 + (side === 'L' ? -1 : 1) * w * 0.21 * scaleAt(y);
  const halfW = (y) => w * 0.46 * scaleAt(y);

  function rrect(cx, cy, ww, hh, r) { x.beginPath(); x.roundRect(cx - ww / 2, cy - hh / 2, ww, hh, r); }

  function highway(now) {
    const yb = stripY - 6;
    x.save();
    x.beginPath();
    x.moveTo(w / 2 - halfW(yTop - 20), yTop - 20); x.lineTo(w / 2 + halfW(yTop - 20), yTop - 20);
    x.lineTo(w / 2 + halfW(yb), yb); x.lineTo(w / 2 - halfW(yb), yb); x.closePath();
    const g = x.createLinearGradient(0, yTop, 0, yb);
    g.addColorStop(0, 'rgba(10,8,22,0)'); g.addColorStop(0.18, 'rgba(12,10,26,.72)'); g.addColorStop(1, 'rgba(14,10,28,.9)');
    x.fillStyle = g; x.fill();
    x.clip();
    // slot lines scrolling down as you climb
    x.strokeStyle = 'rgba(255,255,255,.07)'; x.lineWidth = 2;
    const off = cur - Math.floor(cur);
    for (let k = -1; k < 9; k++) {
      const y = hitY - (k + 0.5 - off) * S;
      x.beginPath(); x.moveTo(w / 2 - halfW(y), y); x.lineTo(w / 2 + halfW(y), y); x.stroke();
    }
    // lane glow and the divider
    for (const s of ['L', 'R']) {
      const gl = x.createLinearGradient(0, yTop, 0, hitY);
      gl.addColorStop(0, 'rgba(0,0,0,0)'); gl.addColorStop(1, s === 'L' ? 'rgba(79,200,255,.10)' : 'rgba(255,154,74,.10)');
      x.fillStyle = gl;
      x.beginPath();
      const inner = (y) => w / 2 + (s === 'L' ? -1 : 1) * 3, outer = (y) => w / 2 + (s === 'L' ? -1 : 1) * halfW(y);
      x.moveTo(inner(yTop), yTop - 20); x.lineTo(outer(yTop - 20), yTop - 20); x.lineTo(outer(yb), yb); x.lineTo(inner(yb), yb); x.fill();
    }
    x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(w / 2, yTop - 20); x.lineTo(w / 2, yb); x.stroke();
    x.restore();
    // side rails
    x.strokeStyle = 'rgba(255,255,255,.28)'; x.lineWidth = 3;
    for (const sd of [-1, 1]) { x.beginPath(); x.moveTo(w / 2 + sd * halfW(yTop), yTop); x.lineTo(w / 2 + sd * halfW(yb), yb); x.stroke(); }
    // hit line
    x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 3;
    x.beginPath(); x.moveTo(w / 2 - halfW(hitY), hitY); x.lineTo(w / 2 + halfW(hitY), hitY); x.stroke();
  }

  function note(side, y, alpha, next, now) {
    const sc = scaleAt(y), L = LANE[side];
    const nw = w * 0.34 * sc, nh = Math.max(22, S * 0.5) * sc, cx = laneX(side, y);
    x.save();
    x.globalAlpha = alpha;
    if (next) { x.shadowColor = GREEN; x.shadowBlur = 18 + 6 * Math.sin(now / 90); }
    const g = x.createLinearGradient(0, y - nh / 2, 0, y + nh / 2);
    g.addColorStop(0, '#fff'); g.addColorStop(0.18, L.col); g.addColorStop(1, L.dark);
    x.fillStyle = g; rrect(cx, y, nw, nh, nh * 0.35); x.fill();
    x.shadowBlur = 0;
    x.lineWidth = next ? 3.5 : 2; x.strokeStyle = next ? GREEN : 'rgba(255,255,255,.7)'; x.stroke();
    x.fillStyle = '#fff'; x.font = FONT(Math.round(nh * 0.78)); x.textAlign = 'center'; x.textBaseline = 'middle';
    x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 4;
    x.fillText(L.glyph, cx, y + 1);
    x.restore();
  }

  const keyText = (k) => (touch() ? '' : keyFor(k));

  function eventBar(e, y, alpha, live, frac, now) {
    const d = EV[e.type], sc = scaleAt(y), bw = halfW(y) * 1.9, bh = Math.max(26, S * 0.55) * sc;
    x.save();
    x.globalAlpha = alpha;
    if (live) { x.shadowColor = d.col; x.shadowBlur = 22 + 8 * Math.sin(now / 70); }
    x.fillStyle = d.col; rrect(w / 2, y, bw, bh, 8 * sc); x.fill();
    x.shadowBlur = 0;
    x.lineWidth = 2.5; x.strokeStyle = live ? '#fff' : 'rgba(255,255,255,.6)'; x.stroke();
    if (frac !== null) { // time left
      x.fillStyle = 'rgba(0,0,0,.35)';
      x.beginPath(); x.roundRect(w / 2 - bw / 2 + 6, y + bh / 2 - 7 * sc, (bw - 12) * frac, 4 * sc, 2); x.fill();
    }
    // from which side the gust / bird comes
    const sd = e.side === 'L' ? -1 : 1;
    let label = `${d.icon}  ${d.label}`;
    if (e.type === 'gust' && !live) label = `${d.icon}  GUST · BRACE ×${e.count}`;
    if (e.type === 'bird' && !live) label = `${d.icon}  BIRD · DUCK`;
    if (e.type === 'slip' && !live) label = `${d.icon}  SLIP · CATCH`;
    if (e.type === 'rust' && !live) label = `${d.icon}  RUST · GRAB BELOW`;
    const kt = keyText(d.need);
    x.fillStyle = d.ink; x.textAlign = 'center'; x.textBaseline = 'middle';
    const sided = e.type === 'gust' || e.type === 'bird';
    x.font = FONT(Math.round(Math.min(bh * 0.46, bw / (label.length * 0.62 + (kt ? 4 : 0) + (sided ? 5 : 0)))), 900);
    x.fillText(label + (kt ? `   [${kt}]` : ''), w / 2, y + 1);
    if (sided) { // it comes in from that side, like the warning on the tower
      x.font = FONT(Math.round(bh * 0.55)); x.fillText(sd < 0 ? '▶' : '◀', w / 2 + sd * (bw / 2 - bh * 0.5), y + 1);
    }
    x.restore();
  }

  function beats(ev, now) {
    // the window around the hit line where a press counts
    const band = (ev.win / ev.beat) * S;
    x.fillStyle = 'rgba(125,255,176,.14)';
    x.fillRect(w / 2 - halfW(hitY), hitY - band, halfW(hitY) * 2, band * 2);
    for (let k = ev.got; k < ev.count; k++) {
      const y = hitY - ((beatAt(ev, k) - now) / ev.beat) * S;
      if (y < yTop - 10 || y > stripY) continue;
      const sc = scaleAt(y), bw = halfW(y) * 1.9, bh = 16 * sc;
      x.save();
      x.shadowColor = '#fff'; x.shadowBlur = 12;
      x.fillStyle = '#eef6ff'; rrect(w / 2, y, bw, bh, bh / 2); x.fill();
      x.shadowBlur = 0;
      x.fillStyle = '#14202c'; x.font = FONT(Math.round(bh * 0.8)); x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(`≋ BRACE ${k + 1}/${ev.count}`, w / 2, y + 1);
      x.restore();
    }
  }

  function receptors(run, now) {
    for (const s of ['L', 'R']) {
      const L = LANE[s], cx = laneX(s, hitY), fl = flashes[s], a = fl ? clamp(1 - (now - fl.t) / 200) : 0;
      const nw = w * 0.36, nh = Math.max(40, S * 0.72);
      x.save();
      x.lineWidth = 4; x.strokeStyle = L.col;
      x.fillStyle = a ? (fl.ok ? `rgba(125,255,176,${0.75 * a})` : `rgba(255,74,58,${0.85 * a})`) : 'rgba(0,0,0,.35)';
      rrect(cx, hitY, nw, nh, nh * 0.3); x.fill(); x.stroke();
      x.fillStyle = 'rgba(255,255,255,.85)'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = FONT(Math.round(nh * 0.42), 800);
      const kt = keyText(s);
      x.fillText(kt && kt !== L.glyph ? `${L.glyph} ${kt}` : L.glyph, cx, hitY + 1);
      x.restore();
    }
    // the encounter buttons
    const want = run.mode === 'event' ? run.ev.need : null;
    const bw = (w - 16 - 6 * 3) / 4;
    STRIP.forEach((k, i) => {
      const bx = 8 + i * (bw + 6), by = stripY + 4, bh = STRIP_H - 10, fl = flashes[k], a = fl ? clamp(1 - (now - fl.t) / 220) : 0;
      const on = want === k;
      x.save();
      x.beginPath(); x.roundRect(bx, by, bw, bh, 10);
      x.fillStyle = a ? (fl.ok ? `rgba(125,255,176,${0.75 * a})` : `rgba(255,74,58,${0.85 * a})`) : on ? 'rgba(255,255,255,.92)' : 'rgba(255,255,255,.10)';
      if (on) { x.shadowColor = '#fff'; x.shadowBlur = 16 + 8 * Math.sin(now / 80); }
      x.fill(); x.shadowBlur = 0;
      x.lineWidth = 2; x.strokeStyle = on ? '#fff' : 'rgba(255,255,255,.3)'; x.stroke();
      x.fillStyle = on && !a ? '#111' : 'rgba(255,255,255,.9)'; x.textAlign = 'center'; x.textBaseline = 'middle';
      const [g, t] = STRIP_TXT[k], kt = keyText(k);
      x.font = FONT(Math.round(Math.min(18, bh * 0.36)), 900); x.fillText(g + (kt && kt !== g ? ' ' + kt : ''), bx + bw / 2, by + bh * 0.36);
      x.font = FONT(Math.round(Math.min(11, bw / 7)), 800); x.fillText(t, bx + bw / 2, by + bh * 0.74);
      x.restore();
    });
  }

  function drawSparks(dt) {
    sparks = sparks.filter((p) => (p.t += dt) < p.life);
    for (const p of sparks) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 900 * dt;
      x.globalAlpha = 1 - p.t / p.life; x.fillStyle = p.c;
      x.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    x.globalAlpha = 1;
  }

  /** Feedback for a key press: r is what the game made of it. */
  function hit(k, r, now) {
    const ok = r !== 'fall' && r !== 'ignore';
    flashes[k] = { t: now, ok };
    if (!ok) return;
    const cx = k === 'L' || k === 'R' ? laneX(k, hitY) : 8 + STRIP.indexOf(k) * ((w - 34) / 4 + 6) + (w - 34) / 8;
    const cy = k === 'L' || k === 'R' ? hitY : stripY + STRIP_H / 2;
    const c = k === 'L' || k === 'R' ? LANE[k].col : GREEN;
    for (let i = 0; i < 12; i++) sparks.push({ x: cx, y: cy, vx: (Math.random() - 0.5) * 420, vy: -Math.random() * 380, t: 0, life: 0.35 + Math.random() * 0.25, c: i % 3 ? c : '#fff' });
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!enabled) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    let k;
    if (py >= stripY) k = STRIP[clamp(Math.floor((px - 8) / ((w - 16) / 4)), 0, 3)];
    else k = px < w / 2 ? 'L' : 'R';
    onPress(k);
  });

  function draw(run, now, dt, { dh, flash, active }) {
    if (sizedFor !== sizeKey()) resize();
    if (run.course !== course) { setCourse(run.course); cur = slotAt(dh + 1); }
    enabled = active;
    canvas.style.pointerEvents = active ? 'auto' : 'none';
    const falling = run.mode === 'falling' || run.mode === 'down';
    const target = run.mode === 'event' ? P[run.h] + 1 : falling ? slotAt(dh + 1) : P[Math.min(TOP + 1, run.h + 1)];
    if (falling || Math.abs(target - cur) > 8) cur = target;
    else cur += (target - cur) * Math.min(1, dt * 22);

    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, h);
    highway(now);
    receptors(run, now); // under the notes: they pass over the hit buttons

    const base = falling ? Math.floor(dh) : run.h;
    const look = ZONES[zoneAt(base)].look + (flash > 0.3 ? 4 : 0);
    const ev = run.mode === 'event' ? run.ev : null;
    // encounters ahead (and the one happening now)
    if (!falling) {
      for (let k = WARN; k >= 0; k--) {
        const i = base + k, e = course.events[i];
        if (i < 1 || i > TOP || !e || run.done.has(i)) continue;
        if (k === 0 && !ev) continue;
        const y = hitY - (P[i] + 1 - cur) * S;
        if (y < yTop - 20) continue;
        const live = ev && ev.i === i;
        const info = { ...e, count: live ? ev.count : null };
        if (!live) info.count = e.type === 'gust' ? gustPresses(i) : 1;
        const frac = live && ev.type !== 'gust' ? clamp(1 - (now - ev.t0) / ev.window) : null;
        eventBar(info, y, live ? 1 : clamp(1.15 - k * 0.05, 0.55), live, frac, now);
      }
      if (ev && ev.type === 'gust') beats(ev, now);
    }
    // holds: the next one sits on the hit line
    for (let k = look; k >= -1; k--) {
      const j = base + k;
      if (j < 1 || j > TOP) continue;
      const d = P[j] - cur, y = hitY - d * S;
      if (y < yTop - 20 || y > stripY - 4) continue;
      let alpha = k <= 1 ? 1 : clamp(1.05 - k * 0.13, 0.25);
      if (d < 0) alpha *= clamp(1 + d * 1.6);
      if (alpha <= 0.02) continue;
      if (ev && k >= 1) alpha *= 0.45; // deal with the encounter first
      note(course.sides[j], y, alpha, k === 1 && run.mode === 'climb', now);
    }
    drawSparks(dt);
    // "NEXT" marker
    x.fillStyle = 'rgba(255,255,255,.5)'; x.font = FONT(11, 800); x.textAlign = 'center'; x.textBaseline = 'top';
    x.fillText(run.h >= TOP ? 'THE TOP' : falling ? 'FALLING' : 'HOLDS AHEAD', w / 2, 4);
  }

  return { draw, hit, resize };
}

