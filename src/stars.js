function median(values) {
  values.sort((a, b) => a - b)
  return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2
}

function luminance(data, i) {
  return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
}

// Count compact bright points in an opaque sRGB photo. These are unverified
// candidates, not catalogue stars. Tested on synthetic images only. A low
// count may mean cloud or blur, but no real phone test supports that yet.
// The count never changes or rejects a photo.
export function countStars(data, w, h) {
  if (![w, h].every(d => Number.isSafeInteger(d) && d > 0)
      || !(data instanceof Uint8ClampedArray) || data.length !== w * h * 4) {
    throw new TypeError('Expected matching RGBA pixels')
  }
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

  let stars = 0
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
      stars++
    }
  }
  return stars
}
