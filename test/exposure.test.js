import test from 'node:test'
import assert from 'node:assert/strict'
import { motionLimit } from '../src/exposure.js'
const control = { key: 'exposureTime', value: 10000, min: 10, step: 10 }
test('never lengthen, round down to the supported step and handle zero motion', () => {
  assert.equal(motionLimit(control, 0.1, 36), 1000)
  assert.equal(motionLimit(control, 0.1, 37), 1020)
  assert.equal(motionLimit(control, 0, 10), 10000)
  assert.equal(motionLimit(control, 0.001, 360), 10000)
})
test('refuse missing, impossible, or non-positive exposure constraints', () => {
  for (const args of [
    [control, null, 30],
    [control, 1, 0],
    [control, 100, 1],
    [null, 1, 10],
  ]) {
    assert.throws(() => motionLimit(...args))
  }
})
