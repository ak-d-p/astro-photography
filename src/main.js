import { motionLimit } from './exposure.js'
import { native, download, share, clearExports, openDestination } from './export.js'
import { exportOriginals, extension, sessionName } from './archive.js'
import { sky, delta, separation } from './sky.js'
import { draw } from './chart.js'
import { enable, align, reading, resetAlign } from './sensors.js'
import { Camera } from './camera.js'
import { pickCamera, testCamera, formatExposure, rawUri } from './native-camera.js'
import { Session } from './session.js'
import { getFrame, protectFrames } from './storage.js'

const $ = (selector) => document.querySelector(selector)
const html = (selector, markup) => {
  $(selector).innerHTML = markup
}
const text = (selector, value) => {
  const el = $(selector)
  // The instruments call this all the time. An unchanged text must not cause a new layout.
  if (el && el.textContent !== String(value)) el.textContent = value
}
const deg = (n) => n.toFixed(1) + '°'
const arrow = '<svg viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>'
const button = (id, label, cls = '') =>
  '<button id="' + id + '" class="' + cls + '">' + label + '</button>'
const primary = (id, label) => button(id, label + ' ' + arrow, 'primary')
const stats = (items) =>
  '<dl class="stats">' +
  items.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join('') +
  '</dl>'
const sleep = (t) => new Promise((resolve) => setTimeout(resolve, t))
const stages = [
  'Target',
  'Scout',
  'Support',
  'Align',
  'Focus',
  'Go / no-go',
  'Capture',
  'Calibrate',
  'Review',
]
const dialog = $('dialog')
const map = $('#map')
const video = $('video')
const live = $('#live')
let camera = new Camera(video)
let ready // Resolves after the app has chosen the native or the browser camera.
function chooseCamera() {
  camera.stop()
  const options = {
    video,
    image: live,
    basic: localStorage.getItem('camera') === 'basic',
    changed(message) {
      if (aiming()) render()
      error(message)
    },
  }
  ready = pickCamera(options).then((picked) => {
    camera = picked
  })
  return ready
}
const session = new Session(update)
let location = JSON.parse(localStorage.getItem('site') || 'null')
let chart,
  target,
  hits = [],
  stage = 0,
  plan = 10,
  delay = 5
let running = false,
  writing = false,
  stop = false,
  wake,
  baseline = null,
  origin = null,
  slip = false
let lastChart = 0,
  lastDraw = 0,
  jobURL,
  requesting = false
