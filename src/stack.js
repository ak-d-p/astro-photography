// Experimental preview for opaque sRGB phone images. Stack in linear light,
// always display with the same sRGB transfer function. No auto-stretch.
const linear = Float32Array.from({length: 256}, (_, i) => {
  const v = i / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
})
function encode(v) {
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
}
const srgb = Uint8ClampedArray.from({length: 65536}, (_, i) => encode(i / 65535))
function median(values) {
  values.sort((a, b) => a - b)
  return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2
}

function luminance(data, i) {
  return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
}

function detect(data, w, h) {
  const luma = new Float32Array(w * h)
  const adjacent = new Uint32Array(256)
  const spaced = new Uint32Array(256)
  for (let i = 0; i < luma.length; i++) {
    if (data[4 * i + 3] !== 255) throw new Error('Use opaque photos')
    luma[i] = luminance(data, 4 * i)
    if (i % w) adjacent[Math.round(Math.abs(luma[i] - luma[i - 1]))]++
    if (i % w >= 4) spaced[Math.round(Math.abs(luma[i] - luma[i - 4]))]++
  }

  // Median absolute difference is ~0.954 sigma for iid Gaussian noise.
  // Denoising correlates neighbours. Also sample at the radius used for
  // local contrast so smoothed noise rarely passes as a bright point.
  function difference(histogram, lag) {
    let half = (w - lag) * h / 2
    let bin = 0
    while (half > histogram[bin]) half -= histogram[bin++]
    return bin
  }
  const diff = Math.max(difference(adjacent, 1), difference(spaced, 4))
  const threshold = Math.max(9, 6 * (diff + 0.5) / 0.954)

  const peaks = []
  for (let y = 4; y < h - 4; y++) {
    for (let x = 4; x < w - 4; x++) {
      const i = y * w + x
      const p = luma[i]
      // Use a deterministic side of a tied maximum.
      if (p < threshold || p <= luma[i - 1] || p < luma[i + 1] ||
          p <= luma[i - w] || p < luma[i + w] ||
          p <= luma[i - w - 1] || p <= luma[i - w + 1] ||
          p < luma[i + w - 1] || p < luma[i + w + 1]) continue
      const bg = median([luma[i - 4], luma[i + 4], luma[i - 4*w], luma[i + 4*w],
        luma[i - 3*w - 3], luma[i - 3*w + 3], luma[i + 3*w - 3], luma[i + 3*w + 3]])
      if (p - bg < threshold) continue

      // A defocused patch can break up into multiple maxima. Require
      // contrast to fall rapidly around each proposed compact source.
      if (x >= 7 && y >= 7 && x < w - 7 && y < h - 7) {
        const outer = median([luma[i - 7], luma[i + 7], luma[i - 7*w], luma[i + 7*w],
          luma[i - 5*w - 5], luma[i - 5*w + 5], luma[i + 5*w - 5], luma[i + 5*w + 5]])
        if (p - bg < 0.65 * (p - outer)) continue
      }

      // Flux-weighted centroid and second moments above the local background.
      let mass = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0
      for (let v = -2; v <= 2; v++) {
        for (let u = -2; u <= 2; u++) {
          const a = Math.max(0, luma[i + v * w + u] - bg - threshold / 5)
          mass += a
          sx += u * a
          sy += v * a
          xx += u * u * a
          yy += v * v * a
          xy += u * v * a
        }
      }
      sx /= mass
      sy /= mass
      xx = xx / mass - sx * sx
      yy = yy / mass - sy * sy
      xy = xy / mass - sx * sy
      const size = xx + yy
      // Reject isolated hot pixels, diffuse patches and elongated detections.
      if (size < 0.22 || size > 3.15 || Math.hypot(xx - yy, 2 * xy) > 0.6 * size) continue
      peaks.push({x: x + sx, y: y + sy, flux: mass})
    }
  }
  // Keep a separated set for voting. The match tolerance is less than
  // half the separation, so no point can vote twice for the same shift.
  peaks.sort((a, b) => b.flux - a.flux)
  const points = []
  for (const p of peaks) {
    if (points.every(q => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 > 25)) points.push(p)
    if (points.length === 64) break
  }
  return {points, stars: peaks.length, luma}
}

function register(ref, points) {
  // Each pair votes for all integer-pixel shifts within a 1.5 px radius.
  const votes = new Map()
  for (const p of points) {
    for (const q of ref) {
      const dx = p.x - q.x, dy = p.y - q.y
      for (let x = Math.round(dx) - 1; x <= Math.round(dx) + 1; x++) {
        for (let y = Math.round(dy) - 1; y <= Math.round(dy) + 1; y++) {
          if ((x - dx) ** 2 + (y - dy) ** 2 > 2.25) continue
          const key = x + ',' + y
          if (!votes.has(key)) votes.set(key, {x, y, xs: [], ys: []})
          const bin = votes.get(key)
          bin.xs.push(dx)
          bin.ys.push(dy)
        }
      }
    }
  }
  const bins = Array.from(votes.values()).sort((a, b) => b.xs.length - a.xs.length)
  const best = bins[0]
  const min = Math.max(3, 0.25 * Math.min(points.length, ref.length))
  if (best.xs.length < min) return {reason: 'Too few matching points'}
  if (bins.some(b => b.xs.length >= 0.8 * best.xs.length &&
      (b.x - best.x) ** 2 + (b.y - best.y) ** 2 > 9)) return {reason: 'Ambiguous alignment'}
  const dx = median([...best.xs]), dy = median([...best.ys])
  const residuals = best.xs.map((x, i) => Math.hypot(x - dx, best.ys[i] - dy))
  if (median(residuals) > 0.6 || residuals.filter(v => v > 1).length > 0.2 * residuals.length) {
    return {reason: 'Inconsistent point shifts'}
  }
  return {dx, dy}
}

