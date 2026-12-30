# Road Scene — Handoff Notes

Branch: `feat/road-scene`
Base commit: `19c914d feat(star): add some bird to star scene`

This document summarizes the Road scene work and what is left to do when
continuing on another machine.

## Commits on this branch

- `b3f0d97` — `feat(road): add animated highway scene with cartoon vehicles`
- `59af6b6` — `feat(road): crisp vector sprites and richer ambient effects`
- A follow-up docs commit adds this file.

## What was implemented

### New scene: `road`

- Added `ScreenType.Road = 'road'` in `src/common/scenes.ts`.
- Registered the screen in `src/webview/screens/ScreenFactory.ts`.
- Added `src/webview/screens/RoadScreen.ts` (pure Canvas2D, no new deps).
- Added `"road"` to the `vscode-scene.screen` enum in `package.json` and
  `Road` to the QuickPick labels in `src/host/extension.ts`.
- Updated `test.html` (`?screen=road`), unit test assertions in
  `src/test/extension.test.ts`, `README.md`, and `CHANGELOG.md`.

### Responsive modular streetscape

- Asset sprites extracted from the houses EPS live in
  `assets/screens/road/street/`:
  - `block-1.png` … `block-8.png` — building/tree blocks (transparent PNG,
    half-resolution world units, bottom-aligned at `BUILDING_BASE_Y = 999`).
  - `block-snow-1.png` … `block-snow-8.png` — snow-cap overlays.
  - `snow/car-snow-1.png` … `car-snow-25.png` — car snow-cap overlays.
- `RoadScreen.ts` uses a fixed world coordinate system (`WORLD_HEIGHT = 1250`,
  matching the EPS at half resolution) scaled by `canvasHeight / 1250`; the
  visible world width is `canvasWidth / scale`. Everything scales uniformly,
  so narrow views show fewer buildings and wide views show many more.
- Street blocks are placed in a shuffled no-repeat deck until the visible
  width is covered; layout is rebuilt on resize (`resize()` clears the cached
  world width / blocks / snow).
- Sky, two layered hills with irregular snow caps on their upper slopes, snow-covered lawn strip, picket fence + rails,
  snow-dusted sidewalk, plowed two-lane road with dashed line and subtle
  center slush strip, plowed snowbanks along both road edges
  (`_drawSnowBanks`), and snow-covered bottom verge are drawn procedurally in
  Canvas2D using colors sampled from the EPS. (The sun and clouds were
  removed for a wintry look.)
- Winter weather adds gentle falling snow (`_rebuildSnow` /
  `_drawSnowflakes`) with four cached Canvas2D flake shapes (soft dot, six-arm
  crystal, soft cluster, four-arm sparkle), depth/size variation, sway and
  slow rotation. Snow-cap overlays are generated from the top silhouette of
  each block and car sprite (`street/block-snow-1..8.png`,
  `snow/car-snow-1..25.png`). Clouds and sun have been removed.
- The old `assets/screens/road/background.jpg` is now unused (left on disk).

### Traffic behavior

- Source sprites: 25 cartoon vehicles in `assets/screens/road/car-1.png`
  through `car-25.png` plus 4 motorbike/scooter riders in `bike-1..4.png`.
  The tracked excavator and four additional vehicles (old indices 14, 22, 28,
  29) were removed and the rest renumbered.
- Motorbikes come from the four `~/Downloads/motor/*` EPS files, extracted by
  background palette flood-fill + connected-component isolation, downscaled
  to height 135px, with normalized wheel specs, snow overlays
  (`snow/bike-snow-1..4.png`), and 3× spawn weight (`VEHICLE_WEIGHTS`). All
  four bike sprites now face right; mirrored bike 2/4 wheel specs are
  normalized accordingly.
- At most **3 active cars** at a time (`MAX_ACTIVE_CARS = 3`, max 2 per lane),
  with safe spawn gaps and same-lane car-following slowdown so cars never
  collide. Both lanes allow opposite travel directions:
  - upper lane: left-moving (sprite flipped), farther/smaller
  - lower lane: right-moving, nearer/larger
- A shuffled no-repeat deck cycles through all 25 vehicles, with random
  spawn delays (1.6–3.8s while a slot is free).
