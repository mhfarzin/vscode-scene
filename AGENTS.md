# AGENTS.md

## 📌 Project Overview
A VS Code extension that displays animated scene screens in the Explorer sidebar webview.
Users can switch between different self-contained screens (Stars, SkyPilot, Aquarium, Street, Clock) rendered on a `<canvas>`.

## 🏗️ Architecture & Boundaries
- **Extension Host (`src/host/`)**: Node.js environment. Registers commands, the WebviewViewProvider, and status-bar items.
- **Webview UI (`src/webview/`)**: Browser-like sandbox. Handles all rendering, animations, and screen logic.
- **Shared (`src/common/`)**: Framework-agnostic constants/helpers imported by BOTH host and webview (e.g. the `ScreenType` enum & scene list, `getNonce()` for CSP). Must NOT import `vscode` or reference the DOM.
- **Communication**: The Webview receives HTML/JS from the host. Assets are loaded via `window.__ASSETS_BASE_URI__`. Settings are read in the host and pushed to the webview via `postMessage`. `ScenePanel.ts` injects `window.__SCREEN_TYPE__` for the initial scene; later changes arrive through the `screenType` message. It also injects `__CLOCK_LANGUAGE__` (from `vscode-scene.clockLanguage`) and `__SESSION_STARTED_AT__` (extension activation time) for the Clock screen; changing `clockLanguage` reloads the webview HTML. Scenes load their sprites from `assets/screens/<scene>/...` relative to `__ASSETS_BASE_URI__`.
- **Webview security (CSP)**: `ScenePanel.ts` injects a Content-Security-Policy with a per-view nonce (`getNonce()` from `src/common/nonce.ts`) so only the extension's own inline scripts/styles and `panel.js` can run. `style-src`/`script-src` use the nonce; `img-src` allows extension assets + `data:` (Aquarium splits sprites via `canvas.toDataURL()`); `connect-src` allows `cspSource` for DevTools source maps. Webpack keeps everything in ONE bundle (`splitChunks: false`, `dynamicImportMode: 'eager'`) so no async chunk bypasses the CSP nonce.

### Scene-Switching Flow (IMPORTANT)
The scene is selected through the `vscode-scene.screen` setting. The command `vscode-scene.selectScene` shows a `showQuickPick` list and updates this setting. The live-switching chain is fully automatic and **must NOT be duplicated**:

1. `extension.ts` — command updates the `vscode-scene.screen` setting (`ConfigurationTarget.Global`).
2. `ScenePanel.ts` — `onDidChangeConfiguration` listener fires and calls `_postSceneType()`.
3. `panel.ts` — receives the `screenType` message, disposes the old screen, creates a fresh canvas, and instantiates the new screen.

To add a new selectable scene, update **ALL** of these (the scene list is centralized in `src/common/scenes.ts`, but `package.json` is JSON and cannot import TS — keep it manually in sync):

1. `src/common/scenes.ts` — add the new value to the `ScreenType` enum + `SCENE_TYPES` list.
2. `src/webview/screens/ScreenFactory.ts` — add a `case` in the switch.
3. `package.json` — add the value to the `vscode-scene.screen` enum.

(NO manual edits needed in `ScenePanel.ts` or the QuickPick — they read from `SCENE_TYPES`.)

## 🚨 CORE DIRECTIVES (Highest Priority)

### ❌ NEVER do the following:
- **NEVER** modify `ScenePanel.ts` for screen-specific concerns. It only provides the canvas, `window.__ASSETS_BASE_URI__`, and the screen-type setting.
- **NEVER** use WebGL. VS Code WebView does not support it — all rendering must use the native Canvas2D API.
- **NEVER** call the VS Code API (`vscode.*`) from `src/webview/` — it has no access. All settings must be read in `src/host/` and passed via postMessage.
- **NEVER** add new dependencies unless absolutely required. All existing screens use the native Canvas2D API.
- **NEVER** use `setTimeout` / `setInterval` for spawn or cooldown timers inside a screen. These timers keep firing while the window is minimized, causing a burst of objects (e.g. several clouds) to appear at once on restore. All timing must be driven from the rAF loop's `update(deltaTime)`.

