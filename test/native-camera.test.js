import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NativeCamera, recoverPhotos, testCamera, steps, formatExposure, pickCamera
} from '../src/native-camera.js'

// Simulated plugin. It proves the adapter's logic, not any phone's behaviour.
function device(t, info = {}) {
  const jpeg = new Uint8Array([255, 216, 1, 2])
  const native = {
    log: [], listeners: {}, applied: {}, photos: [],
    async addListener(name, fn) { this.listeners[name] = fn },
    async start() {
      this.log.push('start')
      return {
        camera: {
          raw: true, exposureNs: [1e5, 5e8], iso: [50, 3200], manualFocus: true,
          nearestFocusDioptres: 10, ...info
        },
        current: { exposureNs: 33333333, iso: 640, focusDioptres: 0.3 }
      }
    },
    async stop() { this.log.push('stop') },
    async configure(values) { this.applied = values },
    async capture({ note }) {
      const error = this.fail?.shift()
      if (error) throw error
      const name = 'p' + (this.photos.length + 1)
      const photo = {
        name, jpeg: 'file:///' + name, jpegBytes: jpeg.length, rawBytes: 24e6,
        details: { note, actual: { exposureNs: 5e8, iso: this.applied.iso ?? null } }
      }
      this.photos.push(photo)
      return photo
    },
    async pending() { return { photos: this.photos } },
    async commit({ name }) { this.log.push('commit ' + name) },
    async remove({ name }) { this.log.push('remove ' + name) },
    async capabilities() { return { chosen: '0' } }
  }
  const original = globalThis.fetch
  globalThis.fetch = async () => new Response(jpeg)
  t.after(() => { globalThis.fetch = original })
  const image = { removeAttribute() { delete this.src } }
  const messages = []
  const camera = new NativeCamera(image, m => messages.push(m), native)
  return { native, camera, image, messages }
}

test('photo returns the JPEG, the measured settings and the RAW link', async t => {
  const { camera, native, image } = device(t)
  await camera.start()
  native.listeners.preview({ jpeg: 'AAAA', current: { exposureNs: 1e7, iso: 100 } })
  assert.equal(image.src, 'data:image/jpeg;base64,AAAA')
  assert.equal(camera.source, 'RAW + JPEG')
  const blob = await camera.photo({ kind: 'light' })
  assert.equal(blob.type, 'image/jpeg')
  assert.equal(blob.size, 4)
  assert.deepEqual(camera.details, {
    nativeName: 'p1', actual: { exposureNs: 5e8, iso: null }, raw: { name: 'p1', bytes: 24e6 }
  })
  assert.ok(!native.log.includes('commit p1')) // Only after the web app stored the photo.
  await camera.saved()
  assert.ok(native.log.includes('commit p1'))
  camera.stop()
  assert.equal(image.src, undefined)
  await assert.rejects(camera.photo(), /interrupted/)
})

test('exposure and ISO become manual together and auto clears them', async t => {
  const { camera, native } = device(t)
  await camera.start()
  const exposure = () => camera.controls.find(c => c.key === 'exposureTime')
  assert.equal(exposure().max, 5000)
  await camera.set('exposureTime', 5000)
  assert.deepEqual(native.applied, { exposureNs: 5e8, iso: 640 })
  await camera.set('focusDistance', 0)
  assert.deepEqual(native.applied, { exposureNs: 5e8, iso: 640, focusDioptres: 0 })
  assert.equal(exposure().value, 5000)
  await assert.rejects(camera.set('exposureTime', 5001), RangeError)
  await assert.rejects(camera.set('iso', NaN), RangeError)
  native.configure = async () => { throw new Error('refused') }
  await assert.rejects(camera.set('iso', 100), /refused/)
  assert.equal(camera.manual.iso, 640)
  native.configure = async values => { native.applied = values }
  await camera.auto()
  assert.deepEqual(native.applied, {})
})

test('one dropped frame is retried, a second one or another error stops', async t => {
  const { camera, native } = device(t)
  await camera.start()
  const dropped = () => Object.assign(new Error('dropped'), { code: 'FRAME_DROPPED' })
  native.fail = [dropped()]
  await camera.photo()
  native.fail = [dropped(), dropped()]
  await assert.rejects(camera.photo(), /dropped/)
  native.fail = [Object.assign(new Error('Storage is full.'), { code: 'STORAGE_FULL' })]
  await assert.rejects(camera.photo(), /full/)
  assert.equal(native.photos.length, 1)
})

test('a truncated JPEG is refused and a lost camera reports once', async t => {
  const { camera, native, messages } = device(t)
  await camera.start()
  globalThis.fetch = async () => new Response(new Uint8Array(2))
  await assert.rejects(camera.photo(), /Cannot read the saved photo/)
  assert.equal(camera.details, null)
  native.listeners.lost({ message: 'gone' })
  native.listeners.lost({ message: 'gone' })
  assert.deepEqual(messages, ['gone'])
  assert.deepEqual(camera.controls, [])
})

test('stop during the permission prompt closes the late camera', async t => {
  const { camera, native } = device(t)
  let allow
  const start = native.start.bind(native)
  native.start = () => new Promise(resolve => { allow = () => resolve(start()) })
  const pending = camera.start()
  await new Promise(resolve => setTimeout(resolve))
  camera.stop()
  allow()
  await assert.rejects(pending, /interrupted/)
  assert.equal(native.log.at(-1), 'stop')
  assert.equal(camera.track, null)
})

test('recovery adds only photos that are missing and never twice', async t => {
  const { camera, native } = device(t)
  await camera.start()
  await camera.photo({ kind: 'light', target: 'Vega' })
  await camera.photo({ kind: 'dark' })
  const rows = [{ id: 7, meta: { nativeName: 'p1' } }]
  const added = []
  assert.equal(await recoverPhotos(rows, async (blob, meta) => added.push(meta), native), 1)
  assert.equal(added[0].kind, 'dark')
  assert.equal(added[0].raw.name, 'p2')
  assert.ok(added[0].recovered)
  assert.deepEqual(native.log.slice(-2), ['commit p1', 'commit p2'])
  const failing = recoverPhotos([], async () => { throw new Error('full') }, native)
  await assert.rejects(failing, /full/)
  assert.equal(native.log.filter(l => l.startsWith('commit')).length, 2)
})

test('camera test compares request and result, deletes its photos and restores settings', async t => {
  const { camera, native } = device(t)
  await camera.start()
  await camera.set('iso', 100)
  const rows = await testCamera(camera)
  assert.deepEqual(rows.map(r => r.requested.exposureNs), [1e8, 5e8])
  assert.equal(rows[0].actual.exposureNs, 5e8)
  assert.deepEqual(native.log.slice(-2), ['remove p1', 'remove p2'])
  assert.equal(native.applied.iso, 100)
})

test('steps stay in range and labels read as shutter speeds', () => {
  assert.deepEqual(steps([50, 100, 200, 400], 64, 300, 128), [64, 100, 128, 200, 300])
  assert.equal(formatExposure(1e9), '1 s')
  assert.equal(formatExposure(5e8), '0.5 s')
  assert.equal(formatExposure(1e9 / 60), '1/60 s')
  assert.equal(formatExposure(30e9), '30 s')
})

test('without the Android plugin the browser camera is used', async () => {
  const video = {}
  const camera = await pickCamera({ video, image: {} })
  assert.equal(camera.view, video)
  assert.equal(camera.constructor.name, 'Camera')
})
