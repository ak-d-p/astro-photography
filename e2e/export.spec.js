import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

// Seeds one session through the browser's own storage, with different bytes in every file.
async function seed(page, lights, size = 2000) {
  await page.goto('/')
  await expect(page.locator('#target')).toBeVisible()
  await page.evaluate(
    async ([lights, size]) => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('night-arc-session')
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      const kinds = [...Array(lights).fill('light'), 'dark', 'flat']
      for (const [i, kind] of kinds.entries()) {
        const id = i + 1
        const tx = db.transaction(['originals', 'frames'], 'readwrite')
        const bytes = new Uint8Array(size + id).fill(id)
        tx.objectStore('originals').add(new Blob([bytes], { type: 'image/jpeg' }), id)
        const meta = { kind, source: 'Test', receivedAt: 1767000000000 + id * 1000 }
        tx.objectStore('frames').add({ id, meta })
        await new Promise((resolve) => (tx.oncomplete = resolve))
      }
      db.close()
    },
    [lights, size],
  )
  await page.reload()
  await expect(page.locator('#error')).toContainText('Saved session')
  await page.click('#menu')
  await page.click('#restore')
}

// The browser's private folder stands in for the folder that a person picks.
const fakePicker = () => {
  window.showDirectoryPicker = () => navigator.storage.getDirectory()
}
const listSaved = async () => {
  const found = []
  async function walk(folder, path) {
    for await (const [name, handle] of folder.entries()) {
      if (handle.kind === 'directory') await walk(handle, path + name + '/')
      else {
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer())
        found.push([path + name, bytes.length, bytes.every((b) => b === bytes[0]) && bytes[0]])
      }
    }
  }
  await walk(await navigator.storage.getDirectory(), '')
  return found.sort((a, b) => (a[0] < b[0] ? -1 : 1))
}

test('saves 250 lights, a dark and a flat into separate folders', async ({ page }) => {
  await page.addInitScript(fakePicker)
  await seed(page, 250)
  await page.click('#all')
  await expect(page.locator('#saving')).toContainText('252 photos ·', { timeout: 30000 })
  const saved = await page.evaluate(listSaved)
  expect(saved.length).toBe(252)
  const short = saved.map(([path, ...rest]) => [path.split('/').slice(1).join('/'), ...rest])
  expect(short).toContainEqual(['darks/dark-0251.jpg', 2251, 251])
  expect(short).toContainEqual(['flats/flat-0252.jpg', 2252, 252])
  for (let id = 1; id <= 250; id++) {
    const path = 'lights/light-' + String(id).padStart(4, '0') + '.jpg'
    expect(short).toContainEqual([path, 2000 + id, id])
  }
  await page.click('#savestop')
  await expect(page.locator('#history button')).toHaveCount(252)
})

test('downloads one readable ZIP when the browser has no folder picker', async ({ page }) => {
  await page.addInitScript(() => delete window.showDirectoryPicker)
  await seed(page, 20)
  const download = page.waitForEvent('download')
  await page.click('#all')
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^night-arc-.*\.zip$/)
  const names = execFileSync(
    'python3',
    [
      '-c',
      'import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint("\\n".join(z.namelist()))',
      await file.path(),
    ],
    { encoding: 'utf8' },
  )
  expect(names.trim().split('\n').length).toBe(22)
  expect(names).toContain('/darks/dark-0021.jpg')
  await expect(page.locator('#saving')).toContainText('Download started')
})

test('stop and failure never report success, and a closed picker changes nothing', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.mode = 'cancel'
    window.showDirectoryPicker = async () => {
      if (window.mode === 'cancel') throw new DOMException('Closed', 'AbortError')
      const root = await navigator.storage.getDirectory()
      if (window.mode === 'slow') await new Promise((resolve) => setTimeout(resolve, 100))
      if (window.mode === 'fail') {
        return {
          name: 'x',
          getDirectoryHandle: async () => {
            throw new Error('Disk full.')
          },
        }
      }
      return root
    }
  })
  await seed(page, 250)
  await page.click('#all')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#error')).toBeHidden()
  await page.evaluate(() => (window.mode = 'fail'))
  await page.click('#all')
  await expect(page.locator('#error')).toContainText('Export failed. Disk full. 0 of 252')
  await page.evaluate(() => (window.mode = 'slow'))
  await page.click('#all')
  await page.click('#savestop')
  await expect(page.locator('#error')).toContainText('Export stopped.')
  await expect(page.locator('#history button')).toHaveCount(252)
  // A new export works after a stop.
  await page.click('#all')
  await expect(page.locator('#saving')).toContainText('252 photos ·', { timeout: 30000 })
})
