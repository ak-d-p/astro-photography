import { saveFrame, updateFrame, listFrames, clearFrames } from './storage.js'

export class Session {
  constructor(changed) {
    this.changed = changed
    this.rows = []
    this.pending = 0
  }

  reset() {
    this.worker?.terminate()
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    this.pending = 0
    this.worker.onmessage = ({ data }) => {
      const { id, preview, single, w, h, ...result } = data
      const row = this.rows.find((r) => r.id === id)
      row.result = result
      this.pending--
      this.changed({ preview, single, w, h })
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
    for (const row of this.rows) {
      delete row.result
      this.queue(row.id)
    }
  }
  queue(id) {
    if (!this.worker) return
    this.pending++
    this.worker.postMessage(id)
  }
  async restore() {
    this.rows = await listFrames()
    this.reset()
  }
  async append(blob, meta) {
    const id = (this.rows.at(-1)?.id || 0) + 1
    await saveFrame(id, blob, meta)
    this.rows.push({ id, meta })
    this.queue(id)
    this.changed({})
  }
  async toggle(row) {
    const excluded = !row.meta.excluded
    await updateFrame(row.id, { excluded })
    row.meta.excluded = excluded
    this.reset()
  }
  async clear() {
    await clearFrames()
    this.rows = []
    this.reset()
  }
  get lights() {
    return this.rows.filter((r) => r.meta.kind === 'light')
  }
  get used() {
    return this.rows.filter((r) => r.result?.used)
  }
}
