import { Observer, Equator, Horizon, Rotation_EQJ_HOR } from 'astronomy-engine'
import catalog from './sky.json' with { type: 'json' }

const rad = Math.PI / 180
export const wrap = (a) => ((a % 360) + 360) % 360
export const delta = (a) => wrap(a + 180) - 180
const deg = (x) => Math.asin(Math.max(-1, Math.min(1, x))) / rad

// J2000 unit vectors. They never change, so compute them once.
function vector([ra, dec, mag, name]) {
  const c = Math.cos(dec * rad)
  return [c * Math.cos(ra * rad), c * Math.sin(ra * rad), Math.sin(dec * rad), mag, name]
}
const starVectors = catalog.stars.map(vector)
const lineVectors = catalog.lines.map((line) => line.map(vector))

export function sky(lat, lon, date) {
  const site = new Observer(lat, lon, 0)
  const m = Rotation_EQJ_HOR(date, site).rot
  // Rotate J2000 coordinates into north, west and zenith.
  function project([x, y, z, mag, name]) {
    const dot = (i) => x * m[0][i] + y * m[1][i] + z * m[2][i]
    return {
      name,
      mag,
      alt: deg(dot(2)),
      az: wrap(Math.atan2(-dot(1), dot(0)) / rad),
      kind: 'Star',
    }
  }
  const allStars = starVectors.map(project)
  const stars = allStars.filter((s) => s.alt >= 0)
  const lines = lineVectors.map((line) => line.map(project))
  const targets = allStars.filter((s) => s.name)
  for (const [name, ra, dec, kind] of [
    ['Andromeda', 10.685, 41.269, 'Galaxy · M31'],
    ['Orion Nebula', 83.822, -5.391, 'Nebula · M42'],
    ['Pleiades', 56.75, 24.117, 'Cluster · M45'],
    ['Galactic Centre', 266.417, -29.008, 'Milky Way'],
  ])
    targets.push({ ...project(vector([ra, dec])), name, kind })
  for (const name of ['Moon', 'Jupiter', 'Venus', 'Saturn', 'Mars', 'Mercury', 'Sun']) {
    const eq = Equator(name, date, site, true, true)
    const { altitude: alt, azimuth: az } = Horizon(date, site, eq.ra, eq.dec)
    targets.push({ name, alt, az, kind: name === 'Moon' ? 'Satellite' : 'Planet' })
  }
  const daylight = targets.pop().alt
  return { stars, lines, daylight, targets: targets.sort((a, b) => b.alt - a.alt) }
}

// Rear camera normal (0,0,-1), W3C deviceorientation Z-X-Y rotation.
export function pointing({ alpha, beta, gamma }) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return null
  const a = alpha * rad,
    b = beta * rad,
    g = gamma * rad
  const east = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g)
  const north = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g)
  return { az: wrap(Math.atan2(east, north) / rad), alt: deg(-Math.cos(b) * Math.cos(g)) }
}

export function separation(a, b) {
  const h =
    Math.sin(((a.alt - b.alt) * rad) / 2) ** 2 +
    Math.cos(a.alt * rad) * Math.cos(b.alt * rad) * Math.sin(((a.az - b.az) * rad) / 2) ** 2
  return 2 * deg(Math.sqrt(Math.max(h, 0)))
}

export function shake(samples) {
  if (samples.length < 5) return null
  return Math.sqrt(samples.reduce((s, v) => s + v * v, 0) / samples.length)
}