const aiming = () => stage === 3 || stage === 4 || stage === 5
const busy = () => running || writing
function error(message) {
  $('#error').hidden = !message
  text('#error', message?.message || message || '')
}
function on(selector, fn, event = 'click') {
  const el = $(selector)
  if (el)
    el.addEventListener(event, async (e) => {
      try {
        await fn(e)
      } catch (err) {
        if (dialog.open) dialog.close()
        error(err)
      }
    })
}
function sheet(title, markup) {
  $('#sheet').onclick = null
  text('h2', title)
  html('#sheet', markup)
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
on('#close', () => dialog.close())
dialog.addEventListener('close', () => {
  if (jobURL) URL.revokeObjectURL(jobURL)
  jobURL = null
})
function night(red) {
  document.body.classList.toggle('red', red)
  $('#night').setAttribute('aria-pressed', String(red))
  localStorage.setItem('red', String(red))
}
night(localStorage.getItem('red') === 'true')
on('#night', () => night(!document.body.classList.contains('red')))

function refresh(name = target?.name) {
  chart = sky(location?.lat ?? 51.4779, location?.lon ?? 0, new Date())
  target =
    chart.targets.find((t) => t.name === name) ||
    chart.targets.find((t) => t.alt > 20 && t.kind !== 'Star') ||
    chart.targets[0]
  lastChart = Date.now()
  text(
    '#site span',
    location
      ? Math.abs(location.lat).toFixed(2) +
          '°' +
          (location.lat < 0 ? 'S' : 'N') +
          '  ' +
          Math.abs(location.lon).toFixed(2) +
          '°' +
          (location.lon < 0 ? 'W' : 'E')
      : 'Greenwich · reference',
  )
  lastDraw = 0
}
function locate(then) {
  sheet(
    'Observing site',
    '<p>Use your position for the sky chart. Coordinates stay on this device.</p>' +
      button('gps', 'Use device location', 'primary') +
      '<form class="group"><label>Latitude · north positive<input name="lat" required type="number" step="any" min="-90" max="90" value="' +
      (location?.lat ?? '') +
      '"></label>' +
      '<label>Longitude · east positive<input name="lon" required type="number" step="any" min="-180" max="180" value="' +
      (location?.lon ?? '') +
      '"></label><button>Set coordinates</button></form><p id="geoerror" class="warn"></p>',
  )
  function save(lat, lon) {
    location = { lat, lon }
    localStorage.setItem('site', JSON.stringify(location))
    resetAlign()
    refresh()
    dialog.close()
    if (then) then()
    else render()
  }
  on(
    'form',
    (e) => {
      e.preventDefault()
      const f = new FormData(e.target)
      save(+f.get('lat'), +f.get('lon'))
    },
    'submit',
  )
  on('#gps', () => {
    if (!navigator.geolocation)
      return text('#geoerror', 'Enter coordinates manually on this device.')
    text('#geoerror', 'Locating…')
    const marker = $('#gps')
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (dialog.open && $('#gps') === marker) save(p.coords.latitude, p.coords.longitude)
      },
      () => text('#geoerror', 'No position. Check location access or enter coordinates.'),
      { timeout: 12000 },
    )
  })
}
on('#site', () => {
  if (!busy() && stage <= 3) locate(() => choose(target))
  else error('Return to scouting to change the observing site.')
})
function choose(t) {
  target = t
  plan = t.kind === 'Star' || t.kind === 'Planet' || t.name === 'Moon' ? 10 : 75
  lastDraw = 0
  render()
}
function targets(starsOnly = false) {
  const options = chart.targets.filter((t) => !starsOnly || (t.kind === 'Star' && t.alt >= 0))
  sheet(
    starsOnly ? 'Alignment star' : 'Choose a target',
    options
      .map(
        (t, i) =>
          '<button data-index="' +
          i +
          '" class="item ' +
          (t === target ? 'chosen' : '') +
          '"><span>' +
          (t === target ? '▸ ' : '') +
          t.name +
          '</span><span>' +
          t.kind +
          ' · ' +
          (t.alt >= 0 ? deg(t.alt) : 'Below horizon') +
          '</span></button>',
      )
      .join(''),
  )
  $('#sheet').onclick = (e) => {
    const b = e.target.closest('[data-index]')
    if (!b) return
    dialog.close()
    const t = options[b.dataset.index]
    if (starsOnly) {
      sheet(
        'Centre ' + t.name,
        '<p>Aim the rear crosshair at ' +
          t.name +
          ' at ' +
          deg(t.az) +
          ' azimuth and ' +
          deg(t.alt) +
          ' altitude. Confirm only when centred.</p>' +
          primary('center', 'Set alignment'),
      )
      on('#center', () => {
        align(t)
        dialog.close()
        render()
      })
    } else choose(t)
  }
}
on('#map', (e) => {
  if (stage > 1) return
  const dist = (h) => Math.hypot(h.x - e.offsetX, h.y - e.offsetY)
  const h = [...hits].sort((a, b) => dist(a) - dist(b))[0]
  if (h && dist(h) < 22) choose(h.t)
})

function shutter() {
  return camera.controls.find((c) => c.key === 'exposureTime')
}