// Select up to eight central, relatively dark sky patches from the reference.
// Ignore edge coverage changes. The statistic is pooled within-patch standard
// deviation in display luma levels. It also includes any real sky variation,
// compression and resampling effects, and is not a sensor noise or SNR claim.
function skyPatches(luma, w, h) {
  const patches = []
  for (let y = Math.floor(h / 4); y + 8 <= h * 0.75; y += 8) {
    for (let x = Math.floor(w / 4); x + 8 <= w * 0.75; x += 8) {
      let peak = 0
      for (let j = 0; j < 64; j++) {
        peak = Math.max(peak, luma[(y + (j >> 3)) * w + x + (j % 8)])
      }
      patches.push({i: y * w + x, peak})
    }
  }
  // Skip extreme dark outliers like lens masks.
  patches.sort((a, b) => a.peak - b.peak)
  const start = Math.floor(patches.length / 4)
  return patches.slice(start, start + 8)
}

export class Stack {
  constructor(width, height) {
    if (![width, height].every(d => Number.isSafeInteger(d) && d > 0)) {
      throw new RangeError('Invalid size')
    }
    this.w = width
    this.h = height
    this.sum = new Float32Array(width * height * 3)
    this.count = new Uint32Array(width * height)
    this.pixels = new Uint8ClampedArray(width * height * 4)
    this.noise = null
  }

  // dx,dy are measured right/down drift from first accepted frame. Ignore
  // drift when used=false. "stars" is candidate count before match selection.
  add(rgba) {
    if (!(rgba instanceof Uint8ClampedArray) || rgba.length !== this.pixels.length) {
      throw new TypeError('Expected matching RGBA pixels')
    }
    const {w, h} = this
    const {points, stars, luma} = detect(rgba, w, h)
    const reject = reason => ({used: false, stars, dx: 0, dy: 0, reason, noise: this.noise})
    if (points.length < 3) return reject('Too few star candidates')
    let dx = 0, dy = 0
    if (this.ref) {
      const match = register(this.ref, points)
      if (match.reason) return reject(match.reason)
      dx = match.dx
      dy = match.dy
      if ((w - Math.abs(dx)) * (h - Math.abs(dy)) < 0.6 * w * h) {
        return reject('Too little overlap')
      }
    } else {
      this.ref = points
      this.patches = skyPatches(luma, w, h)
    }
    this.accumulate(rgba, dx, dy)
    this.noise = this.measure()
    return {used: true, stars, dx, dy, noise: this.noise, reason: ''}
  }

  accumulate(data, dx, dy) {
    const {w, h, count, sum, pixels} = this
    const ox = Math.floor(dx), oy = Math.floor(dy)
    const fx = dx - ox, fy = dy - oy
    const right = fx ? 4 : 0, below = fy ? 4 * w : 0
    const endX = Math.min(w, w - Math.ceil(dx))
    const endY = Math.min(h, h - Math.ceil(dy))
    // Bilinear sample inside overlap only. Else retain earlier observations.
    for (let y = Math.max(0, -oy); y < endY; y++) {
      for (let x = Math.max(0, -ox); x < endX; x++) {
        const i = y * w + x
        const n = ++count[i]
        for (let c = 0; c < 3; c++) {
          const p = (i + oy * w + ox) * 4 + c
          const a = (1 - fx) * linear[data[p]] + fx * linear[data[p + right]]
          const b = (1 - fx) * linear[data[p + below]] + fx * linear[data[p + below + right]]
          const total = sum[3 * i + c] += (1 - fy) * a + fy * b
          pixels[4 * i + c] = srgb[Math.round(65535 * total / n)]
        }
        pixels[4 * i + 3] = 255
      }
    }
  }

  measure() {
    if (!this.patches.length) return null
    let variance = 0
    for (const patch of this.patches) {
      let sum = 0, sq = 0
      for (let j = 0; j < 64; j++) {
        // Measure before 8-bit rounding to avoid hiding sub-level variation.
        const i = patch.i + (j >> 3) * this.w + (j % 8)
        const n = this.count[i]
        const y = 0.2126 * encode(this.sum[i*3] / n)
          + 0.7152 * encode(this.sum[i*3+1] / n) + 0.0722 * encode(this.sum[i*3+2] / n)
        sum += y
        sq += y * y
      }
      variance += Math.max(0, (sq - sum * sum / 64) / 63)
    }
    return Math.sqrt(variance / this.patches.length)
  }

  render() {
    return this.pixels.slice()
  }
}
