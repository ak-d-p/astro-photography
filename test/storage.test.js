import 'fake-indexeddb/auto'
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { saveFrame, updateFrame, listFrames, getFrame, clearFrames } from '../src/storage.js'

const photo = new Blob([new Uint8Array([0, 42, 255])], { type: 'image/jpeg' })
beforeEach(clearFrames)

test('reopen, list metadata in numerical order, read an unchanged original', async () => {
  const meta = { target: 'Vega', started: 123 }
  await saveFrame(10, photo, meta)
  await saveFrame(2, photo, { target: 'Deneb' })
  assert.deepEqual(await listFrames(), [{ id: 2, meta: { target: 'Deneb' } }, { id: 10, meta }])
  const frame = await getFrame(10)
  assert.deepEqual(frame.meta, meta)
  assert.equal(frame.id, 10)
  assert.equal(frame.blob.type, photo.type)
  assert.deepEqual(await frame.blob.arrayBuffer(), await photo.arrayBuffer())
})

test('duplicate photo leaves both stores untouched', async () => {
  await saveFrame(1, photo, { state: 'raw' })
  await assert.rejects(saveFrame(1, new Blob(['different']), { state: 'new' }), { name: 'ConstraintError' })
  const frame = await getFrame(1)
  assert.equal(frame.meta.state, 'raw')
  assert.deepEqual(await frame.blob.arrayBuffer(), await photo.arrayBuffer())
})

test('failed metadata serialization rolls back the original too', async () => {
  await assert.rejects(saveFrame(1, photo, { bad: () => {} }), { name: 'DataCloneError' })
  assert.deepEqual(await listFrames(), [])
  await saveFrame(1, photo, { state: 'saved' })
  await assert.rejects(updateFrame(1, { bad: () => {} }), { name: 'DataCloneError' })
  assert.deepEqual((await getFrame(1)).meta, { state: 'saved' })
})

test('concurrent partial changes compose without replacing original data', async () => {
  await saveFrame(1, photo, { state: 'pending', seconds: 3 })
  await Promise.all([updateFrame(1, { state: 'processed' }), updateFrame(1, { excluded: true })])
  const frame = await getFrame(1)
  assert.deepEqual(frame.meta, { state: 'processed', seconds: 3, excluded: true })
  assert.deepEqual(await frame.blob.arrayBuffer(), await photo.arrayBuffer())
})

test('clear removes both stores, no orphan metadata can be created', async () => {
  await saveFrame(1, photo)
  await clearFrames()
  assert.equal(await getFrame(1), undefined)
  await assert.rejects(updateFrame(1, { state: 'processed' }), /not saved/)
  assert.deepEqual(await listFrames(), [])
  await saveFrame(1, photo)
})

test('invalid keys and empty photos cannot create entries', async () => {
  for (const key of [0, -1, '2', 1.1, NaN, Infinity]) {
    await assert.rejects(saveFrame(key, photo), TypeError)
  }
  await assert.rejects(saveFrame(1, new Blob()), TypeError)
  assert.deepEqual(await listFrames(), [])
})

test('250 synthetic records survive reopening, including all original bytes', async () => {
  for (let id = 1; id <= 250; id++) await saveFrame(id, new Blob([String(id)]), { id })
  assert.equal((await listFrames()).length, 250)
  for (let id = 1; id <= 250; id++) {
    const frame = await getFrame(id)
    assert.equal(await frame.blob.text(), String(id))
  }
})