function instrument() {
  const { rms, aim, aligned, relative } = reading()
  text('time', new Date().toISOString().slice(11, 19) + ' UTC')
  if (stage < 6 && Date.now() - lastChart > 15000) refresh()
  if (!map.hidden && performance.now() - lastDraw > (aim ? 200 : 1000)) {
    hits = draw(map, chart, target, aim)
    lastDraw = performance.now()
  }
  text('#alt', deg(target.alt))
  text('#az', deg(target.az))
  text('#shake', rms == null ? '—' : rms.toFixed(2) + '°/s')
  text(
    '#guide',
    aim
      ? deg(separation(aim, target)) +
          ' away · ' +
          (delta(target.az - aim.az) >= 0 ? 'Right ' : 'Left ') +
          deg(Math.abs(delta(target.az - aim.az))) +
          ' · ' +
          (target.alt > aim.alt ? 'Up ' : 'Down ') +
          deg(Math.abs(target.alt - aim.alt))
      : relative
        ? 'Relative heading. Align on a star.'
        : 'No heading. Enable motion or use the chart.',
  )
  text(
    '#support',
    rms == null
      ? 'No recent gyro samples.'
      : baseline == null
        ? 'Watch the two-second RMS speed. Lower is steadier.'
        : 'First reading ' +
          baseline.toFixed(2) +
          '°/s · ' +
          (rms < baseline ? 'Motion decreased.' : 'Try a firmer rest.'),
  )
  text('#alignment', aligned && aim ? 'Star offset set' : 'Uncalibrated')
  if ($('#arcsec')) {
    const arcsec = +$('#arcsec').value
    let message = 'Leave blank to keep the camera setting.'
    if (arcsec) {
      try {
        message =
          'Estimated request now · ' + (motionLimit(shutter(), rms, arcsec) / 10).toFixed(2) + ' ms'
      } catch (e) {
        message = e.message
      }
    }
    text('#estimate', message)
  }
  if (stage === 6 && origin && aim) {
    const offset = separation(origin, aim)
    text('#drift', deg(offset) + ' from launch')
    if (running && offset > 2) {
      slip = true
      $('#override').hidden = false
      text(
        '#slip',
        'Check framing · turn ' +
          (delta(origin.az - aim.az) > 0 ? 'right ' : 'left ') +
          deg(Math.abs(delta(origin.az - aim.az))) +
          ', ' +
          (origin.alt > aim.alt ? 'up ' : 'down ') +
          deg(Math.abs(origin.alt - aim.alt)),
      )
    } else if (offset < 1 && slip) {
      slip = false
      $('#override').hidden = true
      text('#slip', 'Back within 1° by sensor estimate.')
    }
  }
}
function redraw() {
  if (chart && !map.hidden) hits = draw(map, chart, target, reading().aim)
}
new ResizeObserver(redraw).observe(map)
setInterval(instrument, 250)
const coords = () =>
  stats([
    ['Altitude', '<span id="alt">' + deg(target.alt) + '</span>'],
    ['Azimuth', '<span id="az">' + deg(target.az) + '</span>'],
    ['Direction', ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(target.az / 45) % 8]],
  ])
const motion = () => button('motion', 'Enable motion')
const guide = '<p id="guide"></p>'
const shakeStat = ['Shake', '<span id="shake">—</span>']
let exposed = false
const unprotected = () =>
  '<p class="warn" id="unprotected"' +
  (exposed ? '' : ' hidden') +
  '>Storage not protected. This device can delete saved photos when space runs low. Export your originals soon after capture.</p>'
const warning = () =>
  target.alt < 0
    ? 'Below the horizon. Pick a higher target.'
    : chart.daylight > 0
      ? 'Daylight · never aim at the Sun.'
      : chart.daylight > -18
        ? 'Twilight · faint targets may be washed out.'
        : 'Sun below −18° · check clouds and local light.'
