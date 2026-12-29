// Experimental constant-rate estimate. Browser exposureTime is in 100 µs units.
// Tilt, roll, stabilisation and future motion are unknown. Never claim true blur.
export function motionLimit(control, rms, arcsec) {
  if (!Number.isFinite(rms) || rms < 0)
    throw Error('No fresh gyro data. Disable the motion limit or enable motion.')
  if (!Number.isFinite(arcsec) || arcsec <= 0) throw Error('Set a positive angular tolerance.')
  if (!control || control.key !== 'exposureTime' || !(control.value > 0))
    throw Error('Manual exposure is unavailable.')
  const { min, value, step } = control
  const limit = rms === 0 ? Infinity : (arcsec * 10000) / (3600 * rms)
  if (limit >= value) return value
  if (limit < min)
    throw Error('Motion exceeds the shortest shutter. Stabilise the phone or remove the limit.')
  const bounded =
    Number.isFinite(step) && step > 0 ? min + Math.floor((limit - min) / step) * step : limit
  if (bounded <= 0) throw Error('No shutter setting fits. Stabilise the phone or remove the limit.')
  return bounded
}
