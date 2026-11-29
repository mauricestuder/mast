# Mast

A hard climbing game: climb a 600 m radio tower by pressing ← / → for the green hold.
There's no speed limit, and one wrong press drops you all the way to the ground.

**Play:** https://mauricestuder.github.io/mast/ — works on phones and computers, and can be
installed as an app (Share → Add to Home Screen on iPhone). It works offline once loaded.

## How it plays

- Things go wrong even when you do everything right: **SLIP** → ↑, a **rusty rung breaks** → ↓,
  **gusts** and **birds** → lean away. Every encounter is signalled ahead.
- The tower is the same every attempt, so it can be learned. Five sections:
  The Base, Rust Belt, Crosswind, Vultures, The Storm.
- **Practice** any section you've reached, or play **safe mode** (a mistake only costs 5 m, with its own record).
- Records and best times are saved. Reaching the top plays a sunrise cutscene.

## Views and controls

- **3D side view** or **first person** — switch with **V** or the 👁 button.
- Keyboard: ← → (or A D) climb, ↑ / W / Space catch, ↓ / S grab, P or Esc pause, R restart, V camera.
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
- The 3D view uses [Three.js](https://threejs.org) r170 (MIT), bundled in `vendor/` so it
  works offline. Slow devices fall back to 2D automatically; `?flat` forces 2D, `?3d` keeps 3D.
