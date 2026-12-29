// Interrupts a simulated capture and checks every original that the app had shown as saved.
// The record of what the camera delivered and what the app showed is kept here, in Node,
// so it outlives the page and the browser.
import { test, expect, chromium } from '@playwright/test'

const origin = 'http://127.0.0.1:4174'
const photoBytes = 4 * 1024 * 1024 // Similar to a phone JPEG, so that a save takes real time.

function recorder() {
  return { delivered: new Map(), shown: new Set(), nextId: 1, onPhoto() {}, onShown() {} }
}

async function watch(page, record) {
  page.on('dialog', (dialog) => dialog.accept())
  await page.exposeFunction('recordPhoto', (hash) => {
    const id = record.nextId++
    record.delivered.set(id, hash)
    record.onPhoto(id)
  })
  await page.exposeFunction('recordShown', (id) => {
    record.shown.add(id)
    record.onShown(id)
  })
  await page.addInitScript((size) => {
    localStorage.setItem('site', JSON.stringify({ lat: 37, lon: -122 }))
    window.sha256 = async (blob) => {
      const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
      return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
    }
    // Random bytes after the image data make each photo unique and still decodable.
    async function deliver(blob) {
      const padding = new Uint8Array(size)
      for (let i = 0; i < size; i += 65536) crypto.getRandomValues(padding.subarray(i, i + 65536))
      const photo = new Blob([blob, padding], { type: blob.type })
      await window.recordPhoto(await window.sha256(photo))
      return photo
    }
    if (window.ImageCapture) {
      const takePhoto = ImageCapture.prototype.takePhoto
      ImageCapture.prototype.takePhoto = async function (...args) {
        return deliver(await takePhoto.apply(this, args))
      }
    }
    // Camera falls back to a JPEG of the video frame when still photos are not supported.
    const toBlob = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (done, type, ...args) {
      const camera = type === 'image/jpeg'
      toBlob.call(this, async (blob) => done(camera ? await deliver(blob) : blob), type, ...args)
    }
    const seen = new Set()
    new MutationObserver(() => {
      for (const { dataset } of document.querySelectorAll('#history button')) {
        if (seen.has(dataset.id)) continue
        seen.add(dataset.id)
        window.recordShown(+dataset.id)
      }
    }).observe(document, { childList: true, subtree: true })
  }, photoBytes)
}

async function launch(page) {
  for (let i = 0; i < 3; i++) await page.click('#next')
  await page.click('#open')
  for (let i = 0; i < 2; i++) await page.click('#next')
  await page.selectOption('#delay', '3')
  await page.selectOption('#plan', '75')
  await page.click('#launch')
}

// Reads IndexedDB directly, without the app's storage code.
async function stored(page) {
  return page.evaluate(async () => {
    const done = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const db = await done(indexedDB.open('night-arc-session'))
    const store = (name) => db.transaction(name).objectStore(name)
    const ids = await done(store('originals').getAllKeys())
    const records = await done(store('frames').getAllKeys())
    const hashes = []
    for (const id of ids)
      hashes.push([id, await window.sha256(await done(store('originals').get(id)))])
    db.close()
    return { records, hashes }
  })
}

async function verify(page, record) {
  const { records, hashes } = await stored(page)
  const ids = hashes.map(([id]) => id)
  expect(records, 'each original has its metadata').toEqual(ids)
  expect(ids, 'every photo shown as saved exists').toEqual(
    expect.arrayContaining([...record.shown]),
  )
  for (const [id, hash] of hashes)
    expect(hash, 'original ' + id + ' is unchanged').toBe(record.delivered.get(id))
  return ids
}

async function reopened(page, record) {
  await expect(page.locator('#error')).toContainText('Saved session')
  const ids = await verify(page, record)
  await page.click('#menu')
  await expect(page.locator('#sheet')).toContainText(ids.length + ' local files')
  await page.click('#close')
  // The app numbers the next photo after the last stored one.
  record.nextId = ids.at(-1) + 1
  return ids
}

test('a reload during capture keeps every photo shown as saved', async ({ page }) => {
  const record = recorder()
  await watch(page, record)
  await page.goto('/')
  await launch(page)
  await expect.poll(() => record.shown.size, { timeout: 20000 }).toBeGreaterThanOrEqual(3)
  await expect(page.locator('#stop')).toBeVisible()
  await page.reload()
  expect((await reopened(page, record)).length).toBeGreaterThanOrEqual(3)
})

test('a killed browser keeps every photo shown as saved', async ({}, info) => {
  test.setTimeout(120000)
  const record = recorder()
  const { launchOptions, viewport } = info.project.use
  const open = async () => {
    const context = await chromium.launchPersistentContext(info.outputPath('profile'), {
      ...launchOptions,
      viewport,
    })
    const [page] = context.pages()
    await watch(page, record)
    await page.goto(origin)
    return { context, page }
  }

  // Kill as soon as a photo is shown as saved, then at several points after the camera
  // delivers a photo. Those points can fall before, during or after the write.
  for (const [event, delay] of [
    ['onShown', 0],
    ['onPhoto', 0],
    ['onPhoto', 10],
    ['onPhoto', 40],
  ]) {
    const { context, page } = await open()
    const first = record.nextId
    if (first > 1) await reopened(page, record)
    const cdp = await context.browser().newBrowserCDPSession()
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
    const { id: pid } = processInfo.find(({ type }) => type === 'browser')
    const closed = new Promise((resolve) => context.once('close', resolve))
    const last = record.nextId + 2
    record[event] = (id) => {
      if (id === last) setTimeout(() => process.kill(pid, 'SIGKILL'), delay)
    }
    await launch(page)
    await closed
    record[event] = () => {}
    expect(record.shown.size).toBeGreaterThanOrEqual(last - 1)
  }

  const { context, page } = await open()
  await reopened(page, record)
  await context.close()
})

test('full storage stops capture with an error and keeps earlier photos', async ({ page }) => {
  const record = recorder()
  await watch(page, record)
  await page.goto('/')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 3.5 * photoBytes })
  await launch(page)
  await expect(page.locator('#error')).toContainText(/Stopped after \d+ saved\. Storage is full/, {
    timeout: 20000,
  })
  const before = await verify(page, record)
  expect(before.length).toBeGreaterThan(0)
  expect(record.delivered.size, 'the refused photo is not stored').toBe(before.length + 1)

  await page.reload()
  expect(await reopened(page, record)).toEqual(before)

  // With space available again, capture continues after the earlier photos.
  await cdp.send('Storage.overrideQuotaForOrigin', { origin })
  await launch(page)
  await expect.poll(() => record.shown.has(before.length + 1), { timeout: 20000 }).toBe(true)
  await page.click('#stop')
  await expect(page.locator('#stop')).toHaveCount(0)
  expect((await verify(page, record)).length).toBeGreaterThan(before.length)
})
