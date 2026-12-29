# Night Arc

Offline observing and capture experiment for Android and iPhone. Start with [HANDOFF](HANDOFF.md), [design reference](DESIGN.md) and [field protocol](bench/README.md). No field performance claims. Experimental features await independent field replication.

Node 22.12+ and Python 3.12 with NumPy 2.3.5. Run `npm ci` and `npm test` from this directory. For the cloud sandbox use `export npm_config_cache=/workspace/scratch/npm` before installing.

Run `npm run dev` for the local instrument. Browser camera, location and motion require localhost or HTTPS and permissions. Manual coordinates work without location access. The initial chart uses Greenwich as a clearly labeled reference. Open the upper-right menu to import JPEG, PNG or WebP files or return to a saved session. Captures and imports share one session. Download originals before clearing data.

`npm run build` includes benchmark and unit tests. `npm run check` also serves the production build and tests synthetic import and simulated camera flows with Playwright. Install Chromium with `npx playwright install chromium` or set `CHROMIUM_PATH=/usr/bin/chromium` for this machine. Synthetic test files never ship in the app.
