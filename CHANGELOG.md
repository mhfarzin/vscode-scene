# Change Log

All notable changes to the "vscode-scene" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

### Added
- **New Street scene** — a responsive modular neighborhood streetscape with 29
  cartoon vehicles (25 cars, taxis, vans, buses, trucks, and 4 motorbike
  riders weighted 3×) taking turns in both lanes, with up to 3 vehicles on
  the street at once (safe spacing and car-following). Buildings,
  and trees are extracted from the Vecteezy houses EPS and repeated
  to fill any viewport width (about 3 buildings narrow, 10+ wide), with
  procedural sky, hills, picket fence, and street. Winter weather adds gently
  falling snow with varied flake shapes, snow-covered lawns, snow-capped
  layered hills, plowed snowbanks along both street edges, and snow settled on
  trees, rooftops, and vehicles.
  Vehicles enter and exit
  smoothly, cycle through a no-repeat shuffled deck, and feature animated
  rolling wheels, gentle speed variation, passing slowdowns with brake-light
  glow, suspension bob, rear-wheel dust, exhaust smoke, and soft ground
  shadows. Occasional flapping birds add ambient life. Vehicle sprites are
  extracted from the vector source at high
  resolution for crisp edges, and each of the 25 vehicles has a tuned
  relative size scale so proportions match real-world vehicle sizes.

### Fixed
- **Street scene framing in the sidebar** — short views now zoom in on the
  bottom-anchored street content and crop the empty upper sky, keeping
  buildings and vehicles legible instead of shrinking the whole scene. Larger
  views keep the full panorama.
- **README** — added the Street scene preview GIF and documented the
  responsive framing behavior.

## [1.1.0] - 2026-08-27

### Added
- **Random bird types in the Stars scene** — the night sky now features **4
  animated bird types**: the classic black bird plus 3 new cartoon birds
  (brown, cute, parrot), each appearing at random on every flight.
- **Client-side GIF decoding** — a new dependency-free GIF decoder
  (`src/webview/utils/gif.ts`) plays animated GIFs frame-by-frame on the
  canvas, so the new birds flap their wings exactly as authored. Previously
  `drawImage` could only ever show a GIF's first frame, which is why the
  scene used numbered PNG frames before.

### Changed
- **Balanced bird selection** — bird types are now drawn from a balanced
  random deck (`BalancedDeck`), so each type appears exactly once per cycle
  and a burst of the same bird can never happen.
- **Brighter night sky** — the Stars background gradient is noticeably
  lighter (still unmistakably a night sky, not twilight).
- **Improved Marketplace discoverability** — richer package description,
  expanded keywords (`sidebar`, `explorer`, `relaxing`, `background`,
  `aesthetic`, …), and a scenario-based README intro.

### Fixed
- **Bird head direction** — the cute and parrot sprites face right in their
  source images; each type now carries a `headOnLeft` flag so every bird
  always flies head-first in both directions.

## [1.0.0] - First stable release

### Added
- **First stable release** — the extension is now considered production-ready.
  The features accumulated across the 0.2.x line are officially stable:
  3 scenes (Stars, SkyPilot, Aquarium), the QuickPick scene switcher, the
  status-bar icon, and the hardened CSP/webpack build.
- No breaking changes from 0.2.x — this release only marks the milestone.

## [0.2.3]

### Changed
- **README updated** — SkyPilot described as pure Canvas2D (no Pixi mention),
  added performance notes (~20 KB bundle) and a strict Content-Security-Policy
  privacy note.
- **AGENTS.md updated** — documented the webview CSP/nonce system, added
  `src/common/nonce.ts` to the project structure, and added a "CSP blocking
  scripts/styles" troubleshooting entry.
- Version bumped to **0.2.3** in `package.json`.

## [0.2.2]

### Changed
- **Cloud generation improved** — structured, always well-formed clouds:
  fixed overlap ratio proportional to both radii, max 50% neighbour radius
  difference, and mirrored/asymmetric variants.
- **Added Content-Security-Policy (CSP)** in the webview with per-view nonces
  (scripts/styles), `img-src` for extension assets + `data:`, and
  `connect-src` for DevTools source maps.
- **Webpack config hardened** — `splitChunks: false` and
  `dynamicImportMode: 'eager'` so future code (e.g. Pixi) builds into a
  single bundle that stays CSP-compatible.
- **Shared `getNonce()` helper** moved to `src/common/nonce.ts`.
- **Comment cleanup** — consistent, balanced JSDoc across the codebase.

## [0.2.1]

### Added
- New **`vscode-scene.selectScene`** command that opens a QuickPick list of
  all available scenes (Stars, Sky Pilot, Aquarium) so you can switch the
  active scene instantly from the Command Palette.
- A **status-bar icon** (bottom-right, color-wheel `$(symbol-color)`) that
  opens the same scene picker with a single click.
- Selecting a scene also enables the view if it was disabled (only after you
  confirm a choice — pressing Escape makes no changes).
- The currently active scene is marked with a checkmark in the picker.

## [0.2.0]

### Added
- New **Aquarium** scene: a pure Canvas2D fish tank with 6 cartoon fish sprites
  (one of each type), animated wagging tails, fish-blown bubbles, a tiled
  background image, and gentle shimmering caustics.

## [0.1.1] - Initial release

### Added
- **Stars** scene: a pure Canvas2D starfield with twinkling stars, a glowing
  moon, shooting stars, and an animated bird.
- **SkyPilot** scene: a Pixi.js sky with procedurally generated clouds and
  colorful airplanes with spinning propellers.
- Explorer webview panel with live scene switching via the
  `vscode-scene.screen` setting.
