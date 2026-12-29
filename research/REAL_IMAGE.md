# Deep field registration sanity check

> **Historical.** Stacking was removed from Night Arc on 2026-12-29 (issue #10), so `src/stack.js` is no longer on main. To repeat these commands, check out commit `05b7ce7`.

Lab round, source SHA-256 `54ffc2c18e3bdf982e2a4527050d7b269553a96174328ad3bd39ebac66b9d576` for `src/stack.js`. One real, galaxy-rich astronomical image. No phone, field trial, rival, catalogue match or second exposure. Cropping the **same** image twice preserves identical noise and gives a known integer shift. This only checks the preview's ability to recover that shift and preserve the reference.

## Data

Hubble eXtreme Deep Field, 1000 × 872 JPEG packaged in scikit-image 0.25.2. The wheel's `skimage/data/_fetchers.py` entry for `hubble_deep_field()` credits NASA, cites [HubbleSite release 2012-37](http://hubblesite.org/newscenter/archive/releases/2012/37/image/a/) and describes the photograph as public domain. This attribution comes from the package. No separate rights determination or verification of the original archive file. Credit to the Hubble XDF observing team. The processed composite and its crops stay outside the repository and the app. The script pins both archive and image by SHA-256.

## Result

Both frames accepted. Candidate counts 2,436 and 2,437. These include compact image features of unknown type and must never be interpreted as verified star counts. The second frame returned exactly **+7 px right, −5 px down**, matching the crop offset. No output bytes differed from the reference. Central patch variation stayed at 4.52652 display levels on both, as expected for two views of one photo. This check offers no evidence of noise reduction, pointing accuracy, sensitivity or recovery after a real slip.

Next repeat independently, then collect distinct exposures with a phone, record the pointing and exposure telemetry, and compare shifts against independently measured star positions. Do not promote parameters from this image.

## Repeat from repository root

Tested with Bash, curl, unzip, sha256sum, Python 3.12, Pillow 13.0.0 and Node 24. The wheel is read only as a ZIP archive. Expected decoded crop SHA-256 hashes, in order, are `aa2eb188de7fc4023ce3123e3183f820faff8881791919767e0c5580047cb890` and `0e1645b965f8d4537bfb380043bf0b488cdc8ef42728d16b1fe0050a284bf6e5`. JPEG decoder differences may change the bytes.

```bash
set -eu
repo="$PWD"
export lab="$(mktemp -d)"
cd "$lab"
curl -fSsL 'https://files.pythonhosted.org/packages/6b/b5/b75527c0f9532dd8a93e8e7cd8e62e547b9f207d4c11e24f0006e8646b36/scikit_image-0.25.2-cp312-cp312-manylinux_2_17_x86_64.manylinux2014_x86_64.whl' -o sample.whl
echo 'a17e17eb8562660cc0d31bb55643a4da996a81944b82c54805c91b3fe66f4824  sample.whl' | sha256sum -c -
unzip -p sample.whl skimage/data/hubble_deep_field.jpg > hdf.jpg
echo '3a19c5dd8a927a9334bb1229a6d63711b1c0c767fb27e2286e7c84a3e2c2f5f4  hdf.jpg' | sha256sum -c -
python3 - <<'PY'
from PIL import Image, __version__
print('Pillow', __version__)
im = Image.open('hdf.jpg').convert('RGBA')
assert im.size == (1000,872)
for i,(x,y) in enumerate([(20,20),(13,25)]):
    with open(f'crop{i}.rgba','wb') as f:
        f.write(im.crop((x,y,x+960,y+832)).tobytes())
PY
sha256sum crop*.rgba
cd "$repo"
sha256sum src/stack.js
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import {Stack} from './src/stack.js'
const input = i => new Uint8ClampedArray(readFileSync(process.env.lab + '/crop' + i + '.rgba'))
const stack = new Stack(960,832)
const ref = input(0)
const first = stack.add(ref)
const second = stack.add(input(1))
const pixels = stack.render()
const changed = pixels.reduce((n,v,i) => n + Number(v !== ref[i]), 0)
console.log({first,second,changed})
if (!first.used || !second.used || Math.hypot(second.dx - 7, second.dy + 5) > 0.1) {
  throw new Error('Failed crop registration')
}
JS
```
