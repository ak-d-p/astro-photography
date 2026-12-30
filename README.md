<p align="center">
  <img src="docs/images/milky-way-la-palma.webp" alt="The Milky Way arches over a sea of clouds and dark ridges on La Palma" width="100%">
</p>
<p align="center">
  <sub>
    <a href="https://doi.org/10.5281/zenodo.7422867">Milky Way Arch over La Palma</a> by Amirreza Kamkar / IAU OAE,
    <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, resized. Not taken with Night Arc.
  </sub>
</p>

<h1 align="center">Night Arc</h1>

<p align="center">
  <strong>An offline field camera for the night sky, on the phone you already have.</strong><br>
  Choose a target, brace the phone, take many short photos and keep every original.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-experimental%20v0.1-f2a446" alt="Status: experimental v0.1">
  <img src="https://img.shields.io/badge/platform-web%20%7C%20Android-272a2c" alt="Platforms: web and Android">
  <img src="https://img.shields.io/badge/license-MIT-272a2c" alt="License: MIT">
</p>

> [!IMPORTANT]
> Night Arc is an experiment. Its tests use synthetic images and a simulated camera. No session on a real phone under a real sky has been recorded yet, so the project makes no claims about image quality. The [acceptance ledger](bench/TARGETS.md) lists every target that is still untested.

## A look inside

<p align="center">
  <img src="docs/images/sky-chart.webp" alt="Sky chart with the Galactic Centre selected, its altitude and its azimuth" width="31%">
  <img src="docs/images/targets.webp" alt="List of targets with their altitude above the horizon" width="31%">
  <img src="docs/images/red-mode.webp" alt="The scouting step in dim red night mode" width="31%">
</p>
<p align="center"><sub>Sky chart, target list and red night mode</sub></p>

## What it does

- **Shows your sky offline.** The chart draws 5,044 stars, the planets, the Moon and selected deep sky objects for your site and time.
- **Works without a tripod.** Rest the phone on a bag, a stone or a wall. The app reads the motion sensors and shows how much the phone shakes.
- **Takes the photos for you.** Set a timer and a plan of 10, 20, 75 or 250 photos. If the sensors detect that the phone slipped, capture pauses.
- **Checks while you wait.** The screen shows the latest photo and counts its star candidates. Only synthetic images have tested this count, so do not rely on it to judge a photo.
- **Leaves stacking to a stacking app.** Night Arc captures. One button saves all originals into `lights`, `darks` and `flats` folders for your stacking app.
- **Saves RAW on Android.** If the phone allows it, the Android app sets exposure time, ISO and focus, saves a RAW (DNG) file with each JPEG, and records the settings that the camera really used. No real phone has tested this yet.
- **Keeps your originals.** Every photo is saved on the device before processing. There is no account and no automatic upload.
- **Invents nothing.** The app uses no generative fill. The preview is your latest photo, only made smaller.

## Nine steps from target to picture

| | Step | What you do |
| --- | --- | --- |
| 1 | **Target** | Pick a star, planet or deep sky object |
| 2 | **Scout** | Find its direction and height in the sky |
| 3 | **Support** | Wedge the phone and compare the shake |
| 4 | **Align** | Centre a known star to correct the heading |
| 5 | **Focus** | Make a bright star as small as possible |
| 6 | **Go / no-go** | Review the plan and start the timer |
| 7 | **Capture** | Let go while the photos arrive |
| 8 | **Calibrate** | Save dark and flat samples |
| 9 | **Review** | Look at each photo and save the originals |

## Try it

You need Node 22.12 or later. The tests also need Python 3.12 with NumPy 2.3.5.

```sh
npm ci
npm run dev
```

Open the address that Vite prints. The camera, location and motion sensors work only on `localhost` or over HTTPS, and the browser asks for permission first. You can also type coordinates by hand. Until you set a site, the chart uses Greenwich as a labeled reference.

No clear sky tonight? Open the menu at the upper right and import JPEG, PNG or WebP photos. The same menu returns you to a saved session.

## Build for Android

