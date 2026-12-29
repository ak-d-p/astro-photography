import { test, expect } from '@playwright/test'

for (const count of [10, 20, 75, 250])
  test('import, exclude, reload, export and clear ' + count, async ({ page }) => {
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
    await expect(page.locator('#counts dd').nth(1)).toHaveText(String(count), { timeout: 20000 })
    await page.click('#history button:first-child')
    await page.click('#exclude')
    await expect(page.locator('#counts dd').nth(1)).toHaveText(String(count - 1), {
      timeout: 20000,
    })
    await page.reload()
    await expect(page.locator('#error')).toContainText('Saved session')
    await page.click('#menu')
    await page.click('#restore')
    await expect(page.locator('#counts dd').nth(1)).toHaveText(String(count - 1), {
      timeout: 20000,
    })
    const download = page.waitForEvent('download')
    await page.click('#export')
    expect((await download).suggestedFilename()).toBe('night-arc-preview.png')
    page.on('dialog', (d) => d.accept())
    await page.click('#menu')
    const log = page.waitForEvent('download')
    await page.click('#log')
    const { readFile } = await import('node:fs/promises')
    const report = JSON.parse(await readFile(await (await log).path(), 'utf8'))
    expect(report.frames.length).toBe(count)
    expect(report.frames[0].meta.excluded).toBe(true)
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
  await page.click('#reveal')
  await expect(page.locator('h1')).toHaveText('Single / Stack')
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
  await expect(page.locator('#reveal')).toBeVisible()
  expect(await page.locator('#history button').count()).toBeLessThan(85)
})
