# Mast

A hard climbing game: climb a 600 m radio tower by pressing ← / → for the green hold. There is no ladder, just two separate poles with bars pointing inward; each metre one pole's bar is broken, so you take the other one.
There's no speed limit, and one wrong press drops you all the way to the ground.

**Play:** https://mauricestuder.github.io/mast/ — works on phones and computers, and can be
installed as an app (Share → Add to Home Screen on iPhone). It works offline once loaded.

## How it plays

- Things go wrong even when you do everything right: **SLIP** → ↑, a **rusty rung breaks** → ↓,
  a **bird** → DUCK (E), a **gust** → BRACE (Q) on the beat, each time the ring closes in (mashing gets
  you blown off). Every encounter is signalled ahead.
  A **swinging bar** → press its side as it swings in; **debris** from above → press the arrow away from it.
- Some stretches go **dark** (only your headlamp) or **mirrored** (← and → swap; the screen and buttons turn purple).
- **Points:** 10 × your multiplier per hold. Climbing fast builds a combo (every 10 adds ×1, up to ×10); a pause
  or a mistake ends it. Encounters and reaching the top give bonuses.
- **Splits** at every section: your time and how far ahead or behind your best run you are.
- **Daily tower:** a new tower every day, the same for everyone, with a Share button for your result.
- **Locker:** helmet and ghost colours to unlock. The ghost of your best run can be turned off in Settings.
- The tower is the same every attempt, so it can be learned. Five sections:
  The Base, Rust Belt, Crosswind, Vultures, The Storm.
- **Practice** any section you've reached, play **safe mode** (a mistake only costs 5 m), or **random** (a new tower every attempt). Both have their own record.
- Records and best times are saved. Reaching the top plays a sunrise cutscene.

## Views and controls

- **3D side view** or **first person** — switch with **V** or the 👁 button.
- Keyboard: ← → (or A D) climb, ↑ / W / Space catch, ↓ / S grab, E duck, Q brace, P or Esc pause, R restart, V camera.
- **Settings → Keyboard controls** lets you rebind every key (two keys per action). Esc and Enter always work.
- Touch buttons show up on phones. **Settings → Edit touch buttons** lets you drag and resize them.

## Development

No build step: plain ES modules.

```bash
npx -y http-server . -p 8080 -c-1
```

Then open http://localhost:8080/ (add `?debug` to expose `window.__mast`).

```bash
node tools/verify.mjs
```

checks that the tower can be climbed and that every event can kill you.

- `js/game.js` — rules (no DOM), `js/course.js` — the tower layout.
- `js/render.js` — side view; `js/side3d.js` — its 3D layer; `js/rig.js` turns the climber's
  drawing calls into 3D parts; `js/fp.js` — first person; `js/grip.js` — the holds.
- The 3D side view's red-and-white mast is `models/mast.glb`, exported from `models/mast.blend`
  (glTF, +Y up, 1 unit = 1 m, front face of the mast at z = 0). `js/glb.js` loads it; if it
  can't, the grey mast built in `js/side3d.js` is shown instead. Paint wear comes from the tiling
  textures in `models/textures/` times per-vertex weathering colours (rust run-off, grime, faded
  bands). Equipment stays behind the front face so it never hides the climber. After exporting
  from Blender (vertex colours: "Material", images: JPEG), run `python3 tools/slim_glb.py models/mast.glb`.
- The 3D climber is `models/climber.glb` (the "Human" scene in `models/mast.blend`): a human made with
  MPFB (MakeHuman for Blender; body, skin, eyes, hair, clothes and boots from the CC0 MakeHuman system
  assets) on its "game_engine" skeleton, plus a helmet, harness and backpack. `render.js` records the 2D
  climber's joints (`pose3d`); `side3d.js` scales the model so its torso matches, places the torso from
  hips to neck and reaches hands and feet with fixed-length arms and legs (two-bone solver); fingers,
  toes and collarbones follow their parent bones. At the summit he turns to face the camera. If the model
  can't load, the stick figure is used. Don't run `slim_glb.py` on it (it would drop the skin data).
  The climber is drawn in a second pass (layer 1) on top of the world, so the ground never hides it.
- The sandy ground is `models/ground.glb` (the "Ground" scene: terrain, tyre tracks, rocks, scrub, junk;
  texture `models/textures/ground_sand.png`). Run `slim_glb.py` on it after exporting. If it can't load,
  the flat disc in `side3d.js` is used. The sun is drawn in the 2D sky (`drawSun` in `render.js`) and the
  3D back light (`rim` in `side3d.js`) shines from its side.
- The 3D view uses [Three.js](https://threejs.org) r170 (MIT), bundled in `vendor/` so it
  works offline. Slow devices fall back to 2D automatically; `?flat` forces 2D, `?3d` keeps 3D.