### ✅ ALWAYS do the following:
- **ALWAYS** keep screens self-contained. A screen controls its own lifecycle (`init`, `update`, `render`, `resize`, `dispose`) and manages its own assets/cleanup.
- **ALWAYS** handle async `start()` safely. `BaseScreen.start()` returns `void | Promise<void>`. Check with `instanceof Promise` before chaining `.catch()`.
- **ALWAYS** use the native Canvas2D API (`this.ctx`) for all rendering.
- **ALWAYS** use the shared `parseSceneType()` / `isSceneType()` from `src/common/scenes.ts` instead of hand-rolled string switches.
- **ALWAYS** drive spawn/cooldown timers from `update(deltaTime)` with an accumulated counter — e.g. `this.timer += deltaTime; if (this.timer >= interval) { this.spawn(); this.timer = 0; }`. Clamp the per-frame delta (`Math.min(deltaTime, 250)`) so a giant frame right after restoring the window can't fire queued spawns.
- **ALWAYS** guard async `start()` / asset loading against `dispose()` — check a `disposed` flag after every `await` and bail out early.

## 📂 Project Structure
```text
src/
├── common/                   # Shared (framework-agnostic) constants & helpers
│   ├── scenes.ts             # ScreenType enum, SCENE_TYPES, DEFAULT_SCENE_TYPE, parseSceneType()
│   └── nonce.ts              # getNonce(): random 32-char CSP nonce
├── host/                     # Extension host (Node.js) — has access to the VS Code API
│   ├── extension.ts          # Entry point: registers commands, status-bar item & WebviewViewProvider
│   └── ScenePanel.ts         # WebviewViewProvider: reads settings, injects HTML/JS, sets __ASSETS_BASE_URI__, CSP
├── webview/                  # Browser-like sandbox — NO access to the VS Code API
│   ├── panel.ts              # Client entry: creates canvas, manages screen switching & resize
│   ├── screens/
│   │   ├── BaseScreen.ts     # Abstract base class with requestAnimationFrame loop
│   │   ├── ScreenFactory.ts  # Factory pattern: instantiates screens by type
│   │   ├── StarsScreen.ts    # Pure Canvas2D implementation (twinkling stars + animated birds)
│   │   ├── SkyPilotScreen.ts # Pure Canvas2D implementation (clouds + airplanes)
│   │   ├── AquariumScreen.ts # Pure Canvas2D implementation (sprite split tails, 6 fish sprites)
│   │   ├── StreetScreen.ts   # Pure Canvas2D responsive streetscape + 29 vehicles, effects, wheels
│   │   └── ClockScreen.ts    # Pure Canvas2D implementation (wall background, clock + localized date + session timer)
│   └── utils/
│       ├── random.ts         # BalancedDeck: prevents random clustering (used for bird-type selection)
│       └── gif.ts            # Dependency-free GIF decoder (client-side, no deps)
├── test/                     # VS Code extension tests (vscode-test)
assets/
├── icons/icon.png            # Extension logo (also used as the command icon)
├── screens/stars/            # Random birds: black PNG frames + 3 animated GIFs (brown/cute/parrot)
├── screens/sky-pilot/        # Airplane propeller frames (PNGs)
├── screens/aquarium/         # Tiled background + 6 fish sprites (PNGs)
├── screens/street/           # car-1..25.png, bike-1..4.png, snow/*, blocks/block-1..8.png, blocks/block-snow-1..8.png
└── screens/clock/            # Wall background image (wall.png, fallback = cream gradient)
test.html                     # Standalone test page loading dist/panel.js (?screen=stars|sky-pilot|aquarium|street|clock[&language=..&elapsed=..])
```

## 🖥️ Screen Implementation Guide

### Lifecycle & BaseScreen
All screens extend `BaseScreen`.
- `ctx` is a lazy getter for `CanvasRenderingContext2D`.
- `start()` / `stop()` manage the `requestAnimationFrame` loop.
- `update(deltaTime)` is the ONLY place timing should happen.

### Adding a New Screen
1. Add a new value to the `ScreenType` enum + `SCENE_TYPES` list in `src/common/scenes.ts`.
2. Create the screen class in `src/webview/screens/` extending `BaseScreen`.
3. Register it in the `ScreenFactory.ts` switch case.
4. Add the new value to the `vscode-scene.screen` enum in `package.json`.
5. Rebuild (`npm run compile`). `extension.ts` and `ScenePanel.ts` pick up the new scene automatically via `SCENE_TYPES`.

