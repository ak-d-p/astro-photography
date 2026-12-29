import { test, expect } from '@playwright/test'

// Simulated Android bridge. It checks the app flow, not any phone's camera.
async function phone(page, chosen = '0') {
  await page.addInitScript((chosen) => {
    localStorage.setItem('site', JSON.stringify({ lat: 37, lon: -122 }))
    const methods = [
      'capabilities',
      'start',
      'stop',
      'configure',
      'capture',
      'photos',

      'remove',
      'clear',
      'locate',
    ].map((name) => ({ name, rtype: 'promise' }))
    const listener = { name: 'addListener', rtype: 'callback' }
    // Survives a reload, as files on a phone do.
    const disk = {
      get: () => JSON.parse(localStorage.getItem('disk') || '[]'),
      set: (photos) => localStorage.setItem('disk', JSON.stringify(photos)),
    }
    const canvas = document.createElement('canvas')
    canvas.width = 300
    canvas.height = 200
    const jpeg = canvas.toDataURL('image/jpeg')
    const bytes = atob(jpeg.split(',')[1]).length
    const camera = {
      raw: true,
      exposureNs: [1e5, 4e9],
      iso: [50, 3200],
      manualFocus: true,
      nearestFocusDioptres: 10,
      rawBytes: 24e6,
    }
    window.calls = []
    let settings = {},
      listeners = {}
    const answers = {
      capabilities: () => ({ chosen, cameras: [camera], phone: 'Test phone' }),
      start: () => {
        setTimeout(() =>
          listeners.preview?.({
            jpeg: jpeg.split(',')[1],
            current: { exposureNs: 3e7, iso: 400, focusDioptres: 0 },
          }),
        )
        return { camera, current: { exposureNs: 3e7, iso: 400, focusDioptres: 0 } }
      },
      configure: (values) => void (settings = values),
      capture: ({ note }) => {
        const photo = {
          name: 'p' + Date.now() + Math.random().toString(16).slice(2, 6),
          jpeg,
          jpegBytes: bytes,
          rawBytes: 24e6,
          details: { note, actual: { exposureNs: 1e9, iso: settings.iso ?? 400 } },
        }
        disk.set([...disk.get(), photo])
        return photo
      },
      photos: () => ({ photos: disk.get() }),
      clear: () => disk.set([]),
      locate: ({ name }) => ({ uri: 'file:///' + name + '.dng' }),
      readdir: () => ({ files: [] }),
    }
    window.androidBridge = {}
    window.Capacitor = {
      convertFileSrc: (path) => path,
      PluginHeaders: [
        { name: 'NightCamera', methods: [...methods, listener] },
        { name: 'Filesystem', methods: [{ name: 'readdir', rtype: 'promise' }] },
        { name: 'Share', methods: [{ name: 'share', rtype: 'promise' }] },
      ],
      nativePromise: async (plugin, method, options) => {
        window.calls.push([method, options])
        return answers[method]?.(options) ?? {}
      },
      nativeCallback: (plugin, method, { eventName }, callback) => {
        listeners[eventName] = callback
        return Promise.resolve('id')
      },
    }
  }, chosen)
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
}

async function toFocus(page) {
  for (let i = 0; i < 3; i++) await page.click('#next')
  await page.click('#open')
  await page.click('#next')
}

test('native mission records real settings, links RAW and clears it', async ({ page }) => {
  await phone(page)
  await toFocus(page)
  await expect(page.locator('#live')).toBeVisible()
  await expect(page.locator('#caption')).toContainText('RAW + JPEG')
  await page.selectOption('#exposureTime', { label: '4 s' })
  await page.selectOption('#iso', { label: 'ISO 800' })
  await page.click('#next')
  await expect(page.locator('#panel')).toContainText('24 MB')
  await page.selectOption('#delay', '3')
  await page.selectOption('#plan', '10')
  await page.click('#launch')
  await expect(page.locator('#dark')).toBeVisible({ timeout: 25000 })
  await expect(page.locator('#last')).toContainText('1 s (asked for 4 s) · ISO 800 · RAW saved')
  await page.click('#dark')
  await expect(page.locator('#history button')).toHaveCount(11)
  await page.click('#review')
  await page.click('#history button:nth-child(1)')
  await expect(page.locator('#raw')).toContainText('24 MB')
  await page.click('#raw')
  await expect
    .poll(() => page.evaluate(() => window.calls.find(([m]) => m === 'share')?.[1].files[0]))
    .toMatch(/^file:.*\.dng$/)
  await page.click('#close')
  await page.click('#menu')
  await page.click('#clear')
  await expect(page.locator('#target')).toBeVisible()
  expect(await page.evaluate(() => window.calls.some(([m]) => m === 'clear'))).toBe(true)
  expect(await page.evaluate(() => localStorage.getItem('disk'))).toBe('[]')
})

test('photos come back once after a crash or after web storage was deleted', async ({ page }) => {
  await phone(page)
  await page.evaluate(async () => {
    // One photo finished natively, then the app died before the web app stored it.
    await window.Capacitor.nativePromise('NightCamera', 'capture', { note: { kind: 'light' } })
  })
  for (let i = 0; i < 3; i++) {
    if (i === 2) {
      await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const request = indexedDB.deleteDatabase('night-arc-session')
            request.onsuccess = resolve
            request.onerror = request.onblocked = reject
          }),
      )
    }
    await page.reload()
    await expect(page.locator('#error')).toContainText('Saved session')
    await page.click('#menu')
    await expect(page.locator('#sheet')).toContainText('1 local files')
    await page.click('#restore')
    await expect(page.locator('#history button')).toHaveCount(1)
  }
})

test('camera test reports asked and used times without keeping photos', async ({ page }) => {
  await phone(page)
  await page.click('#menu')
  await page.click('#test')
  await expect(page.locator('#sheet')).toContainText('Asked for 4 s, camera used 1 s')
  await page.click('#close')
  await expect(page.locator('#open, #next').first()).toBeVisible()
  await page.click('#menu')
  await expect(page.locator('#sheet')).toContainText('0 local files')
})

test('a phone without manual control, or a person who opts out, gets the browser camera', async ({
  page,
}) => {
  await phone(page, null)
  await toFocus(page)
  await expect(page.locator('video')).toBeVisible()
  await expect(page.locator('#live')).toBeHidden()
  expect(await page.evaluate(() => window.calls.some(([m]) => m === 'start'))).toBe(false)
})