Use JDK 21, Android SDK platform 35 and build tools 34.0.0 and 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME`, then run these commands from the repo root:

```sh
npm run sync
cd android
./gradlew --max-workers=3 :app:testDebugUnitTest :app:assembleDebug
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify app/build/outputs/apk/debug/app-debug.apk
```

To make a release, change `versionCode` and `versionName` in `android/app/build.gradle` and merge to main. A GitHub workflow then builds the optimized APK, tests it on an emulator and makes a draft release with the unsigned APK. Sign that file with the release key, replace it in the draft, and publish:

```sh
apksigner sign --ks <keystore> --out night-arc-<version>.apk night-arc-<version>-unsigned.apk
```

Always use the same key. Android refuses an update with a different key, and an uninstall deletes the photos in the app. Never put the key in this repo.

The phone needs an up-to-date Android System WebView with module workers, OffscreenCanvas and IndexedDB. The Android JVM test compares the bundle with `dist`. A GitHub workflow runs the camera code on an emulator with a simulated RAW camera. Tests of real camera hardware need a physical phone. The repo contains no store signing keys.

The iPhone project is on the branch `wip/ios-device-build` until it passes Xcode and handset tests. Use the build instructions on that branch.

## Test

| Command | What it runs |
| --- | --- |
| `npm test` | Benchmark tests in Python and unit tests in Node |
| `npm run build` | `npm test`, then the production build |
| `npm run check` | `npm run build`, then the Playwright tests with synthetic imports and a simulated camera |

Install the browser for Playwright with `npx playwright install chromium`, or set `CHROMIUM_PATH` to an existing Chromium, for example `CHROMIUM_PATH=/usr/bin/chromium`. In the cloud sandbox, run `export npm_config_cache=/workspace/scratch/npm` before you install packages. Synthetic test files never ship in the app.

## Know the limits

- The preview is at most 720 pixels on its longest side. Saved originals keep their full size.
- **Save all originals** writes to `Documents/Night Arc` on Android, or to a folder you choose in Chrome and Edge. Other browsers download one ZIP file of up to 4 GB, which you unzip before stacking. The copies need as much free space as the session. Nobody has tested this on a real phone yet.
- Star candidates are bright points. The app does not check them against a star catalogue.
- Dark and flat samples are saved but not applied.
- A RAW file is about 25 MB for a 12-megapixel camera, so 75 photos need about 2 GB.
- A browser can delete its stored data, and a crash can lose a photo. **Download your originals before you clear a session.**
- Session logs contain timing and phone orientation, and originals can contain location in their EXIF data. Treat both as private.
- On Android, saving one original opens the share sheet. **Save all originals** does not. Its copies stay in Documents when you delete the session.

[HANDOFF.md](HANDOFF.md) has the full list of open problems.

## Find your way around

| Path | Contents |
| --- | --- |
| [`src/`](src) | The app: plain ES modules, built with Vite |
| [`android/`](android) | The Android project, built with Capacitor |
| [`bench/`](bench/README.md) | Field protocol, scoring tools and acceptance targets |
| [`research/`](research/LOG.md) | Research log, including failed attempts |
| [`test/`](test), [`e2e/`](e2e) | Unit tests and browser tests |
| [`HANDOFF.md`](HANDOFF.md) | Current state, architecture and next steps |
| [`DESIGN.md`](DESIGN.md) | Design reference from a sister project |

## Contribute

Read [HANDOFF.md](HANDOFF.md) first, because it names the next action. AI agents must also read [AGENTS.md](AGENTS.md). The most useful contribution now is a test on a real phone, following the [field protocol](bench/README.md). Keep photos, coordinates and device IDs out of Git.

## License and credits

The Night Arc code uses the [MIT License](LICENSE). Other material keeps its own terms:

- **Header photo:** Amirreza Kamkar / IAU OAE, CC BY 4.0. See the [image credits](docs/images/CREDITS.md).
- **Star data:** adapted from [d3-celestial](https://github.com/ofrohn/d3-celestial) by Olaf Frohn.
- **Sky positions:** [Astronomy Engine](https://github.com/cosinekitty/astronomy) by Don Cross.
- **Native app shell:** [Capacitor](https://capacitorjs.com).

The [full notices](public/credits.txt) ship with the app.