- Each lane has a base `spriteScale` for a standard car, and every vehicle
  multiplies it by its own `CAR_SIZE_SCALES` entry so real-world proportions
  look natural (compacts < 1, vans/pickups ~1.1–1.3, trucks/buses > 1.3):
  - upper: `groundY = 1131`, base `spriteScale = 0.22`, speed `0.15`
  - lower: `groundY = 1203`, base `spriteScale = 0.29`, speed `0.18`
  - `GLOBAL_CAR_SIZE_SCALE` (currently 1.3) boosts every vehicle; tall
    trucks/buses may rise slightly above their lane band like real height.
  - These values assume the current high-resolution PNG assets and the
    `WORLD_HEIGHT = 1250` responsive layout.

### Motion & effects

- **Rolling wheels**: wheel metadata (`CAR_WHEEL_SPECS`) is stored as
  normalized fractions of sprite width/height. Each wheel is redrawn as
  dark tire + light hub + rotating spokes. Rotation angle is derived from
  `distance / radius` so wheel spin matches travel speed.
- **Speed variation**: each car's speed oscillates ±9% with a random
  4.2–7.8s period and smooth response (`SPEED_RESPONSE_MS = 340`).
- **Passing slowdown**: when two cars are within `MEET_DISTANCE_WORLD = 240`
  world units horizontally, both ease down to `MEET_SLOW_FACTOR = 0.55`
  and recover smoothly after passing.
- **Brake lights**: a soft red glow appears at the rear of a car while it
  is slowing for a pass.
- **Suspension bob**: very subtle, slow vertical bob (0.0045 rad/ms,
  0.16–0.34 * layout.scale px amplitude) plus a soft ground shadow ellipse.
- **Dust & smoke**: small rear-wheel dust particles (rear-most wheel, plus
  close dual rear axles) and tiny exhaust smoke puffs from the rear.
- **Sky life**: clean flat sky (sun and clouds removed) with gentle falling
  snow and occasional small flapping birds crossing the sky.

### Asset extraction (cars)

