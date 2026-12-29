# Night Arc · handoff

Read this and DESIGN.md first. Build an offline Android and iPhone instrument that helps a person earn a real astrophoto with an improvised support. The observer chooses a target, scouts the sky, builds a rest, aligns on a star, focuses, reviews measured risks and launches by timer or voice. The instrument should adapt to shake, save each original, show real stacking and rejections, support stop/add/exclude and slip recovery, teach optional dark/flat capture and reveal single versus stack. Handheld is for bright targets. Protect night vision, allow overrides, invent no data or pixels. No accounts or uploads.

Benchmark first. See bench/README.md for acceptance criteria and research/LOG.md for roles and evidence rules. Run python3 -m unittest discover -s bench from repo root with Python 3 and NumPy. Nine synthetic tests passed including paired image measurement (bench/PHOTOMETRY.md). ALL phone, real sky, rival and beginner targets not tested. No app yet. Next build the local mission instrument and capture pipeline. Keep unfinished work on named branches, test and push working checkpoints to main with this file updated. No usage meter available. Never commit credentials, personal data or field originals.

## Local storage checkpoint
See README for toolchain. Capacitor 7, Vite and plain ES modules to share an offline instrument with both mobile shells. IndexedDB commits original and metadata atomically and requests strict durability. One session, never overwrite. No crash guarantee. Storage unit tests include 250 tiny records. Scout sources and unverified leads in research/SCOUT.md. Bench noise prefixes now require explicitly accepted frames. Next integrate camera, sky and stack.

## Sky checkpoint
src/sky.js rotates 5,044 J2000 stars and constellation lines into the local sky and computes topocentric planet positions offline. Data attribution in public/credits.txt. No proper motion, terrain or atmospheric refraction correction. Rear camera normal and angular distances are mathematical estimates. Two geometry tests pass including equinox and Polaris. No sensor precision claim. Next wire chart and mission UI.

## Acquisition and stacking modules
npm test passed (9 Python and 20 Node tests). Camera tests use mocks. src/camera.js reads track capabilities and verifies changes. ImageCapture where available, fresh JPEG video frame otherwise. Browser request metadata cannot prove integration time. Stack is an experimental translated, bilinear, linear-light sRGB preview with rejection and fixed patch display noise. Candidate peaks are not verified stars. Rotation, real blur, raw sensor calibration, timing, long exposure and completeness need device work. Next integrate in worker and field screens.

## Preview checkpoint
9 Python and 25 Node tests pass. Independent synthetic measurements and counterexamples in research/STACK_REVIEW.md. Session worker replays IndexedDB in order, computes up to 720 px previews and screens optional dark and flat samples without applying them. No real-photo verification. Next connect the navigator and camera UI.
