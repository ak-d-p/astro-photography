// One local session. Separate stores keep full-resolution images out of listFrames.
// An original and its index entry always commit together, even on quota errors.
const images = 'originals'
const records = 'frames'
const both = [images, records]

function openSession() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('Local storage unavailable. Enable site storage before capture.'))
      return
    }
    const request = indexedDB.open('night-arc-session', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(images)
      request.result.createObjectStore(records, { keyPath: 'id' })
    }
    request.onerror = () => reject(explain(request.error))
    request.onsuccess = () => resolve(request.result)
  })
}

// Browsers report full storage with an empty message. Tell the photographer what to do.
function explain(error) {
  if (error?.name !== 'QuotaExceededError') return error
  return new Error('Storage is full. Export your originals, then free some space.', { cause: error })
}

function begin(db, stores, mode) {
  if (mode === 'readwrite') {
    try {
      return db.transaction(stores, mode, { durability: 'strict' })
    } catch (error) {
      // Older engines can reject the third argument, or silently ignore it.
      if (!(error instanceof TypeError)) throw error
    }
  }
  return db.transaction(stores, mode)
}

async function transact(stores, mode, queue) {
  const db = await openSession()
  try {
    return await new Promise((resolve, reject) => {
      const tx = begin(db, stores, mode)
      let failure, result
      function abort(error) {
        failure = error
        tx.abort()
      }
      tx.onabort = () => reject(failure ?? explain(tx.error) ?? new Error('Frame transaction aborted.'))
      tx.oncomplete = () => resolve(result?.())
      try {
        // Queue synchronously. Awaiting a separate task here could commit a partial write.
        result = queue(tx, abort)
      } catch (error) {
        abort(error)
      }
    })
  } finally {
    db.close()
  }
}

function checkId(id) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new TypeError('Expected a positive frame number.')
}

function checkMeta(meta) {
  if (meta == null || Object.getPrototypeOf(meta) !== Object.prototype) {
    throw new TypeError('Expected a plain metadata object.')
  }
}

export async function saveFrame(id, blob, meta = {}) {
  checkId(id)
  checkMeta(meta)
  if (!(blob instanceof Blob) || !blob.size) throw new TypeError('Expected a non-empty photo.')
  await transact(both, 'readwrite', tx => {
    tx.objectStore(images).add(blob, id)
    tx.objectStore(records).add({ id, meta })
  })
}

export async function updateFrame(id, patch) {
  checkId(id)
  checkMeta(patch)
  await transact(records, 'readwrite', (tx, abort) => {
    const store = tx.objectStore(records)
    const read = store.get(id)
    read.onsuccess = () => {
      if (!read.result) return abort(new Error(`Frame ${id} was not saved.`))
      try {
        store.put({ id, meta: { ...read.result.meta, ...patch } })
      } catch (error) {
        abort(error)
      }
    }
  })
}

export async function getFrame(id) {
  checkId(id)
  return transact(both, 'readonly', tx => {
    const entry = tx.objectStore(records).get(id)
    const photo = tx.objectStore(images).get(id)
    return () => entry.result && { ...entry.result, blob: photo.result }
  })
}

export async function listFrames() {
  return transact(records, 'readonly', tx => {
    const entries = tx.objectStore(records).getAll()
    return () => entries.result // Primary keys are already in ascending numeric order.
  })
}

// Without this grant the system can delete every original when space runs low.
// Returns false when the grant is refused, unsupported or unknown.
export async function protectFrames() {
  try {
    const storage = navigator.storage
    return (await storage.persisted()) || (await storage.persist())
  } catch {
    return false
  }
}

// Call only after explicit confirmation and once capture and processing have drained.
export async function clearFrames() {
  await transact(both, 'readwrite', tx => {
    for (const name of both) tx.objectStore(name).clear()
  })
}
