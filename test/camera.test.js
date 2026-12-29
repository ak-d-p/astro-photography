import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../src/camera.js'

function device(t) {
  const current = {
    facingMode: 'environment', focusDistance: 2, focusMode: 'continuous',
    exposureTime: 500, exposureMode: 'continuous', iso: 160, zoom: 1
  }
  const capabilities = {
    exposureMode: ['manual', 'continuous'], focusMode: ['manual', 'continuous'],
    focusDistance: { min: 0, max: 5, step: 0.1 }, iso: { min: 100, max: 500, step: 10 },
    exposureTime: { min: 1, max: 5000 }, zoom: { min: 1, max: 4, step: 0.5 }
  }
  const track = {
    readyState: 'live', enabled: true,
    getCapabilities: () => capabilities,
    getSettings: () => ({ ...current }),
    applyConstraints: async ({ advanced }) => Object.assign(current, ...advanced),
    stop() { this.readyState = 'ended' }
  }
  const media = { getUserMedia: async options => {
    assert.equal(options.audio, false)
    assert.equal(options.video.facingMode.ideal, 'environment')
    return { getTracks: () => [track], getVideoTracks: () => [track] }
  } }
  const video = {
    readyState: 3, videoWidth: 1920, videoHeight: 1080, paused: true,
    async play() { this.paused = false },
    requestVideoFrameCallback(fn) { this.fresh = fn }
  }
  const canvas = {
    getContext: () => ({ drawImage: source => { canvas.drawn = source } }),
    toBlob: (done, type) => done(new Blob(['video'], { type }))
  }
  function install(target, name, value) {
    const original = Object.getOwnPropertyDescriptor(target, name)
    Object.defineProperty(target, name, { configurable: true, writable: true, value })
    t.after(() => original ? Object.defineProperty(target, name, original) : delete target[name])
  }
  install(navigator, 'mediaDevices', media)
  install(globalThis, 'document', { createElement: () => canvas })
  install(globalThis, 'ImageCapture', undefined)
  const camera = new Camera(video)
  return { track, current, capabilities, video, canvas, camera }
}

test('rear stream plays inline without audio and returns the untouched still', async t => {
  const { camera, video, track } = device(t)
  const photo = new Blob(['original'], { type: 'image/jpeg' })
  globalThis.ImageCapture = class {
    constructor(source) { assert.equal(source, track) }
    async takePhoto() { return photo }
  }
  await camera.start()
  assert.ok(video.playsInline && video.muted && !video.paused)
  assert.equal(camera.source, 'Still photo')
  assert.equal(await camera.photo(), photo)
  camera.stop()
  assert.equal(track.readyState, 'ended')
  assert.equal(video.srcObject, null)
  assert.deepEqual(camera.controls, [])
  await assert.rejects(camera.photo(), /interrupted/)
})

test('unsupported still waits for a new frame and reports fallback format', async t => {
  const { camera, video, canvas } = device(t)
  globalThis.ImageCapture = class {
    async takePhoto() { throw new DOMException('', 'NotSupportedError') }
  }
  await camera.start()
  const pending = camera.photo()
  await assert.rejects(camera.photo(), /current photo/)
  assert.equal(canvas.drawn, undefined)
  video.fresh()
  const photo = await pending
  assert.equal(canvas.drawn, video)
  assert.equal(canvas.width, 1920)
  assert.equal(canvas.height, 1080)
  assert.equal(photo.type, 'image/jpeg')
  assert.equal(camera.source, 'Video frame · JPEG')
  const next = camera.photo()
  camera.stop()
  await assert.rejects(next, /interrupted/)
})

test('a stopped, muted or ended stream cannot save stale pixels', async t => {
  const { camera, video, track, canvas } = device(t)
  await camera.start()
  track.muted = true
  await assert.rejects(camera.photo(), /interrupted/)
  track.muted = false
  const pending = camera.photo()
  track.readyState = 'ended'
  video.fresh()
  await assert.rejects(pending, /interrupted/)
  assert.equal(canvas.drawn, undefined)
})

test('stop during permission prompt closes the late stream', async t => {
  const { camera, track, video } = device(t)
  const pending = camera.start()
  camera.stop()
  await assert.rejects(pending, /interrupted/)
  assert.equal(track.readyState, 'ended')
  assert.equal(video.srcObject, null)
})

test('failed playback releases the stream', async t => {
  const { camera, track, video } = device(t)
  video.play = async () => { throw new Error('blocked') }
  await assert.rejects(camera.start(), /blocked/)
  assert.equal(track.readyState, 'ended')
  assert.equal(video.srcObject, null)
})

test('manual controls require capabilities and measured readback, and reset', async t => {
  const { camera, track, current, capabilities } = device(t)
  await camera.start()
  assert.deepEqual(camera.controls.map(c => c.key), ['focusDistance', 'exposureTime', 'iso', 'zoom'])
  await camera.set('exposureTime', 1000)
  await camera.set('iso', 320)
  await camera.set('focusDistance', 0)
  await camera.set('zoom', 2)
  assert.equal(current.focusMode, 'manual')
  assert.equal(current.exposureMode, 'manual')
  assert.equal(current.exposureTime, 1000)
  assert.equal(current.iso, 320)
  assert.equal(current.focusDistance, 0)
  await camera.auto()
  assert.equal(current.exposureMode, 'continuous')
  assert.equal(current.focusMode, 'continuous')
  assert.equal(current.zoom, 1)
  await assert.rejects(camera.set('zoom', 20), RangeError)
  await assert.rejects(camera.set('iso', NaN), RangeError)
  track.applyConstraints = async () => {}
  await assert.rejects(camera.set('iso', 400), /did not confirm/)
  capabilities.focusMode = ['continuous']
  capabilities.zoom.max = 1
  delete current.exposureTime
  assert.deepEqual(camera.controls.map(c => c.key), ['iso'])
  delete track.getCapabilities
  assert.deepEqual(camera.controls, [])
})

test('older playback counters skip dropped frames', async t => {
  const { camera, video, canvas } = device(t)
  delete video.requestVideoFrameCallback
  let samples = 0
  video.getVideoPlaybackQuality = () => {
    samples++
    return { totalVideoFrames: samples, droppedVideoFrames: samples === 1 ? 0 : 1 }
  }
  await camera.start()
  await camera.photo()
  assert.ok(samples >= 3)
  assert.equal(canvas.drawn, video)
})
