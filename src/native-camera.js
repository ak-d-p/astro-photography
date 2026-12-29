// Android Camera2 adapter with the same interface as the browser Camera.
// Settings in `details` come from the camera's result for that photo, never from
// the request. RAW files stay in native storage. Only the JPEG enters the web app.
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Camera } from './camera.js'

const plugin = registerPlugin('NightCamera')
const available = () =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('NightCamera')

// The app's exposure unit is 100 µs, as in the browser camera API.
const UNIT = 1e5
const LONGEST = 60e9 // Some phones report impossible maximum exposure times.
const seconds = [
  1 / 4000,
  1 / 2000,
  1 / 1000,
  1 / 500,
  1 / 250,
  1 / 125,
  1 / 60,
  1 / 30,
  1 / 15,
  1 / 8,
  1 / 4,
  1 / 2,
  1,
  2,
  4,
  8,
  15,
  30,
  60,
]
const isos = [50, 100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600]

export const formatExposure = (ns) => {
  const s = ns / 1e9
  if (s >= 0.3) return +s.toFixed(s < 10 ? 1 : 0) + ' s'
  return s >= 0.001 ? '1/' + Math.round(1 / s) + ' s' : +(s * 1000).toFixed(2) + ' ms'
}

// Standard steps inside the camera's range, its exact limits and the current value.
export function steps(list, min, max, value) {
  const all = [min, ...list.filter((n) => n > min && n < max), max, value]
  return [...new Set(all.filter((n) => Number.isFinite(n) && n >= min && n <= max))].sort(
    (a, b) => a - b,
  )
}

async function readJpeg({ jpeg, jpegBytes }) {
  const response = await fetch(Capacitor.convertFileSrc(jpeg))
  const data = response.ok ? await response.arrayBuffer() : null
  if (!data?.byteLength || data.byteLength !== jpegBytes) {
    throw new Error('Cannot read the saved photo. It returns after a restart.')
  }
  return new Blob([data], { type: 'image/jpeg' })
}

function describe({ name, rawBytes, details }) {
  return {
    nativeName: name,
    actual: details.actual ?? { exposureNs: null, iso: null },
    raw: rawBytes ? { name, bytes: rawBytes } : null,
  }
}

export class NativeCamera {
  constructor(image, changed = () => {}, native = plugin) {
    this.view = image
    this.changed = changed
    this.native = native
    this.track = null
  }

  async start() {
    this.stop()
    const run = (this.run = {})
    this.manual = {}
    this.listeners ??= Promise.all([
      this.native.addListener('preview', ({ jpeg, current }) => {
        if (!this.track) return
        this.view.src = 'data:image/jpeg;base64,' + jpeg
        this.current = current
      }),
      this.native.addListener('lost', ({ message }) => {
        if (!this.track) return
        this.end()
        this.changed(message)
      }),
    ])
    await this.listeners
    const { camera, current } = await this.native.start()
    if (run !== this.run) {
      // A later start() owns the camera now. Only a stop() leaves it unused.
      if (!this.run) await this.native.stop()
      throw new Error('Camera interrupted. Reopen it before capture.')
    }
    this.info = camera
    this.current = current
    this.track = { readyState: 'live' }
  }

  end() {
    this.run = this.track = null
    this.view.removeAttribute('src')
  }

  stop() {
    const open = this.run
    this.end()
    if (open) this.native.stop().catch(() => {})
  }

  get source() {
    if (!this.track) return 'Camera off'
    return this.info.raw ? 'RAW + JPEG' : 'Still photo · native'
  }

  async photo(note = {}) {
    if (!this.track) throw new Error('Camera interrupted. Reopen it before capture.')
    this.details = null
    let photo
    try {
      photo = await this.native.capture({ note })
    } catch (error) {
      // A camera can drop one frame under load. Try once more before stopping the session.
      if (error.code !== 'FRAME_DROPPED') throw error
      photo = await this.native.capture({ note })
    }
    const blob = await readJpeg(photo)
    this.details = describe(photo)
    return blob
  }

  // Call after the web app stored the JPEG. The native copy is then no longer needed.
  saved(details = this.details) {
    return this.native.commit({ name: details.nativeName })
  }

