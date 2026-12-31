# VS Code Scene ✨

[![Install from VS Code Marketplace](https://img.shields.io/badge/VS%20Code-Install-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=mh-farzin.vscode-scene)

Want to make your VS Code feel more lively and relaxing? **VS Code Scene** adds beautiful animated scenes directly to your **Explorer sidebar** — a fun, aesthetic touch that turns a plain editor into a cozy, ambient workspace.

Watch twinkling stars drift across a peaceful night sky, enjoy colorful airplanes gliding through soft clouds, relax with cute cartoon fish swimming in a bubbling aquarium, watch cars cruise along a lively snowy neighborhood street, or keep time with an elegant analog clock — a lightweight animated background for coding, all without leaving VS Code.

Whether you're coding, taking a short break, or simply want to personalize your VS Code environment, Scene adds subtle motion to your Explorer sidebar.

---

## 📦 Installation

Open VS Code → Extensions (`Ctrl+Shift+X`) → search **VS Code Scene** → Install

Or run:

```bash
ext install mh-farzin.vscode-scene
```

---

## 🎬 Preview

### ✈️ SkyPilot

<img src="https://codeberg.org/mhfarzin/assets/raw/branch/main/vscode-scene/sky-pilot.gif" alt="SkyPilot Demo" width="400" />

### 🐠 Aquarium

<img src="https://codeberg.org/mhfarzin/assets/raw/branch/main/vscode-scene/aquarium.gif" alt="Aquarium Demo" width="400" />

### 🚗 Street

<img src="https://codeberg.org/mhfarzin/assets/raw/branch/main/vscode-scene/street.gif" alt="Street Demo" width="400" />

### 🌟 Stars

<img src="https://codeberg.org/mhfarzin/assets/raw/branch/main/vscode-scene/stars.gif" alt="Stars Demo" width="400" />

### 🕰️ Clock

<img src="https://codeberg.org/mhfarzin/assets/raw/branch/main/vscode-scene/clock.gif" alt="Clock Demo" width="400" />

---

## ✨ Features

### ✈️ SkyPilot

A pure Canvas2D sky scene featuring **procedurally generated drifting clouds** and **colorful airplanes** (Blue, Green, Red, and Yellow) flying smoothly across the screen with spinning propellers.

### 🚗 Street

A pure Canvas2D neighborhood street scene with **29 cartoon vehicles** — 25 cars, taxis, vans, buses, and trucks plus **4 motorbike/scooter riders** (motorbikes are weighted 3× so they appear more often) — taking turns on the street, at most **3 vehicles at a time** (up to 2 per lane, with safe spacing and car-following slowdown). The streetscape is assembled from modular buildings and trees extracted from a Vecteezy EPS, repeated responsively to fill any viewport width (about 3 buildings in a narrow sidebar and 10+ in a wide view), with procedural sky, hills, picket fence, and street. It is a gentle **winter scene**: snow blankets the lawns and grass, snow-banks line both edges of the plowed street, snow caps the hills, and snow rests on trees, rooftops, and cars. Soft snowflakes in varied shapes (soft dots, crystals, clusters, and sparkles) fall slowly with a natural sway against a clear sky. Every car has **animated rolling wheels**, gentle speed variation, passing slowdowns with glowing brake lights, a subtle suspension bob, rear-wheel dust, and exhaust smoke. Small birds occasionally fly past. The scene adapts to the sidebar size: short views zoom in on the bottom-anchored street content and crop the empty upper sky so buildings and vehicles stay legible, while larger views keep the full panorama.

### 🐠 Aquarium

A pure Canvas2D fish tank featuring **6 cartoon fish** (one of each sprite type) swimming around with **animated wagging tails**, bubbles blown from each fish's mouth, a tiled background, and gentle shimmering caustics.

### 🌟 Stars

A pure Canvas2D animated starfield featuring **115 twinkling stars** (90 tiny background stars + 25 vivid five-pointed stars) that slowly drift upward, each with its own unique brightness pattern.

### 🕰️ Clock

A warm **lemon & coffee** Canvas2D analog clock set against a soft pink wall background. It features a cream dial with a thicker golden rim, brown serif numerals, tapered hour/minute hands, a slim tapered second hand, and a Seiko-style twin date window inside the dial showing the localized month + day (English by default, with a language dropdown in settings). A small icon-only clock button in the top-left corner opens a popover with the time spent working in VS Code in `HH:MM:SS` format since the session opened. The clock size can be tuned from the `CLOCK_SCALE` constant in `ClockScreen.ts`.

---

## 🖱️ How to Use

1. Open the **Explorer** view.
2. Locate the **Scene** panel at the bottom of the Explorer.
3. Enjoy the animation—it starts automatically.

You can also use the Command Palette (`Ctrl+Shift+P`), or click the **color-wheel icon** in the bottom status bar:

| Command | Description |
|---|---|
| **VS Code Scene: Start** | Opens the Explorer and displays the Scene panel |
| **VS Code Scene: Stop** | Closes the Explorer sidebar and hides the Scene |
| **VS Code Scene: Select Scene** | Opens a picker to switch the active scene (Stars, Sky Pilot, Aquarium, Street, Clock) |
| *(status-bar icon)* | Click the 🎨 color-wheel in the bottom bar for the same scene picker |

---

## ⚙️ Settings

This extension contributes the following settings:

| Setting | Description | Default |
|---|---|---|
| `vscode-scene.screen` | Select the scene to display (`stars`, `sky-pilot`, `aquarium`, `street`, or `clock`) | `sky-pilot` |
| `vscode-scene.enabled` | Whether the Scene view is shown in the Explorer | `true` |
| `vscode-scene.clockLanguage` | Language for the Clock scene's month and day (`en-US`, `fa-IR`, `ar-SA`, `de-DE`, `fr-FR`, `es-ES`, `tr-TR`, `ru-RU`, `hi-IN`, `ja-JP`, `zh-CN`) | `en-US` |

Change the active scene from **Settings → Extensions → Scene**. The animation updates instantly—no reload required.

---

## ⚡ Performance

All scenes are pure Canvas2D — no external rendering library. The webview bundle is tiny (~25 KB gzipped), animations pause when the view is hidden, and memory usage stays low.

Use the **VS Code Scene: Stop** command when you do not need the animation, especially on systems with limited resources.

---

## 🔒 Privacy

VS Code Scene does not collect personal data, track users, or send data to external services.

The webview runs under a strict **Content-Security-Policy** with per-view nonces, so only the extension's own scripts and styles can execute.

---

## ✅ Requirements

No additional dependencies or configuration are required.

---

## 🎨 Icon

The extension icon represents the available scenes — a peaceful night sky with stars and a small airplane, capturing the calm atmosphere of the animations.

---

## Credits

This extension uses assets from the following creators:

* **Game Assets & UI Elements:** Created by [Kenney](https://kenney.nl)
* **Graphics & Icons:** Designed by [Freepik](https://www.freepik.com)
* **Street Scene:** Vehicles and neighborhood streetscape created by [Vecteezy](https://www.vecteezy.com)

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

---

## 🔗 Links

- **Marketplace:** [mh-farzin.vscode-scene](https://marketplace.visualstudio.com/items?itemName=mh-farzin.vscode-scene)
- **Repository:** https://github.com/mhfarzin/vscode-scene
- **Issues & Feedback:** https://github.com/mhfarzin/vscode-scene/issues

---

If you enjoy the extension, a ⭐ on GitHub or a review on the Marketplace would mean a lot!

Enjoy your scenes! ✨
