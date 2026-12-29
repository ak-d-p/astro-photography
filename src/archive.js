// Names and packs saved originals. Reads one original at a time, so a long session fits in memory.
const extensions = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/tiff': 'tif',
  'image/x-adobe-dng': 'dng',
}
const folders = { light: 'lights', dark: 'darks', flat: 'flats' }
const pad = (n, size = 2) => String(n).padStart(size, '0')

export const extension = (blob) => extensions[blob.type] || 'bin'

// The first photo never changes, so a repeated export of one session uses the same folder.
export function sessionName(rows) {
  const time = new Date(rows[0]?.meta.receivedAt ?? NaN)
  if (isNaN(time)) return 'session'
  return (
    [time.getFullYear(), pad(time.getMonth() + 1), pad(time.getDate())].join('-') +
    '-' +
    [time.getHours(), time.getMinutes(), time.getSeconds()].map((n) => pad(n)).join('') +
    '-' +
    pad(time.getMilliseconds(), 3)
  )
}

export function originalPath({ id, meta }, blob) {
  const folder = folders[meta.kind]
  if (!folder) throw new Error('Frame ' + id + ' has an unknown type.')
  return folder + '/' + meta.kind + '-' + pad(id, 4) + '.' + extension(blob)
}

// Stops at the first problem. A caller that gets a result knows that every original was written.
export async function exportOriginals(rows, { read, write, copyRaw, progress, signal }) {
  let bytes = 0
  for (const [index, row] of rows.entries()) {
    signal.throwIfAborted()
    const blob = (await read(row.id))?.blob
    if (!blob?.size) throw new Error('Frame ' + row.id + ' could not be read.')
    const path = originalPath(row, blob)
    await write(path, blob, row.meta)
    bytes += blob.size
    if (row.meta.raw) {
      await copyRaw(path.replace(/\.\w+$/, '.dng'), row.meta.raw)
      bytes += row.meta.raw.bytes
    }
    progress(index + 1)
  }
  signal.throwIfAborted()
  return bytes
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

async function crc32(blob, signal) {
  let crc = -1
  const reader = blob.stream().getReader()
  for (;;) {
    signal?.throwIfAborted()
    const { done, value } = await reader.read()
    if (done) return ~crc >>> 0
    for (const byte of value) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8)
  }
}

// ZIP without compression, because photos are already compressed. Entries keep references to
// the stored files instead of copies in memory. Sizes are 32-bit, so 4 GB is the limit.
export class Zip {
  constructor(signal, limit = 0xffffffff) {
    this.signal = signal
    this.limit = limit
    this.parts = []
    this.index = []
    this.size = 0
    this.indexSize = 0
  }

  async add(path, blob, time = Date.now()) {
    const name = new TextEncoder().encode(path)
    const next = this.size + 30 + name.length + blob.size
    const nextIndex = this.indexSize + 46 + name.length
    if (next + nextIndex + 22 > this.limit) {
      throw new Error(
        'This session is too large for one ZIP file. Save the originals one at a time.',
      )
    }
    const date = new Date(time)
    const common = new DataView(new ArrayBuffer(26))
    common.setUint16(0, 20, true) // Version needed
    common.setUint16(2, 0x0800, true) // UTF-8 names
    common.setUint16(
      6,
      (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
      true,
    )
    common.setUint16(
      8,
      ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
      true,
    )
    common.setUint32(10, await crc32(blob, this.signal), true)
    common.setUint32(14, blob.size, true)
    common.setUint32(18, blob.size, true)
    common.setUint16(22, name.length, true)
    const tail = new DataView(new ArrayBuffer(14))
    tail.setUint32(10, this.size, true)
    this.parts.push('PK\x03\x04', common, name, blob)
    this.index.push('PK\x01\x02', new Uint8Array([20, 0]), common, tail, name)
    this.size = next
    this.indexSize = nextIndex
  }

  finish() {
    const end = new DataView(new ArrayBuffer(18))
    const count = this.index.length / 5
    end.setUint16(4, count, true)
    end.setUint16(6, count, true)
    end.setUint32(8, this.indexSize, true)
    end.setUint32(12, this.size, true)
    return new Blob([...this.parts, ...this.index, 'PK\x05\x06', end], { type: 'application/zip' })
  }
}
