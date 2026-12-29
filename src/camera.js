// Browser camera adapter. Track settings describe requests/readback, never
// measured integration time for the still photo or decoded video frame.
const settings = [
  ['focusDistance', 'Focus', 'device units', 'focusMode'],
  ['exposureTime', 'Exposure', '× 100 µs', 'exposureMode'],
  ['iso', 'Sensitivity', 'ISO', 'exposureMode'],
  ['zoom', 'Zoom', '×']
]
const unavailable = () => new Error('Camera interrupted. Reopen it before capture.')

function checkTrack(track) {
  if (track?.readyState !== 'live' || !track.enabled || track.muted) throw unavailable()
}

// A running video clock can advance while the last decoded image is frozen.
// Require a newly presented frame, or a strictly increasing decoded count.
function nextFrame(video, signal) {
  return new Promise((resolve, reject) => {
    let callback, poll
    const timeout = setTimeout(() => finish(new Error('No fresh frame. Reopen the camera.')), 15000)
    function finish(error) {
      clearTimeout(timeout)
      clearInterval(poll)
      if (callback != null) video.cancelVideoFrameCallback?.(callback)
      signal.removeEventListener('abort', cancel)
      if (error) reject(error)
      else resolve()
    }
    function cancel() { finish(unavailable()) }
    signal.addEventListener('abort', cancel, { once: true })
    if (video.requestVideoFrameCallback) {
      callback = video.requestVideoFrameCallback(() => finish())
    } else {
      const count = () => {
        const quality = video.getVideoPlaybackQuality?.()
        return quality
          ? quality.totalVideoFrames - quality.droppedVideoFrames
          : video.webkitDecodedFrameCount
      }
      const before = count()
      if (!Number.isFinite(before)) return finish(new Error('This browser cannot confirm a new frame.'))
      poll = setInterval(() => { if (count() > before) finish() }, 30)
    }
  })
}

export class Camera {
  constructor(video) {
    this.video = this.view = video
  }

  async start() {
    this.stop()
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access unavailable. Use the app or a secure connection.')
    }
    const request = this.request = new AbortController()
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      audio: false
    })
    if (request.signal.aborted) {
      stream.getTracks().forEach(track => track.stop())
      throw unavailable()
    }
    try {
      this.stream = stream
      const [track] = stream.getVideoTracks()
      this.track = track
      if (!track || track.getSettings().facingMode === 'user') {
        throw new Error('Rear camera unavailable. Check camera access.')
      }
      this.video.playsInline = true
      this.video.muted = true
      this.video.srcObject = stream
      await this.video.play()
      if (request.signal.aborted) throw unavailable()
      checkTrack(track)
      this.initial = track.getSettings()
      this.manual = {}
      if (globalThis.ImageCapture?.prototype.takePhoto) {
        try {
          this.capture = new ImageCapture(track)
        } catch (error) {
          if (error.name !== 'NotSupportedError') throw error
        }
      }
    } catch (error) {
      if (!request.signal.aborted) this.stop()
      throw error
    }
  }

  stop() {
    this.request?.abort()
    this.stream?.getTracks().forEach(track => track.stop())
    this.video.srcObject = null
    this.track = this.stream = this.capture = null
  }

  get source() {
    if (this.track?.readyState !== 'live') return 'Camera off'
    return this.capture ? 'Still photo' : 'Video frame · JPEG'
  }

  async photo() {
    const track = this.track
    const video = this.video
    const check = () => {
      checkTrack(track)
      if (track !== this.track || video.srcObject !== this.stream || video.paused || video.ended) {
        throw unavailable()
      }
    }
    check()
    if (this.busy === track) throw new Error('Wait for the current photo.')
    this.busy = track
    try {
      let blob
      if (this.capture) {
        try {
          blob = await this.capture.takePhoto()
        } catch (error) {
          check()
          // Do not silently turn hardware/permission errors into a video capture.
          if (error.name !== 'NotSupportedError') throw error
          this.capture = null
        }
      }
      if (!this.capture) {
        check()
        await nextFrame(video, this.request.signal)
        check()
        if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) throw unavailable()
        const canvas = document.createElement('canvas')
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        canvas.getContext('2d').drawImage(video, 0, 0)
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 1))
      }
      check()
      if (!(blob instanceof Blob) || !blob.size) throw new Error('Empty photo. Try again.')
      return blob
    } finally {
      if (this.busy === track) this.busy = null
    }
  }

  get controls() {
    const track = this.track
    if (track?.readyState !== 'live' || !track.getCapabilities || !track.applyConstraints) return []
    const caps = track.getCapabilities()
    const current = track.getSettings()
    const controls = []
    for (const [key, label, unit, mode] of settings) {
      if (mode && !caps[mode]?.includes('manual')) continue
      const { min, max, step } = caps[key] ?? {}
      const value = current[key]
      if (![min, max, value].every(Number.isFinite) || max <= min || value < min || value > max) continue
      controls.push({ key, label, unit, min, max, value, step: Number.isFinite(step) && step > 0 ? step : 'any' })
    }
    return controls
  }

  async apply(values) {
    const track = this.track
    checkTrack(track)
    // Advanced constraints may be ignored even when the promise resolves.
    await track.applyConstraints({ advanced: [values] })
    checkTrack(track)
    if (track !== this.track) throw unavailable()
    const actual = track.getSettings()
    for (const [key, value] of Object.entries(values)) {
      const ok = typeof value === 'number'
        ? Number.isFinite(actual[key]) && Math.abs(actual[key] - value) <= 1e-6 * Math.max(1, Math.abs(value))
        : actual[key] === value
      if (!ok) throw new Error('Camera did not confirm ' + key + '. Check the controls.')
    }
  }

  async set(key, value) {
    const control = this.controls.find(c => c.key === key)
    if (!control || !Number.isFinite(value) || value < control.min || value > control.max) {
      throw new RangeError('Choose a supported camera setting.')
    }
    const mode = settings.find(s => s[0] === key)[3]
    const values = { ...this.manual, [key]: value }
    if (mode) values[mode] = 'manual'
    await this.apply(values)
    this.manual = values
  }

  async auto() {
    checkTrack(this.track)
    const caps = this.track.getCapabilities?.() ?? {}
    const values = {}
    for (const key of ['focusMode', 'exposureMode']) {
      if (caps[key]?.includes('continuous')) values[key] = 'continuous'
      else if (caps[key]?.includes('single-shot')) values[key] = 'single-shot'
      else if (this.manual[key]) throw new Error('Auto mode unavailable. Reopen the camera to reset.')
    }
    if (this.manual.zoom != null) values.zoom = this.initial.zoom
    if (Object.keys(values).length) await this.apply(values)
    this.manual = {}
  }
}