### Adding a New Bird Type (Stars)
Every bird that flies across the night sky randomly picks one of the entries
in `BIRD_TYPES` (`src/webview/screens/StarsScreen.ts`). To add a new bird:
1. Drop the asset in `assets/screens/stars/` (numbered PNGs follow
   `black-bird-N.png`; animated GIFs are decoded client-side via `utils/gif.ts`).
2. Add an entry to `BIRD_TYPES` — `{ file, isGif, frameInterval, headOnLeft }`
   (PNGs use the `black-bird` prefix + `isGif: false`; GIFs use the full
   filename + `isGif: true`). `headOnLeft` tells the scene which way the
   SOURCE sprite faces (head on left of the image) — it's flipped so the
   head always leads the flight direction.
3. Rebuild. Loading is data-driven, so no other file changes are needed.

Selection is **balanced** via `BalancedDeck` (`utils/random.ts`): each type is
visited exactly once per cycle before reshuffling. A new `BIRD_TYPES` entry is
automatically included in the cycle, and a burst of the same bird can never
happen.

### Street Scene (StreetScreen)
- **Responsive modular streetscape**: everything lives in a fixed world coordinate system (`WORLD_HEIGHT = 1250`, matching the Vecteezy houses EPS at half resolution). Large views scale by `canvasHeight / WORLD_HEIGHT`; short views zoom in on the bottom-anchored content (`FOCUS_WORLD_HEIGHT = 640`, floored by `MIN_SCENE_SCALE = 0.6` and capped by `MIN_VISIBLE_WORLD_WIDTH = 450`) and crop the empty upper sky via `SceneLayout.offsetY` / `topWorldY`. On resize the street row and snow layout are rebuilt automatically.
- **Assets**: `assets/screens/street/blocks/block-1..8.png` are building/tree blocks extracted from the houses EPS (transparent PNG, bottom-aligned at `BUILDING_BASE_Y = 999`). They are placed in a shuffled no-repeat deck until the visible width is covered (about 2–3 buildings narrow, 10+ wide). Snow-cap overlays live at `blocks/block-snow-1..8.png`, `snow/car-snow-1..25.png`, and `snow/bike-snow-1..4.png`.
- **Procedural layers**: flat sky (no sun, no clouds), two layered hills with irregular snow caps on their upper slopes (`_drawHillLayer`), snow-covered lawn/fence/sidewalk, two-lane street with dashed divider and slush strip, plowed snowbanks along both street edges (`_drawSnowBanks`), and snow-covered bottom verge are drawn in Canvas2D using the EPS palette. Gentle falling snow is simulated in world coordinates (`_rebuildSnow` / `_drawSnowflakes`) using four cached flake textures (soft dot, crystal, cluster, sparkle) with sway/rotation; snow rests on trees, rooftops, and vehicles via the overlay sprites.
- **Vehicles**: `assets/screens/street/car-1..25.png` (extracted from the transportation EPS) plus `bike-1..4.png` (extracted from the four Vecteezy scooter/motorbike EPS files). `CAR_WHEEL_SPECS` + `BIKE_WHEEL_SPECS` store normalized wheel positions/radii, `CAR_SIZE_SCALES` + `BIKE_SIZE_SCALES` store relative sizes, and `GLOBAL_CAR_SIZE_SCALE` boosts all vehicles. Wheel overlay rotation is `distance / radius`. Motorbikes have 3× spawn weight (`VEHICLE_WEIGHTS`). All current sprites face right (`VEHICLE_FACES_LEFT` all false); `_isFlipped()` still supports left-facing source sprites, handling sprite orientation, wheel spin, brake lights, and dust/smoke anchors.
- **Traffic**: at most `MAX_ACTIVE_CARS = 3` vehicles at once (max 2 per lane), spawned in a shuffled no-repeat car deck with safe same-lane gaps and car-following slowdown; opposite-lane pass slowdown (`MEET_DISTANCE_WORLD`), brake lights, subtle suspension bob, ground shadows, rear-wheel dust, exhaust smoke, falling snow, and occasional flapping birds. All timing is driven by `update(deltaTime)` and delta is clamped to 250ms.
- **Key tunables** are documented in `STREET_SCENE_HANDOFF.md` and the constants at the top of `StreetScreen.ts`.