function render() {
  document.body.classList.toggle('capturing', stage === 6 && running)
  $('#picture').hidden = ![6, 7, 8].includes(stage)
  const view = camera.view
  for (const el of [video, live]) {
    const off = !camera.track && (el === live || !aiming())
    el.hidden = el !== view || off || (!aiming() && stage !== 6)
  }
  // Keep the video decoding for fresh-frame capture behind the preview.
  view.style.opacity = stage === 6 ? '0' : '1'
  $('#cross').hidden = !aiming() || !camera.track
  map.hidden = !(stage < 3 || (aiming() && !camera.track))
  html(
    '#caption',
    map.hidden
      ? '<span>' +
          (aiming() ? camera.source : 'Latest photo') +
          '</span><span id="drift">' +
          (aiming() ? 'Rear view' : '') +
          '</span>'
      : '<span>Sky chart</span><span>' + (location ? 'Local horizon' : 'Set your site') + '</span>',
  )
  html(
    '#steps',
    (stage > 0 && stage < 6 ? button('back', '‹ Back') : '') +
      '<span>0' +
      (stage + 1) +
      ' / 09 &nbsp; ' +
      stages[stage] +
      '</span><span class="track">' +
      stages.map((_, i) => '<i class="' + (i <= stage ? 'on' : '') + '"></i>').join('') +
      '</span>',
  )
  let panel = '',
    foot = ''
  if (stage === 0 || stage === 1) {
    panel =
      button(
        'target',
        target.name + '<svg viewBox="0 0 24 24"><path d="m5 9 7 7 7-7"/></svg>',
        'target',
      ) +
      '<span class="tag">' +
      target.kind +
      '</span>' +
      coords() +
      '<p>' +
      (!location ? 'Set your observing site to see the sky above you.' : warning()) +
      '</p>'
    if (stage === 1)
      panel +=
        guide +
        '<p>Face the bearing, then raise the lens to the altitude. East is left on the overhead chart.</p>'
    foot =
      primary(
        'next',
        !location ? 'Set observing site' : stage === 0 ? 'Scout the sky' : 'Build a support',
      ) + (stage === 1 ? motion() : button('choose', 'Browse targets', 'plain'))
  } else if (stage === 2) {
    panel =
      '<h1>Steady the phone</h1><p>Wedge the phone against a bag on a solid surface. Keep the lens clear. Let go, then compare the shake.</p>' +
      stats([shakeStat, ['Window', '2 s']]) +
      '<p id="support"></p><p>Handheld? Try a bright target. Faint stars may smear.</p>'
    foot =
      primary('next', 'Align on a star') +
      '<div class="pair">' +
      motion() +
      button('baseline', 'Mark reading') +
      '</div>'
  } else if (stage === 3) {
    panel =
      '<h1>Find ' +
      target.name +
      '</h1>' +
      coords() +
      guide +
      '<p id="alignment"></p><p>Centre a known star to correct the heading. Sensor guidance can drift.</p>'
    foot = primary('next', 'Check focus') + button('star', 'Choose alignment star') + motion()
  } else if (stage === 4) {
    panel =
      '<h1>Check focus</h1><p>Make a bright star as small as possible. Check the edges too.</p><div class="group" id="controls"></div>'
    foot = primary('next', 'Review launch') + button('auto', 'Reset camera')
  } else if (stage === 5) {
    const options = (values) => values.map((n) => '<option>' + n + '</option>').join('')
    panel =
      '<h1>' +
      target.name +
      '</h1>' +
      stats([shakeStat, ['Saved', session.lights.length], ['Free', '<span id="space">—</span>']]) +
      guide +
      '<p>' +
      warning() +
      ' ' +
      (reading().aligned ? 'Star offset set.' : 'Pointing uncalibrated.') +
      '</p>' +
      '<div class="pair"><label>Photos to add<select id="plan">' +
      options([10, 20, 75, 250]) +
      '</select></label><label>Timer · seconds<select id="delay">' +
      options([3, 5, 10, 20]) +
      '</select></label></div>' +
      '<p>' +
      (target.kind === 'Star' || target.kind === 'Planet' || target.name === 'Moon'
        ? 'Try 10 for a short bright-target test.'
        : 'Try 75 for a faint field if the support holds.') +
      ' Keep the screen open. Exposure depends on this camera.</p>' +
      unprotected()
    if (shutter())
      panel +=
        '<details><summary>Motion limit · experimental</summary><p>After the timer, shorten the shutter once using recent gyro speed. This assumes constant rotation. Actual blur can differ.</p><label>Allowed movement · arcseconds<input id="arcsec" type="number" min="0.01" step="any" placeholder="Off"></label><p id="estimate"></p></details>'
    foot = primary('launch', 'Launch with timer') + button('cancel', 'Return to chart')
    const { rawBytes } = camera.info ?? {}
    if (rawBytes)
      panel +=
        '<p>Each photo also saves a RAW file of about ' +
        Math.round(rawBytes / 1e6) +
        ' MB. 75 photos need about ' +
        ((75 * rawBytes) / 1e9).toFixed(1) +
        ' GB.</p>'
    // Some browsers ask the user first, so do not hold up the launch.
    // The answer can arrive after it, so keep it for the later stages.
    protectFrames().then((safe) => {
      exposed = !safe && !camera.keepsFiles
      const el = $('#unprotected')
      if (el) el.hidden = !exposed
    })
    navigator.storage
      ?.estimate?.()
      .then(({ quota, usage }) => {
        if (Number.isFinite(quota - usage))
          text('#space', ((quota - usage) / 1e9).toFixed(1) + ' GB')
      })
      .catch(() => {})
  } else {
    panel =
      '<h1>' +
      (stage === 6 ? 'Collecting light' : stage === 7 ? 'Calibration' : 'Your photos') +
      '</h1>' +
      '<p id="status"></p><div id="counts"></div><p id="last"></p><p class="warn" id="slip"></p><div id="history"></div>' +
      unprotected()
    if (stage === 6) {
      foot =
        '<div class="pair">' +
        button('stop', 'Stop', 'primary') +
        button('more', 'Add 10') +
        '</div>' +
        button('override', 'Resume despite drift')
    }
    if (stage === 7) {
      panel +=
        '<p>Cover the lens for a dark. For a flat, fill the view with evenly lit white material. These checks save samples only. No corrections applied.</p>'
      foot =
        '<div class="pair">' +
        button('dark', 'Take dark') +
        button('flat', 'Take flat') +
        '</div>' +
        primary('review', 'Review photos')
    }
    if (stage === 8) {
      panel +=
        '<p>Night Arc does not stack. Save the originals and stack them in another app. Star candidates are unverified. Original files stay on this device.</p>'
      foot =
        (session.rows.length ? button('all', 'Save all originals', 'primary') : '') +
        '<div class="pair">' +
        button('resume', 'Add more photos') +
        button('home', 'Back to chart') +
        '</div>'
    }
  }
  html('#panel', panel)
  html('#foot', foot)
  if (stage === 4) controls()
  if (stage === 5) {
    $('#plan').value = plan
    $('#delay').value = delay
    on('#plan', (e) => (plan = +e.target.value), 'change')
    on('#delay', (e) => (delay = +e.target.value), 'change')
  }
  if (aiming() && !camera.track)
    html(
      '#foot',
      button('open', 'Open rear camera', 'primary') +
        button('cancel', 'Back to chart') +
        (stage === 3 ? motion() : ''),
    )
  wire()
  if (stage >= 6) progress()
  instrument()
  redraw()
}

