import { saveFrame, listFrames, clearFrames } from './storage.js'
import { recoverPhotos, clearNative } from './native-camera.js'

export class Session {
  constructor(changed) {
    this.changed = changed
    this.rows = []
    this.pending = 0
  }

  // Loads the worker and an empty preview. Saved photos wait for check().
  reset() {
    this.worker?.terminate()
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    this.pending = 0
    this.worker.onmessage = ({ data }) => {
      const { id, preview, w, h, ...result } = data
      const row = this.rows.find((r) => r.id === id)
      row.result = result
      this.pending--
      this.changed({ preview, w, h })
    }
    this.worker.onerror = () => {
      this.pending = 0
      this.worker.terminate()
      this.worker = null
      this.changed({
        error: 'Preview unavailable. Originals remain in local storage. Reload to retry.',
      })
    }
    this.changed({ clear: true })
    for (const row of this.rows) delete row.result
    this.queued = new Set()
  }
  // Reading every original takes long in a large session, so do it only when a result is shown.
  check(rows = this.rows) {
    for (const { id } of rows) if (!this.queued.has(id)) this.queue(id)
  }
  queue(id) {
    if (!this.worker) return
    this.queued.add(id)
    this.pending++
    this.worker.postMessage(id)
  }
  async restore() {
    this.rows = await listFrames()
    this.reset()
    await recoverPhotos(this.rows, (blob, meta) => this.append(blob, meta))
  }
  async append(blob, meta) {
    const id = (this.rows.at(-1)?.id || 0) + 1
    await saveFrame(id, blob, meta)
    this.rows.push({ id, meta })
    this.queue(id)
    this.changed({})
  }
  async clear() {
    await clearNative()
    await clearFrames()
    this.rows = []
    this.reset()
  }
  get lights() {
    return this.rows.filter((r) => r.meta.kind === 'light')
  }
}