### Clock Scene (ClockScreen)
- Pure Canvas2D analog clock over `assets/screens/clock/wall.png` (async-loaded; cream gradient fallback) with a baked offscreen static layer (backdrop + dial) rebuilt on init/resize — only hands, date windows, and the session UI redraw per frame.
- Localization: reads `__CLOCK_LANGUAGE__`; formats month/day with `Intl.DateTimeFormat` and elapsed time with `Intl.NumberFormat` (RTL-aware layout). Reads `__SESSION_STARTED_AT__` for the session timer.
- Top-left icon-only button toggles a popover showing the elapsed time in `HH:MM:SS`.
- Tunable: `CLOCK_SCALE` in `ClockScreen.ts` scales the dial and all its contents.
- `test.html` supports `?screen=clock&language=fa-IR&elapsed=83` (`elapsed` in minutes).

### Canvas2D
- Use `this.ctx` directly in `render()`.
- Load assets via the `Image` element first (more reliable in WebView than data URLs for PNGs).
- Guard async `start()`/asset loading against `dispose()` (check a `disposed` flag after each `await`).

## 🛠️ Operational Knowledge

### Commands
- `npm run compile`: Development build
- `npm run package`: Production build
- `npm run watch`: Watch mode
- `npm test`: Run tests via `vscode-test`
- `npm run serve:test -- --no-open`: Start the standalone test server (http://127.0.0.1:4173) without auto-opening the browser. The server serves `dist/`, `assets/`, and `test.html` from disk with `no-store`, so after editing source just run `npm run compile` and refresh the browser — no server restart needed.

### Image Tooling (installed on the dev machine)
The following are available for inspecting/preparing sprite assets OUTSIDE the
extension (they are NOT runtime dependencies — decoding happens in JS):
- **ImageMagick** (`convert`, `identify`) — convert/analyze images. Coalescing a GIF into its visible frames: `convert anim.gif -coalesce frame-%04d.png`
- **gifsicle** (`gifsicle --info file.gif`) — frame count, delays, disposal methods
- **ffmpeg** — GIF → video / frame extraction (note: ffmpeg may duplicate frames to fit a fixed frame-rate timeline, so its output count can differ from the GIF's real frame count; use `convert -coalesce` for a 1:1 reference)

### Extension Commands (registered in `src/host/extension.ts`)
- **`vscode-scene.start`** — sets `vscode-scene.enabled=true` and shows the Explorer view
- **`vscode-scene.stop`** — sets `vscode-scene.enabled=false` (view disappears)
- **`vscode-scene.selectScene`** — shows a QuickPick list of scenes; updates `vscode-scene.screen`; if the scene was disabled, it is enabled **only after** the user picks a scene (Escape = no changes)
- **`vscode-scene.view`** — the Explorer webview view (declared in `package.json` `views`)

### Status-Bar Item
- Created in `extension.ts` (`createStatusBarItem`, alignment Right, priority 100)
- Text: `$(symbol-color)` (a constant color-wheel — NOT a dynamic per-scene icon)
- Click → runs `vscode-scene.selectScene`
- Hidden when `vscode-scene.enabled=false`; synced via `onDidChangeConfiguration`
- **IMPORTANT**: A StatusBarItem CANNOT use a PNG/SVG file — only Codicon names (`$(name)`) or plain text. Use PNG icons only in `package.json` command contributions.

### Conventions
- **Indentation**: 4 spaces
- **Quotes**: Single quotes (`'`) in TypeScript
- **Naming**: `camelCase` (vars/functions), `PascalCase` (classes/types), `kebab-case` (filenames)
- **Imports**: ES module `import` syntax
- **Line endings**: The repo normalizes to LF via `.gitattributes` (`* text=auto`);
  Windows checkouts get CRLF automatically, Linux/macOS get LF. If git shows a
  whole-file diff out of nowhere, it's a line-ending artifact — don't "fix"
  it by rewriting file content.

### Asset Naming Convention (IMPORTANT)
All sprite/image files under `assets/screens/` MUST use **kebab-case with
hyphens between every word**. No underscores, no CamelCase, no run-together
names. This keeps asset names predictable so the loading code can build URLs
with simple template strings.

Correct examples:
- `assets/screens/stars/black-bird-1.png` … `black-bird-7.png`
- `assets/screens/stars/brown-bird.gif`, `cute-bird.gif`, `parrot-bird.gif` (GIF bird types)
- `assets/screens/aquarium/fish-1.png` … `fish-6.png`
- `assets/screens/sky-pilot/plane-blue-1.png`, `plane-green-1.png`, … (color + frame)
- `assets/screens/clock/wall.png`
- `assets/screens/street/car-1.png` … `car-25.png`
- `assets/screens/street/blocks/block-1.png` … `block-8.png`, `block-snow-1.png` … `block-snow-8.png`
- `assets/screens/street/snow/car-snow-1.png` … `car-snow-25.png`

Wrong examples (never use):
- `black-bird1.png` ❌ (no hyphen before the number)
- `fish_1.png` ❌ (underscore)
- `planeBlue1.png` ❌ (CamelCase)
- `planeBlue-1.png` ❌ (mixed)

When adding a new asset, follow the pattern already used by its folder:
`<object>-<variant>-<index>.png`. The loading code in the screen builds the
URL by interpolating the index/color, so the filename must match exactly.

### Common Issues & Solutions
- **WebGL not supported**: VS Code WebViews have no WebGL — always use Canvas2D rendering.
- **Asset loading in webview**: Use `window.__ASSETS_BASE_URI__` + relative path. Load via `Image` element first.
- **`.catch()` on `start()`**: Guard with `if (result instanceof Promise)` before calling `.catch()`.
- **Black screen after screen switch**: The stale canvas should be fully removed and replaced with a fresh element.
- **CSP blocking scripts/styles**: Any new inline `<script>`/`<style>` in `ScenePanel.ts` must carry the `${nonce}` attribute, or the CSP (`style-src`/`script-src 'nonce-…'`) will block it. Never emit async chunks — the webpack config already forces a single bundle.
- **Object burst after minimize/restore**: Caused by `setTimeout` / `setInterval` timers that keep firing in the background. Drive all spawn timers from `update(deltaTime)` (rAF) and clamp each frame's delta to ~250ms so no spawns accumulate while hidden.
- **Animating a sprite's tail fin (Aquarium)**: To wag a fish's tail you don't need separate art. Split the sprite once at load time into a `body` canvas (columns 0..neckX) and a `tail` canvas (columns neckX..end), both sharing the neck column so the hinge stays attached. Each frame draw the body normally, then `translate()` to the neck hinge and `rotate(Math.sin(tailPhase) * amplitude)` before drawing the tail. Measure the neck as a fraction of the sprite (alpha column profiles) — never hard-code pixel values.
- **GIFs don't animate on a canvas**: `drawImage(img)` of an animated GIF renders only its FIRST frame. To animate a GIF, decode it client-side with `src/webview/utils/gif.ts` (`decodeGif()`) and step the resulting per-frame RGBA buffers manually — this is what the stars scene does for `brown-bird.gif`, `cute-bird.gif` and `parrot-bird.gif`. The decoder is pure (bytes → RGBA) and was validated pixel-perfect against `convert -coalesce` output. Fetching the GIF bytes needs `connect-src` to include the webview origin (already satisfied by `${webview.cspSource}` in `ScenePanel.ts`).
- **GIF decoding cost (Stars)**: `decodeGif()` runs ONCE at scene start (~40 ms total for the 3 shipped GIFs, best-of measured on a dev machine) and holds ~17 MB of RGBA `<canvas>` frames in memory while the Stars scene is active. The memory is freed when `dispose()` clears `birdAnimations` (scene switch / view close). Runtime animation is `drawImage`-only — identical cost to the PNG frames, no per-frame decode. If memory ever becomes a concern, crop the frames to the bird's opaque bounding box (union across frames) before creating canvases to cut memory ~65%.

## 📚 Reference & Templates

### Asset URL Helper
```typescript
function assetsUrl(relativePath: string): string {
    const base = (window as any).__ASSETS_BASE_URI__ || '';
    return `${base}/${relativePath}`.replace(/\/+/g, '/');
}
```

### Canvas2D Screen Template
```typescript
export class MyScreen extends BaseScreen {
    init(): void { /* setup */ }
    update(deltaTime: number): void { /* logic */ }
    render(): void { /* draw with this.ctx */ }
    resize(width: number, height: number): void {
        this.canvas.width = width;
        this.canvas.height = height;
    }
    dispose(): void { this.stop(); }
}
```

