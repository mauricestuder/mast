// 3D side view: the mast, its holds, the ground and the climber as real 3D geometry
// (Three.js, bundled in ../vendor so the game still works offline).
// The 2D layers around it (sky, clouds, warnings, particles, HUD) keep working because
// the camera is solved every frame so the ladder plane (z = 0) lands exactly where the
// old 2D side view put it.

import * as THREE from '../vendor/three.module.min.js';
import { loadGLB } from './glb.js';
import { stubLook } from './grip.js';

const DCAM = 16; // metres from the camera to the ladder
const OX = 6.5, OY = -3.5; // camera sits off to the right and a bit low, so you see the mast's side and depth

export function createSide3D(canvas, { RUNG, OFF, TOP, HW, LAD, HOLDX }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch { return null; }
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;

  const HWm = HW / RUNG, LADm = LAD / RUNG, HXm = HOLDX / RUNG;
  const DZ = HWm * 1.6;        // depth of the mast (front face at z = 0)
  const YT = TOP + OFF + 0.5;  // top platform
  const ZC = -DZ / 2;          // centre of the mast

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 3000);
  scene.fog = new THREE.Fog(0xb8794e, 40, 260);

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(0xffc4a0, 0x7a4a30, 1.5);
  const sun = new THREE.DirectionalLight(0xffb070, 2.4);
  sun.position.set(10, 5, 9);
  const rim = new THREE.DirectionalLight(0xffd8b0, 1.2);
  rim.position.set(12, 2.5, -14); // back light from the setting sun, which the sky draws to the right behind the tower
  scene.add(hemi, sun, sun.target, rim);
  // the climber is drawn in a second pass (layer 1) on top of the world, so the sand never buries his feet
  for (const l of [hemi, sun, rim]) l.layers.enable(1);

  // ---------- helpers ----------
  const Y = new THREE.Vector3(0, 1, 0);
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), tmpD = new THREE.Vector3();
  function beam(a, b, w, d = w) {
    tmpD.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = tmpD.length();
    tmpQ.setFromUnitVectors(Y, tmpD.normalize());
    tmpP.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    tmpS.set(w, len, d);
    return new THREE.Matrix4().compose(tmpP.clone(), tmpQ.clone(), tmpS.clone());
  }
  function instanced(geo, mat, mats) {
    const m = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((mm, i) => m.setMatrixAt(i, mm));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    scene.add(m);
    return m;
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 14);
  const ball = new THREE.SphereGeometry(1, 18, 12);
  const dome = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const cylX = new THREE.CylinderGeometry(1, 1, 1, 20).rotateZ(Math.PI / 2);
  const cone = new THREE.ConeGeometry(1, 1, 8).rotateX(Math.PI);

  function canvasTex(w, h, paint) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  const rnd = (k) => { const s = Math.sin(k * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

  // ---------- the mast ----------
  // galvanised steel, weathered: a subtle streaky texture so the beams aren't flat
  const steelTex = canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#8a8792'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(${rnd(i) > 0.7 ? '120,60,30' : '40,36,48'},${0.08 + rnd(i + 1) * 0.15})`; g.fillRect(rnd(i + 2) * w, rnd(i + 3) * h, 2 + rnd(i + 4) * 6, 10 + rnd(i + 5) * 40); }
  });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9a92a4, map: steelTex, metalness: 0.25, roughness: 0.6, fog: false });
  const ladderMat = new THREE.MeshStandardMaterial({ color: 0xb0a6b6, metalness: 0.3, roughness: 0.45, fog: false });

  // A shorter tower (the daily one) is the same mast sunk into the ground: setTop lowers this
  // group and everything below the sand is clipped away.
  const mastG = new THREE.Group(); scene.add(mastG);
  const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)];
  const sunk = (...objs) => { for (const o of objs) { mastG.add(o); o.traverse((c) => { for (const m of [].concat(c.material || [])) m.clippingPlanes = clip; }); } };
  const legs = [[-HWm, 0], [HWm, 0], [-HWm, -DZ], [HWm, -DZ]];
  const members = [];
  for (const [lx, lz] of legs) members.push(beam([lx, 0, lz], [lx, YT, lz], 0.34));
  for (let m = 0; m < YT - 0.5; m += 4) {
    const a = m, b = Math.min(m + 4, YT);
    // four faces: [x0,z0] -> [x1,z1]
    for (const [p, q] of [[legs[0], legs[1]], [legs[2], legs[3]], [legs[0], legs[2]], [legs[1], legs[3]]]) {
      if (p !== legs[0] || q !== legs[1]) members.push(beam([p[0], a, p[1]], [q[0], a, q[1]], 0.2));
      else for (const sx of [-1, 1]) members.push(beam([sx * HWm, a, 0], [sx * LADm, a, 0], 0.2)); // front: leg to pole only, nothing between the poles
      members.push(beam([p[0], a, p[1]], [q[0], b, q[1]], 0.14));
      members.push(beam([q[0], a, q[1]], [p[0], b, p[1]], 0.14));
    }
  }
  const builtin = []; // the code-built mast; hidden once models/mast.glb has loaded
  builtin.push(instanced(box, steel, members)); sunk(builtin[0]);

  // no ladder: two separate climbing poles on the front face, a bit proud of it, with nothing
  // between them. The bars stick inward from the poles. (Shown with the modelled mast too.)
  const LZ = 0.12;
  const poles = [beam([-LADm, 0, LZ], [-LADm, YT, LZ], 0.16, 0.22), beam([LADm, 0, LZ], [LADm, YT, LZ], 0.16, 0.22)];
  // standoffs tying the poles to the face every 4 m
  for (let m = 2; m < YT; m += 4) for (const sx of [-1, 1]) poles.push(beam([sx * LADm, m, 0], [sx * LADm, m, LZ], 0.1));
  sunk(instanced(cyl, ladderMat, poles.map((mm) => mm.multiply(new THREE.Matrix4().makeScale(0.5, 1, 0.5)))));

  // aviation lights every 50 m on all four legs
  const lampOn = new THREE.Color(0xff3a30), lampOff = new THREE.Color(0x3a0808);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x400808, emissive: lampOn, emissiveIntensity: 2, fog: false });
  const lamps = [];
  for (let m = 50; m <= TOP; m += 50) for (const [lx, lz] of legs) lamps.push(new THREE.Matrix4().compose(new THREE.Vector3(lx, m + OFF, lz + (lz === 0 ? 0.25 : -0.25)), new THREE.Quaternion(), new THREE.Vector3(0.22, 0.22, 0.22)));
  builtin.push(instanced(ball, lampMat, lamps)); sunk(builtin.at(-1));

  // guy wires out to the sides
  const wirePts = [];
  for (const m of [90, 230, 380, 530]) for (const [lx, lz] of legs) wirePts.push(lx, m, lz, Math.sign(lx) * (HWm + m * 0.8), 0, lz);
  const wireGeo = new THREE.BufferGeometry(); wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
  sunk(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x2a1f2e, transparent: true, opacity: 0.55, fog: false })));

  // the top: platform with railing, antenna and beacon
  const platMat = new THREE.MeshStandardMaterial({ color: 0x8a8292, metalness: 0.25, roughness: 0.6, fog: false });
  const plat = new THREE.Mesh(box, platMat); plat.scale.set(HWm * 2 + 2.2, 0.35, DZ + 2.2); plat.position.set(0, YT - 0.2, ZC); builtin.push(plat); sunk(plat);
  const rail = [];
  const px = HWm + 1.1, pz0 = ZC - DZ / 2 - 1.1, pz1 = ZC + DZ / 2 + 1.1;
  for (let t = -px; t <= px + 0.01; t += 0.66) { rail.push(beam([t, YT, pz1], [t, YT + 1, pz1], 0.07)); rail.push(beam([t, YT, pz0], [t, YT + 1, pz0], 0.07)); }
  for (let t = pz0; t <= pz1 + 0.01; t += 0.66) for (const sx of [-1, 1]) rail.push(beam([sx * px, YT, t], [sx * px, YT + 1, t], 0.07));
  rail.push(beam([-px, YT + 1, pz1], [px, YT + 1, pz1], 0.08), beam([-px, YT + 1, pz0], [px, YT + 1, pz0], 0.08));
  for (const sx of [-1, 1]) rail.push(beam([sx * px, YT + 1, pz0], [sx * px, YT + 1, pz1], 0.08));
  rail.push(beam([0, YT, ZC], [0, YT + 8.4, ZC], 0.3));
  for (let k = 0; k < 4; k++) { const yy = YT + 1.8 + k * 1.55, hw = 0.9 - k * 0.13; rail.push(beam([-hw, yy, ZC], [hw, yy, ZC], 0.09), beam([0, yy, ZC - hw], [0, yy, ZC + hw], 0.09)); }
  builtin.push(instanced(box, platMat, rail)); sunk(builtin.at(-1));
  const beacon = new THREE.Mesh(ball, lampMat); beacon.scale.setScalar(0.3); beacon.position.set(0, YT + 8.6, ZC); builtin.push(beacon); sunk(beacon);

  /** Cuts the middle out of the horizontal beams across the front face (z near 0), the side you climb:
   *  they still run from each leg in to the pole, but nothing spans the gap between the poles. */
  function cutFrontHorizontals(geo) {
    const P = geo.attributes.position.array, I = geo.index.array, keep = [], cut = [];
    for (let t = 0; t < I.length; t += 3) {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < 3; k++) {
        const v = I[t + k] * 3, X = P[v], Yv = P[v + 1];
        z0 = Math.min(z0, P[v + 2]); z1 = Math.max(z1, P[v + 2]);
        x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Yv); y1 = Math.max(y1, Yv);
      }
      (x1 - x0 > 3 && y1 - y0 < 0.25 && z0 > -0.15 ? cut : keep).push(I[t], I[t + 1], I[t + 2]);
    }
    // each cut beam becomes two copies with x clamped: leg ... -LADm and LADm ... leg
    const names = Object.keys(geo.attributes), src = names.map((n) => geo.attributes[n]);
    const out = src.map((a) => Array.from(a.array));
    for (const sx of [-1, 1]) {
      const map = new Map();
      for (const v of cut) {
        if (!map.has(v)) {
          map.set(v, out[0].length / 3);
          src.forEach((a, k) => { for (let c = 0; c < a.itemSize; c++) out[k].push(a.array[v * a.itemSize + c]); });
          const xi = out[names.indexOf('position')].length - 3, arr = out[names.indexOf('position')];
          arr[xi] = sx < 0 ? Math.min(arr[xi], -LADm) : Math.max(arr[xi], LADm);
        }
        keep.push(map.get(v));
      }
    }
    src.forEach((a, k) => geo.setAttribute(names[k], new THREE.BufferAttribute(new a.array.constructor(out[k]), a.itemSize, a.normalized)));
    geo.setIndex(keep);
  }

  // ---------- ground ----------
  const sandTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#c88a58'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${rnd(i) > 0.5 ? '90,50,30' : '240,200,150'},${0.06 + rnd(i + 7) * 0.12})`; g.fillRect(rnd(i + 1) * w, rnd(i + 2) * h, 3 + rnd(i + 3) * 18, 2 + rnd(i + 4) * 3); }
  });
  sandTex.repeat.set(30, 30);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: sandTex, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 64).rotateX(-Math.PI / 2), groundMat);
  ground.position.set(0, 0, ZC); scene.add(ground);
  // like the 2D view, the ground is a backdrop: drawn first, never hides the climber's feet
  groundMat.depthWrite = false; ground.renderOrder = -1;
  const concrete = new THREE.MeshStandardMaterial({ color: 0x8d8a92, roughness: 0.9 });
  const foot = legs.map(([lx, lz]) => new THREE.Matrix4().compose(new THREE.Vector3(lx, 0.25, lz), new THREE.Quaternion(), new THREE.Vector3(1.5, 0.5, 1.5)));
  builtin.push(instanced(box, concrete, foot));
  // fence around the compound
  const fence = [], FX = 14, FZ0 = ZC - 12, FZ1 = ZC + 12;
  // (no fence on the near side: it would stand between the camera and the climber)
  for (let t = -FX; t <= FX + 0.01; t += 1.4) fence.push(beam([t, 0, FZ0], [t, 1.1, FZ0], 0.07));
  for (let t = FZ0; t <= FZ1 + 0.01; t += 1.4) for (const sx of [-1, 1]) fence.push(beam([sx * FX, 0, t], [sx * FX, 1.1, t], 0.07));
  for (const hy of [0.5, 1.05]) {
    fence.push(beam([-FX, hy, FZ0], [FX, hy, FZ0], 0.04));
    for (const sx of [-1, 1]) fence.push(beam([sx * FX, hy, FZ0], [sx * FX, hy, FZ1], 0.04));
  }
  instanced(box, new THREE.MeshStandardMaterial({ color: 0x4a3c3c, roughness: 0.8 }), fence);
  // equipment hut
  const hut = new THREE.Group();
  const wall = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color: 0xa09aa6, roughness: 0.8 })); wall.scale.set(3, 1.8, 2.4); wall.position.y = 0.9;
  const roof = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color: 0x5c5860, roughness: 0.7 })); roof.scale.set(3.4, 0.2, 2.8); roof.position.y = 1.9;
  const door = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color: 0x2a2830 })); door.scale.set(0.7, 1.3, 0.05); door.position.set(0.5, 0.65, 1.22);
  // the red-and-white mast modelled in Blender (models/mast.blend), same size and place as the
  // code-built one above. If it can't load (old cache, offline first run) the code-built mast stays.
  loadGLB(THREE, new URL('../models/mast.glb', import.meta.url)).then((model) => {
    const m = model.userData.materials;
    for (const mat of Object.values(m)) mat.fog = false; // like the code-built mast: never fades into the haze
    model.traverse((o) => { if (o.isMesh && o.material === m.Mast_Lamp) o.material = lampMat; }); // keep the blinking
    const lad = model.getObjectByName('Mast_Ladder'); if (lad) lad.visible = false; // the poles replace it
    // the front (climbing) face's horizontals stop at the poles: between them they looked like bars you could grab
    model.getObjectByName('Mast_Lattice')?.traverse((o) => { if (o.isMesh) cutFrontHorizontals(o.geometry); });
    sunk(model);
    for (const o of builtin) o.visible = false;
  }).catch((err) => console.warn('mast.glb not loaded, using the built-in mast:', err));

  hut.add(wall, roof, door); hut.position.set(9, 0, ZC - 3); scene.add(hut);

  // the sandy ground modelled in Blender (models/ground.glb): dunes, drifts against the footings,
  // tyre tracks, rocks and scrub. It replaces the flat disc above; if it can't load, the disc stays.
  loadGLB(THREE, new URL('../models/ground.glb', import.meta.url)).then((model) => {
    scene.add(model);
    ground.visible = false;
  }).catch((err) => console.warn('ground.glb not loaded, using the flat ground:', err));

  // ---------- holds ----------
  const tapeTex = canvasTex(64, 32, (g, w, h) => {
    g.fillStyle = '#3ee08a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,70,35,.55)'; g.lineWidth = 4;
    for (let s = -h; s < w + h; s += 12) { g.beginPath(); g.moveTo(s, h); g.lineTo(s + h, 0); g.stroke(); }
  });
  tapeTex.repeat.set(3, 1);
  const rustTex = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#8a4422'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { g.fillStyle = rnd(i) > 0.5 ? 'rgba(40,14,4,.6)' : 'rgba(230,130,70,.5)'; g.beginPath(); g.ellipse(rnd(i + 1) * w, rnd(i + 2) * h, 1 + rnd(i + 3) * 5, 1 + rnd(i + 4) * 3, 0, 0, 7); g.fill(); }
    g.strokeStyle = '#ffb070'; g.lineWidth = 3; g.beginPath(); g.moveTo(w * 0.4, 0); g.lineTo(w * 0.5, h * 0.55); g.lineTo(w * 0.6, h * 0.4); g.lineTo(w * 0.66, h); g.stroke();
  });
  const frostTex = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#a8e6ff'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 80; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + rnd(i) * 0.6})`; g.beginPath(); g.arc(rnd(i + 1) * w, rnd(i + 2) * h * 0.6, 1 + rnd(i + 3) * 3, 0, 7); g.fill(); }
  });
  function holdMats() {
    return {
      steel: new THREE.MeshStandardMaterial({ color: 0xe8eef4, metalness: 0.35, roughness: 0.25, transparent: true }), // bright: broken ones are the dark ones
      rust: new THREE.MeshStandardMaterial({ color: 0xffffff, map: rustTex, metalness: 0.2, roughness: 0.95, transparent: true }),
      ice: new THREE.MeshStandardMaterial({ color: 0xffffff, map: frostTex, metalness: 0, roughness: 0.08, emissive: 0x1a6aa0, emissiveIntensity: 0.35, transparent: true }),
      tape: new THREE.MeshStandardMaterial({ color: 0xffffff, map: tapeTex, emissive: 0x2ee07f, emissiveIntensity: 0.5, roughness: 0.7, transparent: true }),
      dark: new THREE.MeshStandardMaterial({ color: 0x58626e, metalness: 0.3, roughness: 0.5, transparent: true }),
      icicle: new THREE.MeshStandardMaterial({ color: 0xe6fbff, roughness: 0.05, emissive: 0x4aa8dc, emissiveIntensity: 0.25, transparent: true, opacity: 0.9 }),
      raw: new THREE.MeshStandardMaterial({ color: 0xfff0b0, emissive: 0xff8a20, emissiveIntensity: 1.6, metalness: 0.2, roughness: 0.4, transparent: true }),
      broken: new THREE.MeshStandardMaterial({ color: 0x3a3d44, emissive: 0x3a1000, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.5, transparent: true }),
    };
  }
  const HL = 2 * (LADm - HXm), HR = 8 / RUNG, HZ = 0.32; // bar length in metres (pole inward), thickness in pixels
  const holdPool = [];
  function makeHold() {
    const g = new THREE.Group(), mats = holdMats();
    const tube = new THREE.Mesh(cylX, mats.steel); tube.scale.set(HL, HR, HR);
    const tape = new THREE.Mesh(cylX, mats.tape); tape.scale.set(HL * 0.6, HR * 1.04, HR * 1.04);
    const collars = [-1, 1].map((e) => { const c = new THREE.Mesh(cylX, mats.dark); c.scale.set(0.12, HR * 1.25, HR * 1.25); c.position.x = e * (HL / 2 - 0.12); return c; });
    const posts = [-1, 1].map((e) => { const p = new THREE.Mesh(box, mats.dark); p.scale.set(0.1, 0.1, HZ - LZ); p.position.set(e * (HL / 2 - 0.12), 0, -(HZ - LZ) / 2); return p; });
    const arm = new THREE.Mesh(box, mats.dark);
    const icicles = [0, 1, 2, 3].map((k) => { const c = new THREE.Mesh(cone, mats.icicle); c.position.x = (k - 1.5) * HL * 0.22; return c; });
    // the snapped-off bar on the side you must not grab: a short bent stump with a raw, jagged end
    const stump = new THREE.Group();
    const stTube = new THREE.Mesh(cylX, mats.broken);
    const jag = new THREE.Mesh(cone, mats.raw); jag.rotation.z = Math.PI / 2; jag.scale.set(HR * 0.95, HR * 1.6, HR * 0.95);
    const stCollar = new THREE.Mesh(cylX, mats.dark); stCollar.scale.set(0.12, HR * 1.25, HR * 1.25); stCollar.position.x = 0.08;
    stump.add(stTube, jag, stCollar);
    g.add(tube, tape, arm, ...collars, ...posts, ...icicles, stump);
    scene.add(g);
    return { g, mats, tube, tape, arm, collars, posts, icicles, stump, stTube, jag };
  }
  function setHolds(list, now) {
    while (holdPool.length < list.length) holdPool.push(makeHold());
    holdPool.forEach((h, n) => {
      const d = list[n];
      h.g.visible = !!d;
      if (!d) return;
      const side = d.X < 0 ? -1 : 1;
      h.g.position.set(d.X, d.Y, HZ);
      h.tube.material = d.kind === 'rust' ? h.mats.rust : d.kind === 'ice' ? h.mats.ice : h.mats.steel;
      h.tape.visible = d.next && d.kind === 'steel';
      h.mats.tape.emissiveIntensity = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(now / 110));
      // the bar is bolted to its pole at the outer end: a clamp block from the pole out to the bar
      h.arm.scale.set(0.2, 0.26, HZ - LZ + 0.1); h.arm.position.set(side * LADm - d.X, 0, -(HZ - LZ) / 2);
      h.posts.forEach((p) => (p.visible = false));
      const br = !!d.broken;
      h.tube.visible = !br; h.collars.forEach((c) => (c.visible = !br));
      h.stump.visible = br;
      if (br) {
        // broken: bent down, snapped at a slant, or only a stump left (same look as the 2D views)
        const { len, bend } = stubLook(d.i), L = HL * len;
        h.tape.visible = false;
        h.stTube.scale.set(L, HR * 0.9, HR * 0.9); h.stTube.position.x = L / 2;
        h.jag.scale.set(HR * 0.95, HR * 1.4, HR * 0.95); h.jag.position.x = L + HR * 0.6;
        h.stump.position.x = side * HL / 2;               // starts at the pole end
        h.stump.scale.x = -side;                          // points inward
        h.stump.rotation.z = side * bend;                 // bent down where it snapped
      }
      h.icicles.forEach((c, k) => { c.visible = !br && d.kind === 'ice'; const len = 0.25 + rnd(d.i * 4 + k) * 0.25; c.scale.set(0.06, len, 0.06); c.position.y = -HR - len / 2 + 0.03; });
      for (const m of Object.values(h.mats)) m.opacity = Math.min(1, d.alpha * (br ? 1.35 : 1)) * (m === h.mats.icicle ? 0.9 : 1);
    });
  }

  // ---------- climber (built from the 2D drawing calls, see rig.js) ----------
  const COLORS = { '#14101a': 0x46546c, '#3d6b8a': 0x3d6b8a, '#2c5068': 0x2c5068, '#e0a321': 0xe0a321, '#ff8a1f': 0xff8a1f };
  const matCache = new Map();
  const matFor = (c) => {
    if (!matCache.has(c)) {
      const col = COLORS[c] ?? new THREE.Color(c).getHex();
      matCache.set(c, new THREE.MeshStandardMaterial({ color: col, roughness: c === '#ff8a1f' ? 0.35 : 0.75, metalness: 0.05 }));
    }
    return matCache.get(c);
  };
  const pools = { cyl: [], ball: [], dome: [], box: [] };
  const used = { cyl: 0, ball: 0, dome: 0, box: 0 };
  const geoOf = { cyl, ball, dome, box };
  function take(kind, color) {
    const p = pools[kind];
    if (used[kind] >= p.length) { const m = new THREE.Mesh(geoOf[kind], matFor(color)); m.layers.set(1); scene.add(m); p.push(m); }
    const m = p[used[kind]++];
    m.material = matFor(color); m.visible = true; m.rotation.set(0, 0, 0);
    return m;
  }
  // the modelled climber (models/climber.glb): an MPFB human (MakeHuman, CC0) with a game-engine skeleton,
  // built at human scale and facing +z. Each frame the bones are placed from the joints the 2D code records
  // (see pose3d in render.js): the torso rigidly from hips to neck, then fixed-length arms and legs reach the
  // hands and feet with a two-bone solver; every other bone (fingers, collarbones, toes) follows its parent.
  // Until it loads, or if it can't, the stick figure below is used.
  let hero = null;
  const TORSO = ['Root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01'];
  const PALM = { l: [-0.7719, -0.5287, -0.353], r: [0.7719, -0.5287, -0.353] }; // palm normals in the rest pose
  loadGLB(THREE, new URL('../models/climber.glb', import.meta.url)).then((model) => {
    let skel = null;
    model.traverse((o) => {
      o.layers.set(1);
      if (o.isSkinnedMesh) { o.frustumCulled = false; skel = o.skeleton; }
    });
    if (!skel) throw new Error('climber.glb has no skin');
    const B = {}, rest = {}, restInv = {}, head = {};
    skel.bones.forEach((bn, i) => {
      bn.matrixAutoUpdate = false; bn.matrixWorldAutoUpdate = false;
      B[bn.name] = bn;
      rest[bn.name] = skel.boneInverses[i].clone().invert();      // bone's world matrix in the bind pose
      restInv[bn.name] = skel.boneInverses[i];
      head[bn.name] = new THREE.Vector3().setFromMatrixPosition(rest[bn.name]);
    });
    // parents before children, so followers can copy their parent's new matrix
    const depth = (bn) => (bn.parent && B[bn.parent.name] ? 1 + depth(bn.parent) : 0);
    const order = skel.bones.slice().sort((x, y) => depth(x) - depth(y)).map((bn) => bn.name);
    const S = (78 / RUNG) / head.neck_01.distanceTo(head.pelvis);   // scale so the torso matches the 2D one
    const len = (a, b) => head[a].distanceTo(head[b]) * S;
    hero = { model, B, rest, restInv, head, S, order,
      arm: { U: len('upperarm_l', 'lowerarm_l'), F: len('lowerarm_l', 'hand_l') },
      leg: { U: len('thigh_l', 'calf_l'), F: len('calf_l', 'foot_l') },
      palm: { l: new THREE.Vector3(...PALM.l), r: new THREE.Vector3(...PALM.r) } };
    model.visible = false;
    scene.add(model);
  }).catch((err) => { hero = null; console.warn('climber.glb not loaded, using the stick figure:', err); });

  const bx = new THREE.Vector3(), bz = new THREE.Vector3(), b0 = new THREE.Matrix4(), b1 = new THREE.Matrix4();
  const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  function basis(m, dir, back) {    // columns: side, dir, back (back kept as close to the hint as possible)
    const y = dir.clone().normalize();
    bx.crossVectors(y, back); if (bx.lengthSq() < 1e-6) bx.set(1, 0, 0); bx.normalize();
    bz.crossVectors(bx, y);
    return m.makeBasis(bx, y, bz);
  }
  /** rotation taking rest direction d0 (with the body's back along back0) to d1 (back along back1) */
  function turn(d0, d1, back0, back1) { basis(b0, d0, back0); basis(b1, d1, back1); return new THREE.Matrix4().multiplyMatrices(b1, b0.transpose()); }
  /** world matrix of a bone moved so its rest point p0 lands on p1, rotated by q and scaled by S */
  function boneAt(name, p0, p1, q) {
    const { S, rest, B } = hero;
    if (!B[name]) return;
    B[name].matrixWorld.copy(new THREE.Matrix4().makeTranslation(p1.x, p1.y, p1.z).multiply(new THREE.Matrix4().makeScale(S, S, S)).multiply(q)
      .multiply(new THREE.Matrix4().makeTranslation(-p0.x, -p0.y, -p0.z)).multiply(rest[name]));
    B[name].userData.set = true;
  }
  /** two-bone reach from root R towards target T with lengths U, F; hint says which way the joint bends */
  function reach(Rp, T, U, F, hint) {
    const n = T.clone().sub(Rp); let d = n.length(); n.normalize();
    d = Math.min(Math.max(d, Math.abs(U - F) + 1e-3), (U + F) * 0.999);
    const a = (U * U - F * F + d * d) / (2 * d), h = Math.sqrt(Math.max(0, U * U - a * a));
    const m = hint.clone().sub(Rp); m.addScaledVector(n, -m.dot(n));
    if (m.lengthSq() < 1e-6) m.set(0, 0, 1).addScaledVector(n, -n.z);
    m.normalize();
    return { J: Rp.clone().addScaledVector(n, a).addScaledVector(m, h), E: Rp.clone().addScaledVector(n, d) };
  }
  const REST_BACK = new THREE.Vector3(0, 0, -1);   // the model faces +z
  const tilt = new THREE.Matrix4().makeRotationX(-0.3); // head looks up towards the next hold
  function setHero(ps) {
    hero.model.visible = !!ps;
    if (!ps) return;
    const { head: h, S, arm, leg, B } = hero;
    for (const n in B) B[n].userData.set = false;
    // on the ladder (and falling) we see his back; at the top he turns round and we see his face
    const face = !!ps.face, BACK = new THREE.Vector3(0, 0, face ? -1 : 1);
    const P1 = V(ps.pelvis), N1 = V(ps.neck);
    const Qt = turn(h.neck_01.clone().sub(h.pelvis), N1.clone().sub(P1), REST_BACK, BACK);
    const Mt = new THREE.Matrix4().makeTranslation(P1.x, P1.y, P1.z).multiply(new THREE.Matrix4().makeScale(S, S, S)).multiply(Qt)
      .multiply(new THREE.Matrix4().makeTranslation(-h.pelvis.x, -h.pelvis.y, -h.pelvis.z));
    const W = (p) => p.clone().applyMatrix4(Mt);
    for (const n of TORSO) boneAt(n, h.pelvis, P1, Qt);
    boneAt('head', h.head, W(h.head), face ? Qt : Qt.clone().multiply(tilt));
    // the 2D pose's L is screen-left: his left side when we see his back, his right side when he faces us
    const side = face ? { L: 'r', R: 'l' } : { L: 'l', R: 'r' };
    const legL = ps.hipA[0] < ps.hipB[0] ? 'A' : 'B', legs = { L: legL, R: legL === 'A' ? 'B' : 'A' };
    const drop = ps.ladder ? 1.0 : 0;   // the 2D legs are short: reach the rungs further down
    const tower = new THREE.Vector3(0, 0, -1);
    for (const scr of ['L', 'R']) {
      const s = side[scr];
      // arm: lift the shoulder (collarbone) when the hold is a stretch
      const C0 = h['clavicle_' + s], Ua = h['upperarm_' + s], Cw = W(C0);
      let Sw = W(Ua);
      const H = V(ps['h' + scr]);
      const wristT = H.clone().addScaledVector(H.clone().sub(Sw).normalize(), -0.07 * S);
      const over = Sw.distanceTo(wristT) - (arm.U + arm.F) * 0.98;
      if (over > 0) {
        const cl = C0.distanceTo(Ua) * S;
        const tip = Sw.clone().addScaledVector(wristT.clone().sub(Sw).normalize(), Math.min(over, 0.12 * S));
        Sw = Cw.clone().addScaledVector(tip.sub(Cw).normalize(), cl);
        boneAt('clavicle_' + s, C0, Cw, turn(Ua.clone().sub(C0), Sw.clone().sub(Cw), REST_BACK, BACK));
      }
      const a = reach(Sw, wristT, arm.U, arm.F, V(ps['el' + scr]));
      const Qu = turn(h['lowerarm_' + s].clone().sub(Ua), a.J.clone().sub(Sw), REST_BACK, BACK);
      let Qf = turn(h['hand_' + s].clone().sub(h['lowerarm_' + s]), a.E.clone().sub(a.J), REST_BACK, BACK);
      if (ps.ladder) {   // twist the forearm so the palm faces the ladder
        const f = a.E.clone().sub(a.J).normalize();
        const pnow = hero.palm[s].clone().transformDirection(Qf); pnow.addScaledVector(f, -pnow.dot(f));
        const want = tower.clone().addScaledVector(f, -tower.dot(f));
        if (pnow.lengthSq() > 1e-6 && want.lengthSq() > 1e-6) {
          const ang = Math.atan2(f.dot(pnow.clone().cross(want)), pnow.dot(want));
          Qf = new THREE.Matrix4().makeRotationAxis(f, ang).multiply(Qf);
        }
      }
      boneAt('upperarm_' + s, Ua, Sw, Qu);
      boneAt('lowerarm_' + s, h['lowerarm_' + s], a.J, Qf);
      boneAt('hand_' + s, h['hand_' + s], a.E, Qf);
      // leg
      const k = legs[scr], Hw = W(h['thigh_' + s]);
      const F = V(ps['foot' + k]); F.y -= drop;
      const l = reach(Hw, F, leg.U, leg.F, V(ps['knee' + k]));
      boneAt('thigh_' + s, h['thigh_' + s], Hw, turn(h['calf_' + s].clone().sub(h['thigh_' + s]), l.J.clone().sub(Hw), REST_BACK, BACK));
      boneAt('calf_' + s, h['calf_' + s], l.J, turn(h['foot_' + s].clone().sub(h['calf_' + s]), l.E.clone().sub(l.J), REST_BACK, BACK));
      boneAt('foot_' + s, h['foot_' + s], l.E, Qt);   // boots stay level with the body
    }
    // everything else (fingers, toes, untouched collarbones) keeps its rest offset from its parent
    for (const n of hero.order) {
      const bn = B[n];
      if (bn.userData.set || !bn.parent || !B[bn.parent.name]) continue;
      const pn = bn.parent.name;
      bn.matrixWorld.multiplyMatrices(B[pn].matrixWorld, hero.restInv[pn]).multiply(hero.rest[n]);
    }
  }

  function setRig(shapes) {
    for (const k in used) used[k] = 0;
    const pose = hero && shapes.find((s) => s.t === 'pose');
    if (hero) setHero(pose);
    for (const s of pose ? [] : shapes) {
      if (s.t === 'seg') {
        const m = take('cyl', s.color);
        tmpD.set(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]);
        const len = tmpD.length();
        if (len > 1e-4) m.quaternion.setFromUnitVectors(Y, tmpD.normalize());
        m.position.set((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, (s.a[2] + s.b[2]) / 2);
        const r = s.r * 1.2; // a bit chunkier than the 2D stick figure
        m.scale.set(r, len, r);
        for (const e of [s.a, s.b]) { const j = take('ball', s.color); j.position.set(...e); j.scale.setScalar(r); }
      } else if (s.t === 'ball') {
        const glove = s.color === '#e0a321', head = s.color === '#14101a';
        const m = take('ball', head ? '#3a2a22' : s.color); m.position.set(...s.c);
        const r = s.r * (glove ? 1.35 : 1); m.scale.set(r, r, r * 0.95);
        if (glove) m.position.z += 0.08;
      } else if (s.t === 'dome') {
        const m = take('dome', s.color); m.position.set(...s.c); m.scale.set(s.r, s.r, s.r); m.rotation.z = s.rot;
      } else if (s.t === 'box') {
        const m = take('box', s.color); m.position.set(...s.c); m.scale.set(s.w, s.h, s.d); m.rotation.z = s.rot;
      }
    }
    for (const k in pools) for (let i = used[k]; i < pools[k].length; i++) pools[k][i].visible = false;
  }

  // ---------- frame ----------
  const mixC = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
  let Wd = 1, Hd = 1;
  function resize(w, h) { Wd = w; Hd = h; renderer.setSize(w, h, false); }

  function light(f, now, flash) {
      // light: warm low sun at the bottom, cold moonlight up high, white flashes in the storm
      const night = Math.min(1, Math.max(0, (f - 0.3) / 0.5));
      hemi.color.copy(mixC(0xffc9a8, 0x47517e, night));
      hemi.groundColor.copy(mixC(0x7a4a30, 0x141020, night));
      hemi.intensity = 2.4 - night * 0.9 + flash * 4;
      sun.color.copy(mixC(0xffb070, 0x9fb0ff, night));
      sun.intensity = 3.2 - night * 2.2;
      const sunUp = Math.max(0, 1 - f / 0.6); // same timing as the sun in the sky (render.js)
      rim.color.copy(mixC(0xffa060, sun.color.getHex(), 1 - sunUp)); rim.intensity = 1.2 - night * 0.4 + sunUp * 1.6;
      scene.fog.color.copy(mixC(0xc08860, 0x2a1c26, Math.min(1, f * 1.6)));

      const blink = (now % 1500) < 900;
      lampMat.emissive.copy(blink ? lampOn : lampOff);
  }

  /** plane(X, Y) -> [px, py] device pixels of a point on the ladder plane, as the 2D layers draw it. */
  function frame({ plane, f, now, flash, holds, shapes }) {
    // solve the camera so the plane z=0 matches the 2D mapping (scale, roll and offset)
    const o = plane(0, 0), e = plane(1, 0);
    const vx = e[0] - o[0], vy = e[1] - o[1], k = Math.hypot(vx, vy), th = Math.atan2(vy, vx);
    const c = Math.cos(th), s = Math.sin(th);
    const a = (o[0] - Wd / 2) / k, b = (o[1] - Hd / 2) / k;
    camera.aspect = Wd / Hd;
    camera.fov = 2 * Math.atan((Hd / 2) / (k * DCAM)) * 180 / Math.PI;
    // off-axis: move the camera by (OX, OY) in its own plane and shift the lens back,
    // so the ladder plane still lands exactly where the 2D layers expect it
    camera.position.set(-(a * c + b * s) + OX * c - OY * s, -a * s + b * c + OX * s + OY * c, DCAM);
    camera.rotation.set(0, 0, th);
    camera.setViewOffset(Wd, Hd, -k * OX, k * OY, Wd, Hd);
    camera.updateProjectionMatrix();

    light(f, now, flash);
    setHolds(holds, now);
    setRig(shapes);
    camera.layers.set(0); renderer.render(scene, camera);
    renderer.autoClear = false; renderer.clearDepth();
    camera.layers.set(1); renderer.render(scene, camera);
    renderer.autoClear = true; camera.layers.set(0);
  }


  // ---------- first person ----------
  // The same scene seen from the climber's eyes. fp.js works in its own metres: the mast squeezed
  // across by K (the side view's climber is a giant), the ladder at Z = 0 and Z pointing into the mast.
  // Its camera: eye at (0, ey, camZ), pitched up by `pitch`, focal length f and centre (cx, cy) in device pixels.
  function frameFP({ K, ey, camZ, pitch, roll, f: fl, cx, cy, near, sky, now, flash }) {
    scene.scale.set(K, 1, K);           // fp's Z (into the mast) is three's -z
    scene.position.set(0, 0, -LZ * K);  // the ladder rails land on Z = 0
    // a custom lens centre: render a window out of a bigger, centred frame
    const fw = 2 * Math.max(cx, Wd - cx), fh = 2 * Math.max(cy, Hd - cy);
    camera.near = near; camera.aspect = fw / fh;
    camera.fov = 2 * Math.atan(fh / 2 / fl) * 180 / Math.PI;
    camera.setViewOffset(fw, fh, fw / 2 - cx, fh / 2 - cy, Wd, Hd);
    camera.position.set(0, ey, -camZ);
    camera.rotation.set(pitch, 0, roll); // looking down -z (into the mast), pitched up, then rolled
    camera.updateProjectionMatrix();
    light(sky, now, flash);
    setHolds([], now); setRig([]);
    camera.layers.set(0); renderer.render(scene, camera);
    // back to the side view's setup
    scene.scale.set(1, 1, 1); scene.position.set(0, 0, 0); camera.near = 0.5;
    camera.rotation.set(0, 0, 0);
  }

  const pv = new THREE.Vector3();
  /** World point -> device pixels (or null when behind the camera). */
  function project(X, Yy, Z) {
    pv.set(X, Yy, Z).project(camera);
    if (pv.z > 1) return null;
    return [(pv.x + 1) / 2 * Wd, (1 - pv.y) / 2 * Hd];
  }

  // helmet colour from the locker: the climber's plastic gear is coloured per vertex, so the orange
  // vertices (the helmet) are recoloured; the rest of the gear keeps its colours
  let gear = null, gearCol = '';
  function setGear(c) {
    if (!hero || c === gearCol) return;
    if (!gear) {
      hero.model.traverse((o) => { if (!gear && o.isMesh && [].concat(o.material).some((m) => m.name === 'Gear_Plastic') && o.geometry.attributes.color) gear = { mesh: o }; });
      if (!gear) { gearCol = c; return; }
      const col = gear.mesh.geometry.attributes.color, idx = [];
      for (let i = 0; i < col.count; i++) { const r = col.getX(i), g = col.getY(i), b = col.getZ(i); if (r > 0.25 && r > g * 1.6 && r > b * 3) idx.push(i); }
      gear.idx = idx;
    }
    const col = gear.mesh.geometry.attributes.color, t = new THREE.Color(c);
    for (const i of gear.idx) col.setXYZ(i, t.r, t.g, t.b);
    col.needsUpdate = true; gearCol = c;
  }
  const api = { setGear, setTop, frame, frameFP, resize, project, legs, YT, ZC, DZ };
  /** Height of the tower now being climbed (the full mast is TOP). */
  function setTop(top) { mastG.position.y = top - TOP; api.YT = YT + top - TOP; }
  return api;
}