  get controls() {
    if (!this.track) return []
    const { exposureNs, iso, manualFocus, nearestFocusDioptres } = this.info
    const now = {
      exposureNs: this.manual.exposureNs ?? this.current.exposureNs,
      iso: this.manual.iso ?? this.current.iso,
      focus: this.manual.focusDioptres ?? this.current.focusDioptres,
    }
    const controls = []
    if (manualFocus) {
      const max = Math.min(nearestFocusDioptres, 2)
      controls.push({
        key: 'focusDistance',
        label: 'Focus',
        unit: 'dioptres · 0 is infinity',
        min: 0,
        max,
        step: 0.01,
        value: +Math.min(max, Math.max(0, now.focus ?? 0)).toFixed(2),
      })
    }
    // Manual exposure needs both values, so do not offer one that the camera did not report.
    if (Number.isFinite(now.exposureNs) && Number.isFinite(now.iso)) {
      const [min, max] = [exposureNs[0], Math.min(exposureNs[1], LONGEST)]
      controls.push(
        {
          key: 'exposureTime',
          label: 'Exposure',
          unit: '',
          min: min / UNIT,
          max: max / UNIT,
          step: 'any',
          value: now.exposureNs / UNIT,
          options: steps(
            seconds.map((s) => s * 1e9),
            min,
            max,
            now.exposureNs,
          ).map((ns) => ({
            value: ns / UNIT,
            label: formatExposure(ns),
          })),
        },
        {
          key: 'iso',
          label: 'Sensitivity',
          unit: 'ISO',
          min: iso[0],
          max: iso[1],
          step: 1,
          value: now.iso,
          options: steps(isos, iso[0], iso[1], now.iso).map((value) => ({
            value,
            label: 'ISO ' + value,
          })),
        },
      )
    }
    return controls
  }

  async set(key, value) {
    const control = this.controls.find((c) => c.key === key)
    if (!control || !Number.isFinite(value) || value < control.min || value > control.max) {
      throw new RangeError('Choose a supported camera setting.')
    }
    const manual = { ...this.manual }
    if (key === 'focusDistance') manual.focusDioptres = value
    else {
      manual.exposureNs ??= Math.round(this.current.exposureNs)
      manual.iso ??= this.current.iso
      if (key === 'iso') manual.iso = Math.round(value)
      else manual.exposureNs = Math.round(value * UNIT)
    }
    await this.native.configure(manual)
    this.manual = manual
  }

  async auto() {
    await this.native.configure({})
    this.manual = {}
  }
}

/** The native camera when this phone supports it, otherwise the browser camera. */
export async function pickCamera({ video, image, changed, basic = false, native = plugin }) {
  const browser = new Camera(video)
  if (basic || !available()) return browser
  try {
    const report = await native.capabilities()
    if (report.chosen == null) return Object.assign(browser, { report })
    return Object.assign(new NativeCamera(image, changed, native), { report })
  } catch (error) {
    return Object.assign(browser, { report: { error: error.message } })
  }
}

/** Compares requested and actual exposure on this phone. The test photos are not kept. */
export async function testCamera(camera, progress = () => {}) {
  const { exposureNs, iso } = camera.info
  const max = Math.min(exposureNs[1], 30e9)
  const before = { ...camera.manual }
  const rows = []
  try {
    for (const ns of new Set(
      [1e8, 1e9, max].map((n) => Math.max(exposureNs[0], Math.min(n, max))),
    )) {
      progress('Testing ' + formatExposure(ns) + '…')
      const manual = {
        ...before,
        exposureNs: Math.round(ns),
        iso: Math.max(iso[0], Math.min(iso[1], 800)),
      }
      await camera.native.configure(manual)
      const started = performance.now()
      const photo = await camera.native.capture({ note: { kind: 'test' } })
      await camera.native.remove({ name: photo.name })
      rows.push({
        requested: manual,
        actual: photo.details.actual,
        rawBytes: photo.rawBytes,
        totalMs: Math.round(performance.now() - started),
      })
    }
  } finally {
    if (camera.track) await camera.native.configure(before)
  }
  return rows
}

/** Saves photos that native code finished but the web app did not store before a crash. */
export async function recoverPhotos(rows, append, native = plugin) {
  if (native === plugin && !available()) return 0
  const known = new Set(rows.map((r) => r.meta.nativeName))
  let count = 0
  for (const photo of (await native.pending()).photos) {
    if (!known.has(photo.name)) {
      const { note = {} } = photo.details
      await append(await readJpeg(photo), {
        kind: 'light',
        ...note,
        source: photo.rawBytes ? 'RAW + JPEG' : 'Still photo · native',
        recovered: true,
        ...describe(photo),
      })
      count++
    }
    await native.commit({ name: photo.name })
  }
  return count
}

export async function clearNative(native = plugin) {
  if (native !== plugin || available()) await native.clear()
}

export async function rawUri(name) {
  return (await plugin.locate({ name })).uri
}
