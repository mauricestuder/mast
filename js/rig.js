// A stand-in for a 2D canvas context that records shapes instead of drawing them.
// The side view's climber code draws into it unchanged; every stroke becomes a limb,
// every filled circle a sphere (or a dome for a half circle) and every rectangle a box,
// so the 3D view can build the same climber, with the same animation, out of 3D parts.

export function createRig() {
  let m = new DOMMatrix(), stack = [], path = [], cur = null, out = [];
  let toWorld = null; // (lx, ly) logical px -> [X, Y] metres
  const scaleOf = () => Math.hypot(m.a, m.b);
  const angleOf = () => Math.atan2(m.b, m.a);
  const pt = (x, y) => { const p = m.transformPoint(new DOMPoint(x, y)); return [p.x, p.y]; };

  const ctx = {
    lineWidth: 1, fillStyle: '#000', strokeStyle: '#000', lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1,
    shadowColor: '', shadowBlur: 0, font: '', textAlign: '',
    /** start a new figure; depth(color) gives each part its z in metres */
    begin(fn, depth) { m = new DOMMatrix(); stack = []; out = []; toWorld = fn; ctx.depth = depth; },
    shapes() { return out; },
    save() { stack.push([DOMMatrix.fromMatrix(m), ctx.lineWidth, ctx.fillStyle, ctx.strokeStyle]); },
    restore() { const s = stack.pop(); if (s) [m, ctx.lineWidth, ctx.fillStyle, ctx.strokeStyle] = s; },
    translate(x, y) { m.translateSelf(x, y); },
    rotate(r) { m.rotateSelf(r * 180 / Math.PI); },
    scale(x, y) { m.scaleSelf(x, y); },
    beginPath() { path = []; cur = null; },
    moveTo(x, y) { cur = [pt(x, y)]; path.push(cur); },
    lineTo(x, y) { if (!cur) { cur = []; path.push(cur); } cur.push(pt(x, y)); },
    closePath() {},
    arc(x, y, r, a0, a1) { path.push({ arc: true, c: pt(x, y), r: r * scaleOf(), half: Math.abs(a1 - a0) < Math.PI * 1.5, rot: angleOf() }); cur = null; },
    ellipse(x, y, rx, ry, rot, a0, a1) { ctx.arc(x, y, (rx + ry) / 2, a0, a1); },
    roundRect(x, y, w, h) { path.push({ rect: true, c: pt(x + w / 2, y + h / 2), w: w * scaleOf(), h: h * scaleOf(), rot: angleOf() }); cur = null; },
    rect(x, y, w, h) { ctx.roundRect(x, y, w, h); },
    fillRect(x, y, w, h) { ctx.beginPath(); ctx.roundRect(x, y, w, h); ctx.fill(); },
    stroke() {
      const z = ctx.depth(ctx.strokeStyle), r = ctx.lineWidth * scaleOf() / 2;
      for (const sp of path) {
        if (!Array.isArray(sp)) continue;
        for (let i = 1; i < sp.length; i++) out.push({ t: 'seg', a: w3(sp[i - 1], z), b: w3(sp[i], z), r: R(r), color: ctx.strokeStyle });
      }
    },
    fill() {
      const z = ctx.depth(ctx.fillStyle);
      for (const sp of path) {
        if (sp.arc) out.push({ t: sp.half ? 'dome' : 'ball', c: w3(sp.c, z), r: R(sp.r), rot: -sp.rot, color: ctx.fillStyle });
        else if (sp.rect) out.push({ t: 'box', c: w3(sp.c, z), w: R(sp.w), h: R(sp.h), d: R(sp.h < sp.w * 0.25 ? sp.w * 0.6 : Math.min(sp.w, sp.h) * 0.6), rot: -sp.rot, color: ctx.fillStyle });
      }
    },
    fillText() {}, strokeText() {}, setLineDash() {},
    /** named joints for the modelled climber: pts = { name: [x, y] } in the current transform, z from zOf[name] */
    pose(pts, zOf, extra) {
      const o = { t: 'pose', ...extra };
      for (const k in pts) o[k] = w3(pt(pts[k][0], pts[k][1]), zOf[k]);
      out.push(o);
    },
  };
  let unit = 1; // logical px per metre
  const R = (px) => px / unit;
  const w3 = (p, z) => { const q = toWorld(p[0], p[1]); return [q[0], q[1], z]; };
  ctx.setUnit = (u) => { unit = u; };
  return ctx;
}
