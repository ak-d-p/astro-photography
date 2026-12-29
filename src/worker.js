import { Stack } from './stack.js'
import { getFrame } from './storage.js'
import { inspectCalibration } from './calibration.js'

let stack
async function processFrame(id) {
  const { blob, meta } = await getFrame(id)
  if (meta.excluded) return { used: false, reason: 'Left out by you' }
  const image = await createImageBitmap(blob)
  const scale = Math.min(1, 720 / Math.max(image.width, image.height))
  const w = Math.round(image.width * scale),
    h = Math.round(image.height * scale)
  const ctx = new OffscreenCanvas(w, h).getContext('2d')
  ctx.drawImage(image, 0, 0, w, h)
  image.close()
  const pixels = ctx.getImageData(0, 0, w, h).data
  if (meta.kind !== 'light') return inspectCalibration(pixels, w, h, meta.kind)
  if (stack && (stack.w !== w || stack.h !== h))
    return { used: false, reason: 'Image size changed' }
  const active = stack || new Stack(w, h)
  const result = active.add(pixels)
  if (result.used) {
    if (!stack) result.single = pixels
    stack = active
    result.preview = active.render()
    result.w = w
    result.h = h
  }
  return result
}

let tail = Promise.resolve()
self.onmessage = ({ data: id }) => {
  tail = tail.then(async () => {
    try {
      const result = await processFrame(id)
      const transfer = [result.preview, result.single].filter(Boolean).map((p) => p.buffer)
      postMessage({ id, ...result }, transfer)
    } catch (err) {
      postMessage({ id, used: false, reason: 'Cannot process this photo. ' + err.message })
    }
  })
}
