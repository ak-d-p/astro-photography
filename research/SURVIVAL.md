# Do saved photos survive an interruption?

**Claim:** with a simulated camera in desktop Chromium, no original that the app had shown as saved was lost or changed by a page reload, a killed browser or full storage.

- **Source:** `e2e/survival.spec.js`. Run `npm run build`, then `npx playwright test survival`.
- **Data:** synthetic. Each photo is a simulated camera image plus 4 MiB of random bytes, so that a save takes about as long as a phone-sized file.
- **Environment:** Chrome for Testing 159 on Linux.
- **Repeated independently:** not repeated.
- **What would disprove it:** a numbered button appears for a photo, and after a restart its original is missing or has a different SHA-256 hash.

The test records the hash of each photo when the camera delivers it, and the number of each photo when the app shows it. Both records stay outside the browser. The check reads IndexedDB directly, not through the app's storage code.

| Interruption | Result |
| --- | --- |
| Reload during capture | Every photo shown as saved was present and unchanged |
| `SIGKILL` of the browser process, 4 times in one session: when a photo is shown as saved, and 0, 10 and 40 ms after the camera delivers one | Every photo shown as saved was present and unchanged. No partial photo and no metadata without a photo |
| Storage limit reached during capture | Capture stopped. Earlier photos were unchanged, also after a reload. The refused photo left nothing behind. Capture continued after the limit was removed |

## What failed

When storage was full, the app showed "Stopped after 3 saved." without a reason, because Chromium gives this error an empty message. The app now says "Storage is full. Export your originals, then free some space."

## What can still be lost

- The photo in progress. A photo that the camera delivered but that has no number yet can be lost.
- All photos, if the system deletes the app's storage. The app asks for persistent storage before the first capture and shows "Storage not protected" when the system refuses. No test shows yet whether the Android WebView grants the request. See issue #11.

## Cases that need a real phone

A killed process does not test power loss, because the operating system still finishes its writes. A simulated limit does not test a disk that is really full.

- [ ] Battery runs out, or the phone is forced to restart, during capture
- [ ] Incoming call, alarm, or another app that takes the camera
- [ ] Screen lock, home button and app switch during capture
- [ ] Android or iOS ends the app in the background to free memory
- [ ] The app is swiped away or force stopped during capture
- [ ] Phone storage is really full, also when other apps fill it
- [ ] The Go / no-go step shows or does not show "Storage not protected". No warning means that the system granted protection
- [ ] The system deletes app storage when space is low
- [ ] App update and system WebView update between capture and export
- [ ] A long session with real full-size photos
- [ ] All of the above on iPhone, because WebKit was not tested
