# Capture round 1 · what limits a phone night sky photo

2026-12-29. Three desk researchers (rival apps, camera access, papers and data), two lab agents who worked separately, and a lead who checked the claims below. **No phone was used.** Lab data is synthetic. Nothing here is a production claim.

This round is issue #22. Stacking left Night Arc during this round (issue #10), so the results about the old 720 px stack are only summarised.

## Findings

Findings 2, 3, 4 and 6 are hypotheses about photo quality. They stay hypotheses until independent tests on real phones repeat them. Agreement between simulators does not count as such a test.

| # | Claim | How tested | Repeated | What would disprove it |
| --- | --- | --- | --- | --- |
| 1 | On Android web, setting exposure or ISO by hand probably always ends in an error in `src/camera.js`. Chromium turns `manual` into auto-exposure OFF, then reports OFF back as `none`. `apply()` expects `manual` and throws. | Code reading, Chromium main: [VideoCaptureCamera2.java](https://github.com/chromium/chromium/blob/main/media/capture/video/android/java/src/org/chromium/media/VideoCaptureCamera2.java), [video_capture_device_android.cc](https://github.com/chromium/chromium/blob/main/media/capture/video/android/video_capture_device_android.cc) | Lead reread the same code. Not run on a phone | A WebView that reports `manual` after the request |
| 2 | In the same file, manual focus is stored in metres and then overwritten in dioptres. Hypothesis: every second photo is out of focus on a phone. The web focus limit is the hyperfocal distance, not infinity. | Code reading | Lead reread the unit mix-up. Not run | Two manual-focus photos in a row with equal star size on a phone |
| 3 | Model only, for equal wall time and a 26 mm equivalent lens without tracking. The score is modelled signal-to-noise ratio (SNR) of a faint star. In 19 of 24 input combinations it peaks at 4 to 10 s per photo. Exceptions: 2 s for a bright sky (20 e-/s), 1 e- read noise and no gap; 16 s for a dark sky (2 e-/s) with 8 e- read noise, and with 4 e- read noise and 2 s gaps. In all five exceptions, some length from 4 to 10 s keeps at least 91% of the peak. At an assumed 2 e- read noise and no gap, 1/30 s reaches 16% of the peak for the dark sky and 40% for the bright sky. | Two separate simulators plus `python3 research/sub_exposure.py` | Two lab agents and the lead at 2 e- read noise. Codex reran the 24 combinations. Synthetic only | Measured read noise, sky and gaps outside these inputs, or real photos that disagree |
| 4 | Model only: if a phone stops at 0.5 s, gaps between photos matter most. Dark sky, 2 e- read noise, both values against the same reference, the best SNR with no gap: 54% with no gap and 24% with 2 s gaps. So the gap alone cuts the SNR at 0.5 s to 45%. | `sub_exposure.py`, last lines | Codex reran the 45% | Measured gaps and noise on such a phone |
| 5 | The limit for other apps varies by phone maker. Open Camera's developer calls 0.5 s [Samsung's limit](https://www.sourceforge.net/p/opencamera/discussion/general/thread/215b71d5d4). Pixels and others are reported at many seconds. | Developer statements and lists | Not repeated | A capability probe on each phone |
| 6 | Model only: crushed shadows can remove faint starlight, and more photos do not bring it back. For a dark sky, 4 s photos and white at 6000 e-, a crush of 8 codes keeps 5% and 10 codes keep about 0%. The loss depends strongly on the inputs: the same 10 codes keep 76% under a bright sky, and 66% under the dark sky with white at 1500 e-. 8-bit rounding alone costs about 1%. Whether phone JPEGs crush shadows is unknown. | `python3 research/black_clip.py`, plus two separate simulators that are not in the repo | The lab runs kept 9% at 8 codes and 1% at 10 codes with other star brightnesses. Not repeated by a second person | RAW and JPEG pairs from a phone with equal faint-star signal |
| 7 | "No tripod plus live stack" already exists: [DeepSkyCamera Pro](https://play.google.com/store/apps/details?id=de.seebi.deepskycamera.pro&hl=en_US), [AstroShader](https://apps.apple.com/us/app/astroshader/id6444631986). Guidance, slip handling, saved originals and open code in one app was not found. | Store and developer pages, not installed | Not repeated | One app that has all of these |

## What failed

- Prediction "1/30 s loses at least a factor of 3" failed for a suburb with no gaps (2.5).
- Old stack: with sharp stars it accepted almost no frames, because default `drawImage` smoothing skipped most pixels and `size < 0.22` rejected one-pixel stars. **`src/worker.js` and `src/stars.js` still use both to count star candidates**, so the count can be far too low on a sharp photo. Measured in desktop Chrome on synthetic stars.
- Starck and Nocturne were not checked again. Samsung's total astro time: sources conflict.
- Not found: shake of a braced phone over 1 to 10 s, stabiliser drift, heat, and exposure limits of the newest iPhones.

## Real data for the next round

[MobilTelesco v2](https://zenodo.org/records/16993328), CC BY 4.0: 48 runs, 2,378 RAW photos, one phone (realme 12+ 5G), mostly 20 or 30 s. Its files contain GPS tags, so do not copy them into Git. The dark frames checked (4 of 36 runs) are 1/400 or 1/1000 s against 30 s lights, so they are not matched darks. No phone set with matched darks and flats was found.

## Next test

On one real phone: read the exposure, ISO and focus ranges, then take RAW photos at 0.5, 4 and 10 s, each at two ISO values. Skip lengths that the phone does not allow. Then cover the lens and take 20 photos at 4 s and the higher ISO. If you have no 4 s sky photos at that ISO, use the longest exposure below 4 s that you actually captured at the higher ISO. If there is none, skip the covered photos and record why. Log which set you matched and any length that the phone refused. Record requested and actual exposure, gaps and gyro data. This is a first check of findings 3 to 6. An independent repeat must follow.
