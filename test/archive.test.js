import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Zip, exportOriginals, originalPath, sessionName } from '../src/archive.js'
import { copyNative, writeNative } from '../src/export.js'

const live = () => new AbortController().signal
const jpeg = (size = 10) =>
  new Blob([Uint8Array.from({ length: size }, (_, i) => (i * 7) % 251)], { type: 'image/jpeg' })
const row = (id, kind = 'light') => ({ id, meta: { kind, receivedAt: 1767000000000 } })

// Node has no FileReader. This one records the largest piece that the export encodes.
let largest = 0
globalThis.FileReader = class {
  async readAsDataURL(blob) {
    largest = Math.max(largest, blob.size)
    this.result = 'data:;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64')
    this.onload()
  }
}
function phone(limit = Infinity) {
  const saved = new Map()
  const put = (path, data, before) => {
    const next = Buffer.concat([before, Buffer.from(data, 'base64')])
    if (next.length > limit) {
      saved.set(path, next.subarray(0, limit))
      throw new Error('No space left on device')
    }
    saved.set(path, next)
  }
  const files = {
    writes: 0,
    async stat({ path }) {
      if (!saved.has(path)) throw new Error('File does not exist')
      return { size: saved.get(path).length }
    },
    async writeFile({ path, data }) {
      files.writes++
      put(path, data, Buffer.alloc(0))
    },
    async appendFile({ path, data }) {
      put(path, data, saved.get(path))
    },
    async deleteFile({ path }) {
      saved.delete(path)
    },
  }
  return { saved, files }
}

test('lights, darks and flats get separate folders and the right extension', () => {
  assert.equal(originalPath(row(1), jpeg()), 'lights/light-0001.jpg')
  assert.equal(originalPath(row(76, 'dark'), jpeg()), 'darks/dark-0076.jpg')
  const raw = new Blob(['raw'], { type: 'image/x-adobe-dng' })
  assert.equal(originalPath(row(250, 'flat'), raw), 'flats/flat-0250.dng')
  assert.throws(() => originalPath(row(1, 'other'), jpeg()), /unknown type/)
})

test('a session keeps its folder name when photos are added', () => {
  const name = sessionName([row(1)])
  assert.match(name, /^\d{4}-\d\d-\d\d-\d{6}-000$/)
  assert.equal(sessionName([row(1), { id: 2, meta: { receivedAt: 1767009999000 } }]), name)
  assert.equal(sessionName([{ id: 1, meta: {} }]), 'session')
})

test('a missing original stops the export with an error', async () => {
  const written = []
  await assert.rejects(
    exportOriginals([row(1), row(2), row(3)], {
      read: async (id) => (id === 2 ? undefined : { blob: jpeg() }),
      write: async (path) => written.push(path),
      progress() {},
      signal: live(),
    }),
    /Frame 2 could not be read/,
  )
  assert.deepEqual(written, ['lights/light-0001.jpg'])
})

test('stopping during the last file does not report success', async () => {
  const abort = new AbortController()
  await assert.rejects(
    exportOriginals([row(1)], {
      read: async () => ({ blob: jpeg() }),
      write: async () => abort.abort(),
      progress() {},
      signal: abort.signal,
    }),
    { name: 'AbortError' },
  )
})

test('an independent ZIP reader gets the same bytes', async () => {
  const zip = new Zip(live())
  const blobs = [jpeg(1), jpeg(200000), new Blob(['flat'], { type: 'image/png' })]
  await zip.add('s/lights/light-0001.jpg', blobs[0], 1767000000000)
  await zip.add('s/darks/dark-0002.jpg', blobs[1], 1767000000000)
  await zip.add('s/flats/flat-0003.png', blobs[2], 1767000000000)
  const dir = mkdtempSync(join(tmpdir(), 'night-arc-'))
  try {
    const path = join(dir, 'test.zip')
    writeFileSync(path, Buffer.from(await zip.finish().arrayBuffer()))
    const script =
      'import sys,zipfile,json,base64\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\n' +
      'print(json.dumps([[i.filename,i.date_time[0],base64.b64encode(z.read(i)).decode()] for i in z.infolist()]))'
    const entries = JSON.parse(execFileSync('python3', ['-c', script, path], { encoding: 'utf8' }))
    assert.deepEqual(
      entries.map((e) => e.slice(0, 2)),
      [
        ['s/lights/light-0001.jpg', 2025],
        ['s/darks/dark-0002.jpg', 2025],
        ['s/flats/flat-0003.png', 2025],
      ],
    )
    for (const [i, blob] of blobs.entries()) {
      assert.ok(Buffer.from(entries[i][2], 'base64').equals(Buffer.from(await blob.arrayBuffer())))
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a session over the ZIP limit fails instead of writing a broken file', async () => {
  const zip = new Zip(live(), 300)
  await zip.add('a', jpeg(100))
  await assert.rejects(zip.add('b', jpeg(100)), /too large/)
})

test('a large original crosses the native bridge in pieces and stays the same', async () => {
  const { saved, files } = phone()
  const blob = jpeg(7 * 1024 * 1024 + 5)
  largest = 0
  await writeNative(files, 'x/raw.dng', blob, live())
  assert.ok(saved.get('x/raw.dng').equals(Buffer.from(await blob.arrayBuffer())))
  assert.equal(largest, 3 * 1024 * 1024)
})

test('a retry replaces a partial file and skips a complete one', async () => {
  const { saved, files } = phone()
  const blob = jpeg(5000)
  saved.set('a.jpg', Buffer.from('partial'))
  await writeNative(files, 'a.jpg', blob, live())
  await writeNative(files, 'a.jpg', blob, live())
  assert.equal(files.writes, 1)
  assert.ok(saved.get('a.jpg').equals(Buffer.from(await blob.arrayBuffer())))
})

test('a full phone or a stop leaves no partial file', async () => {
  const full = phone(4 * 1024 * 1024)
  const blob = jpeg(7 * 1024 * 1024)
  await assert.rejects(writeNative(full.files, 'a.dng', blob, live()), /No space left/)
  assert.equal(full.saved.size, 0)
  const stopped = phone()
  const abort = new AbortController()
  const write = stopped.files.writeFile
  stopped.files.writeFile = async (options) => {
    await write(options)
    abort.abort()
  }
  await assert.rejects(writeNative(stopped.files, 'a.dng', blob, abort.signal), {
    name: 'AbortError',
  })
  assert.equal(stopped.saved.size, 0)
})

test('a RAW original is copied beside its JPEG and replaces a partial copy', async () => {
  const { saved, files } = phone()
  files.copies = 0
  files.copy = async ({ from, to }) => {
    files.copies++
    assert.equal(from, 'night-arc-originals/p1.dng')
    saved.set(to, Buffer.alloc(files.copies === 1 ? 5 : 9))
  }
  const photo = row(1)
  photo.meta.raw = { name: 'p1', bytes: 9 }
  const run = () =>
    exportOriginals([photo], {
      read: async () => ({ blob: jpeg() }),
      write: (path, blob) => writeNative(files, path, blob, live()),
      copyRaw: (path, raw) => copyNative(files, raw, path, live()),
      progress() {},
      signal: live(),
    })
  await assert.rejects(run(), /incomplete RAW/)
  assert.deepEqual([...saved.keys()], ['lights/light-0001.jpg'])
  saved.set('lights/light-0001.dng', Buffer.alloc(3))
  assert.equal(await run(), 19)
  assert.equal(saved.get('lights/light-0001.dng').length, 9)
  await run()
  assert.equal(files.copies, 2)
})
