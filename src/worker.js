import { countStars } from './stars.js'
import { getFrame } from './storage.js'
import { inspectCalibration } from './calibration.js'

async function processFrame(id) {
  const { blob, meta } = await getFrame(id)
  const image = await createImageBitmap(blob)
  const scale = Math.min(1, 720 / Math.max(image.width, image.height))
  const w = Math.round(image.width * scale),
    h = Math.round(image.height * scale)
  const ctx = new OffscreenCanvas(w, h).getContext('2d')
  ctx.drawImage(image, 0, 0, w, h)
  image.close()
  const pixels = ctx.getImageData(0, 0, w, h).data
  if (meta.kind !== 'light') return inspectCalibration(pixels, w, h, meta.kind)
  return { usable: true, stars: countStars(pixels, w, h), preview: pixels, w, h }
}

let tail = Promise.resolve()
self.onmessage = ({ data: id }) => {
  tail = tail.then(async () => {
    try {
      const result = await processFrame(id)
      postMessage({ id, ...result }, result.preview ? [result.preview.buffer] : [])
    } catch (err) {
      postMessage({ id, usable: false, reason: 'Cannot check this photo. ' + err.message })
    }
  })
}
