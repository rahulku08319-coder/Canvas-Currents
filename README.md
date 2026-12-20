<div align="center">

<br />

# ⛵ CANVAS CURRENTS

### *60-Level Watercolor River Tactics • Sumi-e Brush Stamps • Origami Fleet Folding*

[![Play Live](https://img.shields.io/badge/▶%20PLAY%20LIVE-GitHub%20Pages-2d7e92?style=for-the-badge)](https://rahulku08319-coder.github.io/Canvas-Currents/)
[![YouTube Playables](https://img.shields.io/badge/YouTube%20Playables-SDK%20v1-ff0000?style=for-the-badge&logo=youtube&logoColor=white)](https://developers.google.com/youtube/gaming/playables)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.186.1-16263f?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)

<p>
  Paint living ink walls across a 3D watercolor river valley to steer origami fleets and floating water lilies safely into East and West Harbors.<br />
  Master shifting tides, stamp ancient sumi-e crests on the water, fold vessels into swift Paper Planes or Shields, and brave the Colossal Origami Kraken.
</p>

[🎮 **Play on GitHub Pages**](https://rahulku08319-coder.github.io/Canvas-Currents/) •
[✨ **Features**](#-features) •
[🕹️ **Controls**](#-controls) •
[📺 **YouTube Playables SDK**](#-youtube-playables-sdk-v1) •
[🛠️ **Build & Run**](#-build--local-development)

</div>

---

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🖌️ Living Ink Walls &amp; 60-Level Campaign</h3>
      <ul>
        <li>Draw fluid, solid ink barriers across the river to deflect <strong>Origami Skiffs</strong>, <strong>Folded Sloops</strong>, and heavy <strong>Galleons</strong> into East &amp; West Harbors.</li>
        <li>Journey through <strong>6 Chapters (60 Levels)</strong>: <em>Inkwell Springs</em>, <em>Lotus Rapids</em>, <em>Kraken's Bend</em>, <em>Typhoon Delta</em>, <em>Sunken Archipelago</em>, and <em>Origami Maelstrom</em>.</li>
        <li>Split convoys cleanly across both harbors for <strong>Convoy Split</strong> score &amp; token bonuses.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🌊 Dynamic Tides, Storms &amp; Mythic Creatures</h3>
      <ul>
        <li>Read the tidal compass as currents shift between <strong>Ebb Surge</strong>, <strong>West Drift</strong>, <strong>Tidal Reversal</strong>, and <strong>East Drift</strong>.</li>
        <li>Brace for <strong>Tempest Storms</strong>, <strong>Sakura Petal Gales</strong> (with adjustable 0%–200% intensity), <strong>Drifting Lotus Mines</strong>, and sweeping <strong>Origami Kraken</strong> tentacles.</li>
        <li>Seek aid from the friendly <strong>Origami Swan</strong>, glowing <strong>Paper Lanterns</strong>, <strong>Riverbank Shrines</strong>, and the majestic <strong>Origami Dragon</strong>.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🦢 Origami Folding &amp; Sumi-e Stamps</h3>
      <ul>
        <li><strong>Paper Plane (<code>1</code>):</strong> Fold any vessel into a high-speed glider that soars over rocks and rapids.</li>
        <li><strong>Shielded Vessel (<code>2</code>):</strong> Reinforce hulls to shrug off lotus blasts, whirlpools, and tentacle strikes.</li>
        <li><strong>Sumi-e Calligraphy Stamps:</strong> Place <strong>Wind (<code>風</code> / <code>3</code>)</strong>, <strong>Tortoise Ward (<code>亀</code> / <code>4</code>)</strong>, and <strong>Lotus (<code>蓮</code> / <code>5</code>)</strong> crests directly onto the river.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🎨 Archival Paper Art &amp; Fleet Skins</h3>
      <ul>
        <li>Custom 3D post-processing pipeline with edge-aware anti-aliasing, Contrast-Adaptive Sharpening, bloom, and kozo paper rim shaders.</li>
        <li>Unlock <strong>10 Paper Boat Skins</strong> — 5 milestone skins plus 5 rare iridescent/metallic skins earned by guiding floating <strong>Water Lilies</strong> into harbors.</li>
        <li>Spatial Web Audio soundtrack &amp; procedural river, whirlpool, tempest, and koto chime synthesis.</li>
      </ul>
    </td>
  </tr>
</table>

---

## 🕹️ Controls

| Action | Desktop (Mouse / Keyboard) | Mobile / Touch |
| :--- | :--- | :--- |
| **Draw Ink Wall** | Click &amp; drag across the river | Touch &amp; drag across the river |
| **Collect Ink Token** | Click floating `✦` tokens | Tap floating `✦` tokens |
| **Fold Plane / Shield** | `1` / `2`, then click a boat | Tap `✈ Plane` / `◈ Shield`, then tap a boat |
| **Sumi-e Stamps** | `3` / `4` / `5`, then click the water | Tap `風` / `亀` / `蓮` stamp, then tap water |
| **Cancel Armed Tool** | `Esc` or click off-river | Tap active button again |
| **Pause / Settings / Atlas** | Top-right HUD buttons | Top-right HUD buttons |

---

## 📺 YouTube Playables SDK v1

This project is fully integrated with the **YouTube Playables SDK (`https://www.youtube.com/game_api/v1`)** and compiled as a **CSP-compliant, self-contained bundle** with zero external CDN runtime dependencies.

<details>
<summary><strong>Implemented SDK APIs &amp; Certification Checklist</strong></summary>

| Category | SDK API | Implementation |
| :--- | :--- | :--- |
| **Bootstrap** | `<script src="https://www.youtube.com/game_api/v1">` | Loaded first in `index.html` `<head>` before any game script. |
| **Type Safety** | `ytgame` TypeScript declarations | Full `v1` declarations in `src/ytgame.d.ts` and safe wrapper in `src/ytPlayables.ts`. |
| **Lifecycle** | `ytgame.game.firstFrameReady()` | Called immediately after the first WebGL frame renders in `CanvasCurrentsGame.startLoop()`. |
| **Lifecycle** | `ytgame.game.gameReady()` | Called once storage, locale, textures, 3D models, and UI finish initializing (strictly after `firstFrameReady()`). |
| **Environment** | `ytgame.IN_PLAYABLES_ENV` | Forks persistence cleanly between YouTube cloud save and local fallback (`src/platform.ts`). |
| **Cloud Save** | `ytgame.game.loadData()` / `saveData()` | Enforces well-formed UTF-16 (`ensureWellFormedUtf16`) and the `<= 3 MiB` payload limit. |
| **Audio Sync** | `isAudioEnabled()` &amp; `onAudioEnabledChange()` | Syncs Web Audio master gain, BGM, and spatial SFX buses in `src/audio.ts`. |
| **System Events** | `onPause()` &amp; `onResume()` | Pauses simulation, cancels active ink strokes, suspends `AudioContext`, resets `THREE.Timer`, and flushes save state. |
| **Locale** | `ytgame.system.getLanguage()` | Applies BCP-47 UI localization via `src/i18n.ts` and sets `document.documentElement.lang` (never stored in cloud save). |
| **Engagement** | `ytgame.engagement.sendScore()` | Submits integer voyage scores on Level Complete, Game Over, and 2× Rewarded Score bonuses. |
| **Engagement** | `ytgame.engagement.openYTContent()` | Wrapped in `src/ytPlayables.ts` for `VIDEO` and `PLAYABLE` content. |
| **Health** | `logError()` &amp; `logWarning()` | Rate-limited reporting wired to global `error` / `unhandledrejection` hooks, WebGL context loss, and SDK fallbacks. |
| **Monetization** | `requestInterstitialAd()` | Requested at level transitions/retries with a 60s cooldown while audio and simulation are paused. |
| **Monetization** | `requestRewardedAd(rewardId)` | Opt-in **Second Wind (+2 Lives)** (`canvas-currents-second-wind-v1`) on Game Over and **2× Score** (`canvas-currents-double-score-v1`) on Level Complete. |

</details>

---

## 📁 Project Structure

```text
Canvas_Currents/
├── index.html                 # Root entry (YouTube Playables SDK v1 + archival paper HUD)
├── dist/
│   └── bundle.js              # Self-contained esbuild bundle (Three.js + eventemitter3 + game)
├── src/
│   ├── main.ts                # Bootstrap & YouTube Playables lifecycle wiring
│   ├── ytgame.d.ts            # YouTube Playables SDK v1 TypeScript declarations
│   ├── ytPlayables.ts         # Safe ytgame SDK wrapper, UTF-16/3 MiB checks, ads & health
│   ├── i18n.ts                # BCP-47 localization driven by ytgame.system.getLanguage()
│   ├── platform.ts            # PersistentSave with Playables cloud save + local fallback
│   ├── audio.ts               # Web Audio engine with system audio sync & pause suspension
│   ├── game.ts                # Core 3D river tactics simulation, post-processing & ad flows
│   ├── ui.ts                  # HUD, 60-level River Atlas, skins, pause & overlay controllers
│   ├── world.ts               # 3D watercolor river valley, GLB loader & shaders
│   ├── levels.ts              # 6 chapters & 60 progressive level configurations
│   ├── river.ts               # River SDF, currents, rocks, whirlpools & harbors
│   ├── kraken.ts              # Colossal Origami Kraken multi-phase boss event
│   ├── dragon.ts              # Majestic Origami Dragon bonus event
│   ├── swan.ts                # Friendly Origami Swan companion
│   ├── driftingLotus.ts       # Drifting paper lotus mine hazards
│   ├── lanternFloats.ts       # Glowing paper lantern floats
│   ├── waterLilies.ts         # Collectible floating water lilies
│   ├── shrines.ts             # Riverbank paper shrines
│   ├── stamps.ts              # Sumi-e calligraphy water stamps
│   ├── particles.ts           # Watercolor splash, sakura petal & ink particle systems
│   ├── textures.ts            # Procedural kozo paper textures & origami rim shader
│   └── types.ts               # Shared game state, skin & stamp definitions
├── assets/
│   ├── audio/                 # BGM & spatial river/origami SFX
│   ├── fonts/                 # Local Spectral Regular & Bold fonts
│   ├── models/                # Origami boats, kraken, tentacles, lotus & harbor GLBs
│   └── textures/              # Watercolor river & origami paper normal/roughness maps
├── package.json
├── tsconfig.json
└── LICENSES.txt
```

---

## 🛠️ Build & Local Development

```bash
# Install dependencies
npm install

# Type-check TypeScript
npm run typecheck

# Rebuild self-contained Playables bundle (dist/bundle.js)
npm run build
```

Serve the repository root with any static HTTP server (required for `fetch` of local audio/GLB/texture assets):

```bash
npx serve .
```

> **Note:** When served locally outside YouTube, `ytgame` runs as a no-op and saves fall back to `localStorage`. To validate full SDK certification behavior and CSP compliance, upload the build to the [YouTube Playables Test Suite](https://developers.google.com/youtube/gaming/playables/test_suite).

---

<div align="center">
  <sub>Built with Three.js &amp; Web Audio • Ready for YouTube Playables &amp; GitHub Pages</sub>
</div>
