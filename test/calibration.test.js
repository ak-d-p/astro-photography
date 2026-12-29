import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectCalibration} from '../src/calibration.js'

function frame(first, second = first) {
  const rgba = new Uint8ClampedArray(4 * 100)
  for (let i = 0; i < 100; i++) {
    const value = i < 50 ? first : second
    rgba.set(Array.isArray(value) ? [...value, 255] : [value, value, value, 255], i * 4)
  }
  return rgba
}

test('dark screens for light leaks and black clipping', () => {
  const inspect = pixels => inspectCalibration(pixels, 10, 10, 'dark')
  assert.ok(inspect(frame(3, 6)).usable)
  assert.match(inspect(frame(0)).reason, /black/)
  const leak = frame(4)
  leak.fill(75, 0, 3)
  assert.match(inspect(leak).reason, /leaking/)
  assert.equal(inspect(frame(130)).usable, false)
})

test('flat screens for poor exposure, clipping and uneven light', () => {
  const inspect = pixels => inspectCalibration(pixels, 10, 10, 'flat')
  const pixels = frame(115, 140)
  const {mean, spread, usable} = inspect(pixels)
  assert.ok(usable)
  assert.ok(Math.abs(mean - 50) < 1e-9)
  assert.ok(Math.abs(spread - 1250 / 255) < 1e-9)
  assert.deepEqual(pixels, frame(115, 140))
  assert.match(inspect(frame(35)).reason, /dim/)
  assert.match(inspect(frame(235)).reason, /bright/)
  assert.match(inspect(frame([255, 98, 104])).reason, /channel/)
  assert.match(inspect(frame(50, 205)).reason, /variation/)
})

test('invalid calibration inputs', () => {
  assert.throws(() => inspectCalibration(frame(0), 9, 10, 'flat'))
  assert.throws(() => inspectCalibration(frame(0), 10, 10, 'light'))
  assert.throws(() => inspectCalibration(new Uint8ClampedArray(4), 1, 1, 'flat'))
})
