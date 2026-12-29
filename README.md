# Night Arc

Offline observing and capture experiment for Android and iPhone. Start with [HANDOFF](HANDOFF.md), [design reference](DESIGN.md) and [field protocol](bench/README.md). No field performance claims. Experimental features await independent field replication.

Node 22.12+ and Python 3.12 with NumPy 2.3.5. Run `npm ci` and `npm test` from this directory. For the cloud sandbox use `export npm_config_cache=/workspace/scratch/npm` before installing.

Run `npm run dev` for the local instrument. Browser camera, location and motion require localhost or HTTPS and permissions. Manual coordinates work without location access. The initial chart uses Greenwich as a clearly labeled reference. Open the upper-right menu to import JPEG, PNG or WebP files or return to a saved session. Captures and imports share one session. Download originals before clearing data.

`npm run build` includes benchmark and unit tests. `npm run check` also serves the production build and tests synthetic import and simulated camera flows with Playwright. Install Chromium with `npx playwright install chromium` or set `CHROMIUM_PATH=/usr/bin/chromium` for this machine. Synthetic test files never ship in the app.

## Android debug build

Use JDK 21, Android SDK platform 35 and build tools 34.0.0 and 35.0.0. Set JAVA_HOME and ANDROID_HOME, then run from the repo root

```sh
npm run sync
cd android
./gradlew --max-workers=3 :app:testDebugUnitTest :app:assembleDebug
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify app/build/outputs/apk/debug/app-debug.apk
```

The Android JVM test compares the bundle with dist. Use an up-to-date Android System WebView with module workers, OffscreenCanvas and IndexedDB. Native hardware tests require a physical device. No store signing keys in the repo.

## Field use

Session log exports are local JSON. Treat timing, orientations, original EXIF and location as private. Native export opens the platform share sheet only after the user asks. Browser storage can be evicted. No per-frame crash guarantee. See [field status](bench/TARGETS.md) and [known limits](HANDOFF.md).

The iPhone packaging work is on `wip/ios-device-build` pending Xcode and handset testing. Use that branch's build instructions.

## iPhone validation branch

Run `npm ci`, `npm run sync` and `python3 tools/check_ios.py` on macOS. Use Xcode 16+ with iOS 17+ to provide modern browser APIs. Resolve Swift packages, select an authorized signing team locally, build App and test on a physical phone. Static checks only ran in Linux. A suggested unsigned simulator build from the project root is

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

To regenerate the native artwork from the header SVG on this branch run `node tools/icons.mjs` with Playwright Chromium installed. Never commit local signing, user state or device data.
