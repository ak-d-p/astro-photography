import { pointing, shake, wrap, delta } from './sky.js'
let raw,
  when,
  absolute = false,
  correction
let rates = []
const now = () => performance.now()
function orientation(event) {
  const p = pointing(event)
  if (!p) return
  if (absolute && !event.absolute && now() - when < 1500) return
  if (absolute !== !!event.absolute) correction = null
  raw = p
  absolute = !!event.absolute
  when = now()
}
function motion({ rotationRate: r }) {
  if (!r || ![r.alpha, r.beta, r.gamma].every(Number.isFinite)) return
  rates.push([now(), Math.hypot(r.alpha, r.beta, r.gamma)])
  rates = rates.filter(([t]) => now() - t < 2000)
}
export async function enable() {
  const kinds = [window.DeviceOrientationEvent, window.DeviceMotionEvent].filter(Boolean)
  if (!kinds.length) throw Error('Sensors unavailable. Use the sky chart and check the preview.')
  const permissions = await Promise.all(
    kinds.map((k) => (k.requestPermission ? k.requestPermission() : 'granted')),
  )
  if (!permissions.includes('granted'))
    throw Error('Motion access denied. Check device permissions.')
  window.addEventListener('deviceorientationabsolute', orientation)
  window.addEventListener('deviceorientation', orientation)
  window.addEventListener('devicemotion', motion)
}
export function align(star) {
  if (!raw || now() - when > 2000)
    throw Error('No recent orientation. Enable motion and try again.')
  correction = { az: delta(star.az - raw.az), alt: star.alt - raw.alt }
}
export function resetAlign() {
  correction = null
}
export function reading() {
  const rms = shake(rates.filter(([t]) => now() - t < 2000).map(([, r]) => r))
  const valid = raw && now() - when < 2000
  const aim =
    valid && (correction || absolute)
      ? { az: wrap(raw.az + (correction?.az || 0)), alt: raw.alt + (correction?.alt || 0) }
      : null
  return { rms, aim, relative: valid && !absolute && !correction, aligned: !!correction }
}
