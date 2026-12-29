import test from 'node:test'
import assert from 'node:assert/strict'
import {countStars} from '../src/stars.js'

// Synthetic only. These fixtures check arithmetic, never field performance.
const w = 96, h = 80
const field = [[15, 13], [29, 23], [65, 16], [41, 57], [79, 43], [32, 41]]
function photo({dx = 0, dy = 0, stars = field, seed = 0, sigma = 1, base = 30} = {}) {
  const pixels = new Uint8ClampedArray(4 * w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let light = base
      if (seed) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        light += (seed / 2 ** 32 - 0.5) * 12
      }
      for (const [u, v] of stars) {
        light += 150 * Math.exp(-((x - u - dx) ** 2 + (y - v - dy) ** 2) / (2 * sigma ** 2))
      }
      pixels.set([light, light, light, 255], (y * w + x) * 4)
    }
  }
  return pixels
}

test('count compact points, ignore blank fields and isolated hot pixels', () => {
  const count = options => countStars(photo(options), w, h)
  assert.equal(count({stars: []}), 0)
  assert.equal(count({stars: field.slice(0, 2)}), 2)
  assert.equal(count(), field.length)
  assert.equal(count({dx: 1.25, dy: -3.5}), field.length)
  assert.equal(count({seed: 1}), field.length)
  assert.equal(count({sigma: 0.1}), 0)
  assert.equal(count({sigma: 4}), 0)
})

test('counting leaves the photo unchanged', () => {
  const pixels = photo()
  countStars(pixels, w, h)
  assert.deepEqual(pixels, photo())
})

test('input checks', () => {
  assert.throws(() => countStars(photo(), 0, 1), TypeError)
  assert.throws(() => countStars(new Uint8ClampedArray(9), w, h), TypeError)
  assert.throws(() => countStars(new Uint8ClampedArray(w * h * 4), w, h), /opaque/)
})

test('smoothed noise alone gives almost no candidates', () => {
  const width = 512, height = 320
  let seed = 91871
  const random = () => ((seed = Math.imul(48271, seed) >>> 0) / 2 ** 32)
  const noise = Uint8ClampedArray.from({length: width * height}, () =>
    23 + 12 * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()))
  const pixels = new Uint8ClampedArray(4 * width * height).fill(255)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      let sum = 0
      for (let u = -1; u <= 1; u++) {
        for (let v = -1; v <= 1; v++) sum += noise[i + u + v * width]
      }
      pixels.fill(sum / 9, i * 4, i * 4 + 3)
    }
  }
  assert.ok(countStars(pixels, width, height) < 3)
})