Source files (from the user's machine, not in repo):

- `/home/farzin/Downloads/vecteezy_transportation-related-vector-icon-flat-style_2103525/Transportation_set-04.eps`
- `/home/farzin/Downloads/vecteezy_transportation-related-vector-icon-flat-style_2103525/Transportation_set-04_generated.jpg`

The current sprites were re-extracted from the **vector EPS** for cleaner
edges:

1. Rendered the EPS with Ghostscript at 144 DPI (`-sDEVICE=pngalpha`,
   `-dEPSCrop`, graphics/text alpha bits 4) → 7310×2312 raster.
2. Located the 3×10 icon grid and skipped row 2 / column 10 (the excavator).
3. Flood-filled the white background from cell borders, then alpha-matted
   boundary pixels against the nearest interior foreground color.
4. Resized each sprite to 0.5× the EPS crop dimensions (`~250px` wide) and
   saved as transparent PNG.
5. Re-measured all wheel centers/radii from the new sprites and normalized
   them to fractions of sprite dimensions (`CAR_WHEEL_SPECS`).

### Asset extraction (streetscape)

Source files (from the user's machine, not in repo):

- `~/Downloads/vecteezy_landscape-of-modern-houses-and-flat-home-with-tree-and-along-roads_3222425/756194152.eps`
- `~/Downloads/vecteezy_landscape-of-modern-houses-and-flat-home-with-tree-and-along-roads_3222425/756194152_generated.jpg`

Extraction steps:

1. Rendered the EPS with Ghostscript at 100 DPI (`-sDEVICE=png16m`,
   `-dEPSCrop`, alpha bits 4) → 8333×2500 raster.
2. Removed sky/hills from the building row with a flood fill on pale
   blue/teal background colors (`b >= r + 5 && g >= r + 5 && r > 90`).
3. Sliced the street row at 8 natural low-foreground gaps (columns:
   `0, 900, 1724, 2799, 3425, 5300, 6390, 7396, 8218`) and cropped
   `y = 1420..1998`, then resized 0.5× to `block-1..8.png`.
4. Extracted the 4 edge-clean white clouds from the sky and resized 0.5×
   to `cloud-1..4.png`.
5. Sampled palette colors (sky `#cdebf2`, hills `#bce1e2` / `#a1ccc9`,
   sun `#f4a92b`, lawn `#a2ce5a` / `#789e3f`, sidewalk `#bbbbbc`, road
   `#797878`, dashes `#e5e5e4`) for the procedural layers.

The previous highway background source
(`vecteezy_horizontal-or-landscape-view-straight-asphalt-highway-road_89892842`)
is no longer used by the scene.

## How to continue on another machine

```bash
git clone <repo-url>
cd vscode-scene
git checkout feat/road-scene
npm ci
```

Build / check commands:

```bash
npx tsc -p . --noEmit
npx webpack
npx eslint src
```

Important: this repo ignores `scripts/`, and `scripts/clean-dist.mjs` and
`scripts/serve-test.mjs` are not present in the checkout. Because of that:

- `npm run compile` / `npm run watch` may fail at the `clean-dist.mjs` step;
  use `npx webpack` (or recreate those scripts).
- `npm run serve:test` is unavailable; use any static server from the repo
  root, for example a no-cache Python server, and open:
  `http://127.0.0.1:4173/test.html?screen=road`
- `test.html` loads `dist/panel.js?v=5`. Bump the query version when testing
  if a browser/profile has cached an old bundle.

`npm test` runs via `vscode-test` and may need to download VS Code on a new
machine.

Note: `AGENTS.md` exists locally but was intentionally left untracked (it
was already untracked before this branch work).

## Tuning knobs (all in `RoadScreen.ts`)

- `MAX_ACTIVE_CARS`, `SPAWN_DELAY_MIN/MAX`, `INITIAL_SPAWN_DELAY`
- `SPEED_VARIATION_AMPLITUDE`, `SPEED_VARIATION_PERIOD_MIN/MAX`
- `MEET_DISTANCE_BG`, `MEET_SLOW_FACTOR`, `SPEED_RESPONSE_MS`
- `DUST_EMIT_INTERVAL`, `SMOKE_INTERVAL_MIN/MAX`, `MAX_PARTICLES`
- `SNOWFLAKE_DENSITY`, `MIN_SNOWFLAKES`, `MAX_SNOWFLAKES`
- `MAX_BIRDS`, `INITIAL_BIRD_DELAY`, `BIRD_SPAWN_DELAY_MIN/MAX`
- `WORLD_HEIGHT` and world-band constants (`BUILDING_BASE_Y`, `ROAD_TOP_Y`,
  `ROAD_BOTTOM_Y`, fence geometry, colors) for the modular streetscape
- `STREET_BLOCK_FILES` / `STREET_BLOCK_SNOW_FILES` / `CAR_SNOW_FILES`
- `LANES.{upper,lower}.{groundY,spriteScale,speedBgPxPerMs}` (base scale)
- `GLOBAL_CAR_SIZE_SCALE` (global boost applied to all vehicles, currently 1.3)
- `CAR_SIZE_SCALES` (per-vehicle relative size multiplier, 1 = standard car)
- `CAR_WHEEL_SPECS` (normalized wheel positions/radii per sprite index)
- `TRACK_HALF_WIDTH_BG` (off-screen entry/exit margin)

If sprite assets are replaced or resized, re-check `spriteScale` and
`CAR_WHEEL_SPECS`.

## Remaining work / ideas

- Verify the Road scene inside the real VS Code Webview (not only
  `test.html`), including live-switching away/back and sidebar resizing.
- Visually verify wheel overlay alignment on all 25 sprites (especially the
  large-wheel pickup/SUV/buggy and multi-axle trucks/car carrier).
- Add automated checks if desired: asset existence/count, `SCENE_TYPES`
  sync with `package.json`, and maybe a canvas snapshot test.
- Optional polish ideas not implemented yet:
  - wind-blown leaves or swaying roadside grass;
  - subtle headlight beam/glow when passing;
  - weather variants or time-of-day tint;
  - tunable settings for traffic density / effects;
  - recreate the missing `scripts/clean-dist.mjs` and
    `scripts/serve-test.mjs` so the documented npm scripts work.
- Confirm Vecteezy license attribution requirements for the downloaded
  assets and add any required credit file if needed (`README.md` currently
  has a generic Vecteezy credit line).
- Decide whether to merge `feat/road-scene` into `master` and bump the
  extension version / changelog release section when ready.