const slider = (c) =>
  ' · ' +
  c.value +
  ' ' +
  c.unit +
  '<input id="' +
  c.key +
  '" type="range" min="' +
  c.min +
  '" max="' +
  c.max +
  '" step="' +
  c.step +
  '" value="' +
  c.value +
  '"></label>'
function controls() {
  const controls = camera.controls
  html(
    '#controls',
    controls
      .map(
        (c) =>
          '<label>' +
          c.label +
          (c.options
            ? '<select id="' +
              c.key +
              '">' +
              c.options
                .map(
                  (o) =>
                    '<option value="' +
                    o.value +
                    '"' +
                    (o.value === c.value ? ' selected' : '') +
                    '>' +
                    o.label +
                    '</option>',
                )
                .join('') +
              '</select></label>'
            : slider(c)),
      )
      .join('') || '<p>This camera exposes automatic controls only.</p>',
  )
  for (const c of controls)
    on(
      '#' + c.key,
      async (e) => {
        try {
          await camera.set(c.key, +e.target.value)
          error('')
        } finally {
          render()
        }
      },
      'change',
    )
}
function go(n) {
  error('')
  stage = n
  if (n < 6 && Date.now() - lastChart > 15000) refresh()
  if (n < 3 || n === 8) camera.stop()
  if (n > 6) session.check()
  render()
}
async function open() {
  if (requesting) return
  requesting = true
  try {
    error('')
    await ready
    await camera.start()
    if (!aiming()) camera.stop()
    else render()
  } finally {
    requesting = false
  }
}
function wire() {
  on('#back', () => go(stage - 1))
  on('#choose', () => targets())
  on('#target', () => targets())
  on('#next', () => {
    if (!location)
      return locate(() => {
        choose(target)
        go(0)
      })
    go(stage + 1)
  })
  on('#motion', async () => {
    await enable()
    error('')
    text('#motion', 'Motion requested')
  })
  on('#baseline', () => {
    baseline = reading().rms
    if (baseline == null) throw Error('Enable motion and wait for samples.')
    error('')
  })
  on('#open', open)
  on('#star', () => targets(true))
  on('#auto', async () => {
    await camera.auto()
    render()
  })
  on('#cancel', () => go(0))
  on('#launch', () => {
    if (
      session.rows.length &&
      !confirm('Append to the saved session? Use the same field and framing.')
    )
      return
    return run()
  })
  on('#more', () => {
    goal += 10
    progress()
  })
  on('#stop', () => {
    stop = true
    text('#stop', 'Stopping…')
  })
  on('#override', () => {
    slip = false
    origin = null
    text('#slip', 'Drift check off for this run.')
  })
  for (const kind of ['dark', 'flat']) on('#' + kind, () => calibrate(kind))
  on('#review', () => {
    if (!busy()) go(8)
  })
  on('#all', saveAll)
  on('#home', () => go(0))
  on('#resume', () => go(location ? 3 : 0))
  on('#history', (e) => {
    const b = e.target.closest('button')
    if (b) inspect(+b.dataset.id)
  })
}

