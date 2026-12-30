import { test, expect } from '@playwright/test'

for (const count of [10, 20, 75, 250])
  test('import, inspect, reload, export and clear ' + count, async ({ page }) => {
    await page.goto('/')
    const file = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 300
      c.height = 200
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#121212'
      ctx.fillRect(0, 0, 300, 200)
      for (const [x, y] of [
        [30, 40],
        [44, 120],
        [90, 65],
        [100, 114],
        [220, 155],
        [239, 36],
        [140, 36],
        [66, 140],
      ]) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, 3)
        g.addColorStop(0, '#fff')
        g.addColorStop(1, '#121212')
        ctx.fillStyle = g
        ctx.fillRect(x - 3, y - 3, 6, 6)
      }
      return c.toDataURL().split(',')[1]
    })
    await page.click('#menu')
    await page.locator('input[type=file]').setInputFiles(
      Array.from({ length: count }, (_, i) => ({
        name: i + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(file, 'base64'),
      })),
    )
    const checked = async () => {
      await expect(page.locator('#counts dd').nth(0)).toHaveText(String(count))
      await expect(page.locator('#counts dd').nth(2)).toHaveText('0', { timeout: 20000 })
      await expect(page.locator('#counts dd').nth(1)).toHaveText('8')
      await expect(page.locator('#last')).toContainText('#' + count + ' · 8 star candidates')
    }
    const { readFile } = await import('node:fs/promises')
    const original = async (id) => {
      await page.click('#history button:nth-child(' + id + ')')
      const saved = page.waitForEvent('download')
      await page.click('#save')
      const download = await saved
      expect(download.suggestedFilename()).toBe('frame-' + id + '.png')
      expect((await readFile(await download.path())).equals(Buffer.from(file, 'base64'))).toBe(true)
      await page.click('#close')
    }
    await checked()
    await original(1)
    await page.reload()
    await expect(page.locator('#error')).toContainText('Saved session')
    await page.click('#menu')
    await page.click('#restore')
    // The check of this photo can finish while its window is open.
    await page.click('#history button:nth-child(' + count + ')')
    await expect(page.locator('#detail')).toContainText('8 star candidates')
    await page.click('#close')
    await checked()
    await original(count)
    page.on('dialog', (d) => d.accept())
    // The app checks saved photos only when a result is needed. The log needs all of them.
    await page.reload()
    await expect(page.locator('#error')).toContainText('Saved session')
    await page.click('#menu')
    const log = page.waitForEvent('download')
    await page.click('#log')
    const report = JSON.parse(await readFile(await (await log).path(), 'utf8'))
    expect(report.frames.length).toBe(count)
    expect(report.frames.map((f) => f.result?.stars)).toEqual(Array(count).fill(8))
    await page.click('#clear')
    await expect(page.locator('#target')).toBeVisible()
    await page.click('#menu')
    await expect(page.locator('#sheet')).toContainText('0 local files')
  })

test('mocked camera mission saves ten unattended captures and calibration samples', async ({
  page,
}) => {
  await page.goto('/')
  await page.click('#night')
  await expect(page.locator('body')).toHaveClass(/red/)
  await page.click('#next')
  await page.fill('[name=lat]', '37')
  await page.fill('[name=lon]', '-122')
  await page.click('form button')
  await page.click('#choose')
  await page.click('[data-index="1"]')
  for (let i = 0; i < 3; i++) await page.click('#next')
  await page.click('#open')
  await page.click('#next')
  await page.click('#next')
  await page.selectOption('#delay', '3')
  await page.selectOption('#plan', '10')
  await page.click('#launch')
  await expect(page.locator('#dark')).toBeVisible({ timeout: 25000 })
  await expect(page.locator('#history button')).toHaveCount(10)
  await page.click('#dark')
  await expect(page.locator('#history button')).toHaveCount(11)
  await page.click('#flat')
  await expect(page.locator('#history button')).toHaveCount(12)
  await page.click('#review')
  await expect(page.locator('h1')).toHaveText('Your photos')
  for (const [id, name] of [
    [1, 'frame-1'],
    [11, 'frame-11'],
    [12, 'frame-12'],
  ]) {
    await page.click('#history button:nth-child(' + id + ')')
    const saved = page.waitForEvent('download')
    await page.click('#save')
    expect((await saved).suggestedFilename()).toMatch(new RegExp('^' + name + '\\.(jpg|png)$'))
    await page.click('#close')
  }
})

test('simulated orientation slip pauses capture, returns and accepts early stop', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('site', JSON.stringify({ lat: 37, lon: -122 }))
    window.heading = 0
    setInterval(() => {
      const event = new Event('deviceorientationabsolute')
      Object.assign(event, { absolute: true, alpha: window.heading, beta: 90, gamma: 0 })
      window.dispatchEvent(event)
    }, 50)
  })
  await page.goto('/')
  await page.click('#next')
  await page.click('#motion')
  await expect(page.locator('#guide')).toContainText('away')
  await page.click('#next')
  await page.click('#next')
  await page.click('#open')
  await page.click('#next')
  await page.click('#next')
  await page.selectOption('#delay', '3')
  await page.selectOption('#plan', '75')
  await page.click('#launch')
  await page.click('#more')
  await expect(page.locator('#counts')).toContainText('/85')
  await expect(page.locator('#history button').first()).toBeVisible({ timeout: 10000 })
  await page.evaluate(() => (window.heading = 10))
  await expect(page.locator('#status')).toContainText('Paused')
  const n = await page.locator('#history button').count()
  await page.waitForTimeout(500)
  await expect(page.locator('#history button')).toHaveCount(n)
  await page.evaluate(() => (window.heading = 0))
  await expect(page.locator('#history button').nth(n)).toBeVisible()
  await page.click('#stop')
  await expect(page.locator('#review')).toBeVisible()
  expect(await page.locator('#history button').count()).toBeLessThan(85)
})
