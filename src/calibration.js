// Experimental screening only. Passing this check cannot demonstrate
// calibration benefit, linearity or a temperature/exposure match. Never
// subtract or divide display pixels using these measurements.
// Mean and population standard deviation are display luma as percentages
// of full scale. Thresholds below are provisional, not phone-validated.
export function inspectCalibration(rgba, width, height, kind) {
  if (kind !== 'dark' && kind !== 'flat') throw new TypeError('Choose dark or flat')
  if (![width, height].every(d => Number.isSafeInteger(d) && d > 0)
      || !(rgba instanceof Uint8ClampedArray) || rgba.length !== width * height * 4) {
    throw new TypeError('Expected matching RGBA pixels')
  }

  let sum = 0, squares = 0, clipped = 0, black = 0, bright = 0
  const n = width * height
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] !== 255) throw new Error('Use opaque photos')
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2]
    const level = (0.2126 * r + 0.7152 * g + 0.0722 * b) * 100 / 255
    sum += level
    squares += level * level
    if (Math.max(r, g, b) >= 254 || Math.min(r, g, b) <= 1) clipped++
    if (r + g + b === 0) black++
    if (level > 12) bright++
  }
  const mean = sum / n
  const spread = Math.sqrt(Math.max(0, squares / n - mean * mean))
  let reason = ''
  if (kind === 'dark') {
    if (mean > 5 || spread > 3 || bright / n > 0.005) {
      reason = 'Light may be leaking in. Cover the lens completely.'
    } else if (black / n > 0.95) {
      reason = 'Most pixels are pure black. Sensor detail may be clipped.'
    }
  } else if (mean < 30) {
    reason = 'Too dim. Try a brighter even surface.'
  } else if (mean > 75) {
    reason = 'Too bright. Reduce the light.'
  } else if (clipped / n > 0.001) {
    reason = 'A colour channel clips. Try even white light.'
  } else if (spread > 0.15 * mean) {
    reason = 'Large brightness variation. Check for shadows or texture.'
  }
  return {usable: !reason, reason, mean, spread}
}