let goal = 0
function update({ preview, w, h, clear, error: failure }) {
  const canvas = $('#result')
  if (failure) error(failure)
  if (clear) canvas.width = 0
  if (preview) {
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d').putImageData(new ImageData(preview, w, h), 0, 0)
  }
  if (stage >= 6) progress()
  detail()
}
// What the camera reported for this photo, and the request when they differ.
function settings({ actual, requestedSettings, raw }) {
  const parts = []
  if (actual?.exposureNs) {
    const asked = requestedSettings?.exposureNs
    parts.push(
      formatExposure(actual.exposureNs) +
        (asked && Math.abs(asked / actual.exposureNs - 1) > 0.1
          ? ' (asked for ' + formatExposure(asked) + ')'
          : ''),
    )
  }
  if (actual?.iso) parts.push('ISO ' + actual.iso)
  if (raw) parts.push('RAW saved')
  return parts.map((p) => ' · ' + p).join('')
}
function describe(row) {
  const r = row?.result
  if (!r) return 'Processing saved photo…'
  if (row.meta.kind !== 'light' && Number.isFinite(r.mean))
    return (
      row.meta.kind +
      ' · ' +
      r.mean.toFixed(1) +
      '% mean · ' +
      r.spread.toFixed(1) +
      '% spread · ' +
      (r.reason || 'Passed initial screen')
    )
  return r.usable ? r.stars + ' star candidates' : r.reason
}
function progress() {
  const last = session.rows.findLast((r) => r.result)
  const lights = session.lights
  const count = lights.length
  html(
    '#counts',
    stats([
      ['Saved', stage === 6 ? count + '/' + goal : count],
      ['Candidates', lights.findLast((r) => r.result)?.result.stars ?? '—'],
      ['Queued', session.pending],
    ]),
  )
  text(
    '#last',
    last
      ? '#' + last.id + ' · ' + describe(last) + settings(last.meta)
      : session.pending
        ? 'Reading originals…'
        : '',
  )
  const strip = $('#history')
  const atEnd = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 5
  // Keep existing buttons mounted so a new result cannot cancel an observer's tap.
  if (strip.childElementCount > session.rows.length) strip.replaceChildren()
  session.rows.forEach(({ id, meta, result: r }, index) => {
    let item = strip.children[index]
    if (!item) {
      item = document.createElement('button')
      item.dataset.id = id
      strip.append(item)
    }
    const rejected = r && !r.usable
    const prefix = rejected ? '×' : meta.kind === 'light' ? '' : meta.kind[0].toUpperCase()
    if (item.textContent !== prefix + id) {
      item.className = rejected ? 'warn' : ''
      item.textContent = prefix + id
    }
  })
  if (atEnd) strip.scrollLeft = strip.scrollWidth
  if (stage === 6) {
    $('#override').hidden = !slip
  }
  if (stage === 8)
    text(
      '#status',
      session.pending
        ? 'Checking saved photos…'
        : count
          ? 'Tap a number to see one original.'
          : 'No photos yet.',
    )
}
let detail = () => {} // Shows the newest result of the inspected photo.
async function inspect(id) {
  const row = session.rows.find((r) => r.id === id)
  if (!row) return
  session.check([row])
  const { blob } = await getFrame(id)
  jobURL = URL.createObjectURL(blob)
  sheet(
    'Frame ' + id,
    '<img alt="Saved original" style="width:100%;max-height:40vh;object-fit:contain"><p id="detail"></p>' +
      (row.meta.raw
        ? button('raw', 'Export RAW · ' + Math.round(row.meta.raw.bytes / 1e6) + ' MB', 'primary') +
          button('save', 'Export JPEG')
        : button('save', native ? 'Export original' : 'Save original')),
  )
  $('#sheet img').src = jobURL
  detail = () => text('#detail', row.meta.source + ' · ' + describe(row) + settings(row.meta))
  detail()
  on('#raw', async () => share(await rawUri(row.meta.raw.name), 'frame-' + id + '.dng'))
  on('#save', () => download(blob, 'frame-' + id + '.' + extension(blob)))
}
async function saveAll() {
  if (busy()) return
  writing = true
  const rows = [...session.rows]
  const abort = new AbortController()
  let saved = 0,
    lock
  try {
    const destination = await openDestination(sessionName(rows), abort.signal)
    if (!destination) return
    sheet(
      'Save all originals',
      '<p id="saving" role="status"></p><progress max="' +
        rows.length +
        '" value="0" aria-label="Saved originals"></progress><p id="saveinfo">Keep this screen open. Closing this window stops the export.</p>' +
        button('savestop', 'Stop'),
    )
    const cancel = () => abort.abort()
    dialog.addEventListener('close', cancel, { once: true })
    on('#savestop', () => dialog.close())
    const progress = (n) => {
      saved = n
      text('#saving', n + ' of ' + rows.length + ' photos')
      if (!abort.signal.aborted) $('#sheet progress').value = n
    }
    progress(0)
    lock = await navigator.wakeLock?.request('screen').catch(() => null)
    const bytes = await exportOriginals(rows, {
      read: getFrame,
      write: destination.write,
      copyRaw: destination.copyRaw,
      progress,
      signal: abort.signal,
    })
    const where = await destination.finish()
    dialog.removeEventListener('close', cancel)
    text('#saving', rows.length + ' photos · ' + (bytes / 1e6).toFixed(1) + ' MB. ' + where)
    text(
      '#saveinfo',
      'Lights, darks and flats have separate folders. In your stacking app, choose the files of each folder. Night Arc still keeps the originals.',
    )
    text('#savestop', 'Done')
  } catch (err) {
    const count =
      saved + ' of ' + rows.length + ' photos were ready. The originals are still in Night Arc.'
    if (dialog.open) dialog.close()
    error(
      abort.signal.aborted && err.name === 'AbortError'
        ? 'Export stopped. ' + count
        : 'Export failed. ' + err.message + ' ' + count,
    )
  } finally {
    writing = false
    lock?.release().catch(() => {})
  }
}
async function run(files = null) {
  if (busy()) return
  running = true
  stop = false
  slip = false
  origin = null
  const input = $('#arcsec')
  const tolerance = !files && input?.value ? Number(input.value) : null
  const launch = performance.now()
  goal = session.lights.length + (files ? files.length : plan)
  go(6)
  try {
    try {
      wake = await navigator.wakeLock?.request('screen')
    } catch {
      error('Screen lock unavailable. Keep this screen awake.')
    }
    if (!files) {
      const end = performance.now() + delay * 1000
      while (!stop && performance.now() < end) {
        text('#status', 'Hands off · ' + Math.ceil((end - performance.now()) / 1000) + ' s')
        await sleep(100)
      }
      if (!stop && tolerance !== null) {
        const request = motionLimit(shutter(), reading().rms, tolerance)
        await camera.set('exposureTime', request)
        text('#drift', 'Requested ' + (request / 10).toFixed(2) + ' ms')
      }
      origin = reading().aim
    } else $('#more').hidden = true
    let i = 0
    while (!stop && session.lights.length < goal) {
      if (slip) {
        text('#status', 'Paused · return to launch framing')
        $('#override').hidden = false
        await sleep(200)
        continue
      }
      $('#override').hidden = true
      text('#status', files ? 'Saving local files' : 'Capturing · ' + camera.source)
      if (files) {
        await session.append(files[i++], {
          kind: 'light',
          source: 'Imported',
          receivedAt: Date.now(),
          responseMs: performance.now() - launch,
        })
        continue
      }
      await keepPhoto(
        {
          kind: 'light',
          target: target.name,
          requestedAt: Date.now(),
          requestMs: performance.now() - launch,
          motionToleranceArcsec: tolerance,
          requestedSettings: { ...camera.manual },
          motion: reading(),
        },
        launch,
      )
    }
  } catch (err) {
    running = false
    go(files ? (session.rows.length ? 8 : 0) : camera.track?.readyState === 'live' ? 5 : 3)
    error('Stopped after ' + session.lights.length + ' saved. ' + err.message)
    return
  } finally {
    running = false
    wake?.release().catch(() => {})
  }
  go(files ? 8 : session.lights.length ? 7 : 5)
}
// Takes one photo and stores it with the settings that the camera really used.
// The browser camera does not report them, so they are recorded as unknown (null).
async function keepPhoto(meta, launch = performance.now()) {
  const blob = await camera.photo(meta)
  await session.append(blob, {
    ...meta,
    actual: { exposureNs: null, iso: null },
    ...camera.details,
    source: camera.source,
    receivedAt: Date.now(),
    responseMs: performance.now() - launch,
  })
}
async function calibrate(kind) {
  if (busy()) return
  writing = true
  camera.view.hidden = false
  text('#status', 'Taking ' + kind + '…')
  try {
    await keepPhoto({ kind, requestedAt: Date.now(), requestedSettings: { ...camera.manual } })
    text('#status', 'Saved ' + kind + ' sample')
  } finally {
    writing = false
    camera.view.hidden = true
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) stop = true
})
on('#menu', () => {
  const saved = session.rows.length
  sheet(
    'Session',
    '<p>' +
      saved +
      ' local files · one session on this device. Export originals before clearing storage.</p>' +
      (busy()
        ? '<p>Stop capture before managing files.</p>'
        : (saved ? button('restore', 'Review saved session', 'primary') : '') +
          button('import', 'Import local photos') +
          (camera.report?.chosen != null ? button('test', 'Test camera limits') : '') +
          (native && (camera.report?.chosen != null || localStorage.getItem('camera') === 'basic')
            ? button(
                'basic',
                localStorage.getItem('camera') === 'basic'
                  ? 'Use the RAW camera'
                  : 'Use the basic camera',
              )
            : '') +
          (saved && !session.pending ? button('log', 'Export session log') : '') +
          '<input type="file" multiple accept="image/jpeg,image/png,image/webp" hidden>' +
          (saved ? button('clear', 'Delete local session', 'warn') : '') +
          (location ? button('forget', 'Forget observing site') : '')) +
      '<p>Night Arc · experimental<br>Sky chart from XHIP and Astronomy Engine. No uploads. Device and sky performance untested.</p><a class="link" href="./credits.txt" target="_blank">Data and licences</a>',
  )
  on('#log', async () => {
    session.check()
    while (session.pending) {
      text('#log', 'Checking photos · ' + session.pending + ' left')
      await sleep(100)
      if (!dialog.open) return
    }
    text('#log', 'Export session log')
    const log = {
      version: 1,
      note: 'Times are request and receipt, never shutter duration. Candidate counts unverified. No field score.',
      camera: camera.report ?? null,
      frames: session.rows,
    }
    return download(
      new Blob([JSON.stringify(log, null, 2)], { type: 'application/json' }),
      'night-arc-log.json',
    )
  })
  on('#test', async () => {
    dialog.close()
    if (!camera.track) {
      go(3)
      await open()
    }
    writing = true
    try {
      const results = await testCamera(camera, (message) => error(message))
      error('')
      const report = { version: 1, camera: camera.report, results }
      sheet(
        'Camera limits',
        '<p>' +
          results
            .map(
              ({ requested, actual }) =>
                'Asked for ' +
                formatExposure(requested.exposureNs) +
                ', camera used ' +
                (actual.exposureNs ? formatExposure(actual.exposureNs) : 'an unknown time'),
            )
            .join('<br>') +
          '</p><p>The report has the phone model and camera limits. It has no photos and no location.</p>' +
          button('report', 'Export camera report', 'primary'),
      )
      on('#report', () =>
        download(
          new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
          'night-arc-camera.json',
        ),
      )
    } finally {
      writing = false
      render()
    }
  })
  on('#basic', async () => {
    dialog.close()
    if (localStorage.getItem('camera') === 'basic') localStorage.removeItem('camera')
    else localStorage.setItem('camera', 'basic')
    await chooseCamera()
    render()
  })
  on('#restore', () => {
    dialog.close()
    go(8)
  })
  on('#import', () => $('input[type=file]').click())
  on(
    'input[type=file]',
    (e) => {
      const files = [...e.target.files]
      if (!files.length || (saved && !confirm('Add these images to the saved session?'))) return
      dialog.close()
      camera.stop()
      return run(files)
    },
    'change',
  )
  on('#clear', async () => {
    if (!confirm('Permanently delete every local original?')) return
    dialog.close()
    await clearExports()
    await session.clear()
    go(0)
  })
  on('#forget', () => {
    dialog.close()
    location = null
    localStorage.removeItem('site')
    resetAlign()
    refresh()
    go(0)
  })
})
chooseCamera()
refresh()
choose(target)
session
  .restore()
  .then(() => {
    if (session.rows.length && stage === 0) error('Saved session available in the menu.')
  })
  .catch(error)
