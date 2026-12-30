const rad = Math.PI / 180

// The sky changes every few seconds, but the aim marker moves all the time. Keep the
// finished sky in a second canvas, so that a new aim only copies it and adds the marker.
let cached = {}
export function draw(canvas, sky, target, aim) {
  const { width: w, height: h } = canvas.getBoundingClientRect()
  const scale = Math.min(window.devicePixelRatio || 1, 3)
  const last = cached
  const same =
    last.canvas === canvas &&
    last.sky === sky &&
    last.target === target &&
    last.w === w &&
    last.h === h &&
    last.scale === scale
  if (same && !aim && !last.aim) return last.hits
  const c = canvas.getContext('2d')
  if (!same) {
    canvas.width = w * scale
    canvas.height = h * scale
    const layer = document.createElement('canvas')
    layer.width = canvas.width
    layer.height = canvas.height
    cached = { canvas, sky, target, w, h, scale, layer }
    cached.hits = paint(layer.getContext('2d'), w, h, scale, sky, target)
  }
  cached.aim = aim
  c.clearRect(0, 0, canvas.width, canvas.height)
  if (cached.layer.width && cached.layer.height) c.drawImage(cached.layer, 0, 0)
  if (aim) paint(c, w, h, scale, null, target, aim)
  return cached.hits
}

// Paints the sky, or only the aim marker when there is no sky.
function paint(c, w, h, scale, sky, target, aim) {
  const R = Math.min(w, h) / 2 - 24
  if (R < 20) return []
  c.setTransform(scale, 0, 0, scale, (w / 2) * scale, (h / 2) * scale)
  const point = ({ az, alt }) => [
    -R * (1 - alt / 90) * Math.sin(az * rad),
    -R * (1 - alt / 90) * Math.cos(az * rad),
  ]
  function ring(x, y, r, color, solid = false) {
    c.beginPath()
    c.arc(x, y, r, 0, 2 * Math.PI)
    if (solid) {
      c.fillStyle = color
      c.fill()
    } else {
      c.strokeStyle = color
      c.stroke()
    }
  }
  function line(x, y, X, Y, color) {
    c.strokeStyle = color
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(X, Y)
    c.stroke()
  }
  function text(t, x, y, color, align = 'center', font = '11px monospace') {
    c.font = font
    c.textBaseline = 'middle'
    c.textAlign = align
    c.strokeStyle = '#060708'
    c.lineWidth = 3
    c.strokeText(t, x, y)
    c.lineWidth = 1
    c.fillStyle = color
    c.fillText(t, x, y)
  }
  if (!sky) {
    marker()
    c.setTransform(1, 0, 0, 1, 0, 0)
    return []
  }
  ring(0, 0, R, '#0b0d10', true)
  c.setLineDash([2, 4])
  for (const r of [1 / 3, 2 / 3]) ring(0, 0, R * r, '#393d41')
  c.setLineDash([])
  for (let i = 0; i < 360; i += 2) {
    const a = i * rad,
      s = Math.sin(a),
      t = Math.cos(a)
    if (i % 30 === 0) line(0, 0, R * s, R * t, '#1b1f23')
    const k = i % 10 === 0 ? 6 : 2
    line(R * s, R * t, (R + k) * s, (R + k) * t, k === 6 ? '#777b7e' : '#44474a')
  }
  ring(0, 0, R, '#4d5257')
  ;['N', 'E', 'S', 'W'].forEach((d, i) =>
    text(
      d,
      -Math.sin((i * Math.PI) / 2) * (R + 16),
      -Math.cos((i * Math.PI) / 2) * (R + 16),
      '#dedede',
    ),
  )
  c.strokeStyle = '#383c40'
  c.beginPath()
  for (const path of sky.lines) {
    for (let i = 1; i < path.length; i++) {
      if (path[i].alt > 0 && path[i - 1].alt > 0) {
        c.moveTo(...point(path[i - 1]))
        c.lineTo(...point(path[i]))
      }
    }
  }
  c.stroke()
  // One path per brightness class. A separate path for each star is slow on phones.
  for (const [brightest, faintest, color] of [
    [4.5, Infinity, '#898c90'],
    [3, 4.5, '#c4c8ca'],
    [-Infinity, 3, '#f8f8f8'],
  ]) {
    c.fillStyle = color
    c.beginPath()
    for (const s of sky.stars) {
      if (!(s.mag >= brightest && s.mag < faintest)) continue
      const [x, y] = point(s)
      const size = Math.max(0.45, 1.9 - 0.28 * s.mag)
      c.moveTo(x + size, y)
      c.arc(x, y, size, 0, 2 * Math.PI)
    }
    c.fill()
  }
  const hits = [],
    labels = []
  const visible = sky.targets.filter((s) => s.alt >= 0)
  for (const t of visible) {
    const [x, y] = point(t)
    hits.push({ x: x + w / 2, y: y + h / 2, t })
    if (t.kind !== 'Star')
      ring(x, y, t.name === 'Moon' ? 5 : 2.5, '#ddd', t.kind === 'Planet' || t.name === 'Moon')
  }
  function label(t, chosen) {
    const [x, y] = point(t)
    const left = x > 0,
      sign = left ? -1 : 1
    const X = x + sign * (chosen ? 30 : 8),
      Y = y + (chosen ? (y > 0 ? -22 : 22) : 0)
    const len = t.name.length * (chosen ? 7.8 : 6.5)
    const mid = X + (sign * len) / 2
    if (
      !chosen &&
      (Math.hypot(Math.abs(mid) + len / 2, Y) > R - 8 ||
        labels.some(([a, b, l]) => Math.abs(a - mid) < (len + l) / 2 + 12 && Math.abs(b - Y) < 26))
    )
      return
    labels.push([mid, Y, len])
    if (chosen) {
      ring(x, y, 12, '#fff')
      for (const v of [-1, 1]) {
        line(x + v * 9, y, x + v * 17, y, 'white')
        line(x, y + v * 9, x, y + v * 17, 'white')
      }
      line(x + sign * 9, y + Math.sign(Y - y) * 9, X - sign * 5, Y, '#eee')
    }
    text(
      t.name,
      X,
      Y,
      chosen ? 'white' : '#a8adb2',
      left ? 'right' : 'left',
      chosen ? 'bold 13px system-ui' : '11px system-ui',
    )
  }
  if (target.alt >= 0) label(target, true)
  for (const t of visible.sort((a, b) => (a.mag ?? 0) - (b.mag ?? 0))) {
    if (t !== target && labels.length < (R < 190 ? 5 : 10)) label(t, false)
  }
  function marker() {
    if (aim.alt < 0) return
    const [x, y] = point(aim)
    ring(x, y, 6, 'white')
    ring(x, y, 2, 'white', true)
    if (target.alt >= 0) {
      c.setLineDash([4, 4])
      line(x, y, ...point(target), 'white')
      c.setLineDash([])
    }
  }
  return hits
}
