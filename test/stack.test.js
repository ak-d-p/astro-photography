import test from 'node:test'
import assert from 'node:assert/strict'
import {Stack} from '../src/stack.js'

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

test('empty, rejected and first accepted frames', () => {
  const stack = new Stack(w, h)
  assert.ok(stack.render().every(x => x === 0))
  assert.equal(stack.add(photo({stars: []})).noise, null)
  assert.equal(stack.add(photo({stars: field.slice(0, 2)})).used, false)
  const first = photo()
  const result = stack.add(first)
  assert.equal(result.stars, field.length)
  assert.equal(result.used, true)
  assert.deepEqual(stack.render(), first)
  assert.equal(stack.add(photo({sigma: 0.1})).used, false)
  assert.equal(stack.add(photo({stars: [[31, 15], [61, 20], [42, 36]]})).used, false)
  assert.deepEqual(stack.render(), first)
  stack.render().fill(0)
  assert.deepEqual(stack.render(), first)
})

test('drift signs, fractional translation, missing and unrelated candidates', () => {
  const stack = new Stack(w, h)
  const first = photo()
  stack.add(first)
  for (const [dx, dy] of [[4, -5], [-5, 3], [1.25, -3.5], [-0.5, 0.5]]) {
    const r = stack.add(photo({dx, dy, stars: [...field.slice(0, 4), [18, 55]]}))
    assert.ok(r.used, r.reason)
    assert.ok(Math.abs(r.dx - dx) < 0.15, String(r.dx))
    assert.ok(Math.abs(r.dy - dy) < 0.15, String(r.dy))
    assert.ok(stack.render()[4 * (13 * w + 15)] > 150)
    assert.equal(stack.render()[0], first[0])
  }
})

test('linear light mean, edge coverage and no forced match to a repeated grid', () => {
  const stack = new Stack(w, h)
  stack.add(photo({base: 0}))
  stack.add(photo({base: 100, dx: 3}))
  assert.equal(stack.render()[0], 71)
  assert.equal(stack.render()[4 * (w - 1)], 0)
  const grid = new Stack(w, h)
  const stars = Array.from({length: 6}, (_, k) => [10 + 12 * k, 12])
  assert.ok(grid.add(photo({stars})).used)
  assert.match(grid.add(photo({stars})).reason, /Ambiguous/)
})

test('measured background variation falls with independent noise', () => {
  const stack = new Stack(w, h)
  const noise = stack.add(photo({seed: 1})).noise
  assert.ok(noise > 2)
  for (let seed = 2; seed <= 20; seed++) {
    const r = stack.add(photo({seed}))
    assert.ok(r.used, r.reason)
    if (seed === 20) assert.ok(r.noise < noise * 0.40, String(r.noise))
  }
})

test('input checks', () => {
  assert.throws(() => new Stack(0, 1))
  const stack = new Stack(w, h)
  assert.throws(() => stack.add(new Uint8ClampedArray(9)))
  assert.throws(() => stack.add(new Uint8ClampedArray(w * h * 4)))
})

test('smoothed noise alone does not seed the reference', () => {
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
  assert.equal(new Stack(width, height).add(pixels).used, false)
})
