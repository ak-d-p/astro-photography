import { test, expect } from '@playwright/test'

async function review(page) {
  await page.goto('/')
  for (let i = 0; i < 3; i++) await page.click('#next')
  await page.click('#open')
  for (let i = 0; i < 2; i++) await page.click('#next')
  await expect(page.locator('#launch')).toBeVisible()
}

// Answers the storage request as a phone would, and counts how often the app asks.
async function answer(page, granted) {
  await page.addInitScript((result) => {
    localStorage.setItem('site', JSON.stringify({ lat: 37, lon: -122 }))
    window.requests = 0
    let kept = false
    StorageManager.prototype.persisted = async () => kept
    StorageManager.prototype.persist = async () => {
      window.requests++
      if (result === 'late') {
        await new Promise((resolve) => (window.refuse = resolve))
        return false
      }
      if (result === 'error') throw new TypeError('Not supported')
      return (kept = result)
    }
  }, granted)
}

test('granted storage protection is requested before launch and shows no warning', async ({
  page,
}) => {
  await answer(page, true)
  await review(page)
  await expect.poll(() => page.evaluate(() => window.requests)).toBe(1)
  await expect(page.locator('#unprotected')).toBeHidden()
})

for (const result of [false, 'error'])
  test(
    'storage protection answered with ' + result + ' warns but allows launch',
    async ({ page }) => {
      await answer(page, result)
      await review(page)
      await expect(page.locator('#unprotected')).toContainText('Storage not protected')
      await page.selectOption('#delay', '3')
      await page.click('#launch')
      await expect(page.locator('#history button').first()).toBeVisible({ timeout: 15000 })
      await expect(page.locator('#unprotected')).toBeVisible()
    },
  )

test('a refusal that arrives after launch still shows the warning', async ({ page }) => {
  await answer(page, 'late')
  await review(page)
  await page.selectOption('#delay', '3')
  await page.click('#launch')
  await expect(page.locator('#stop')).toBeVisible()
  await expect(page.locator('#unprotected')).toBeHidden()
  await page.evaluate(() => window.refuse())
  await expect(page.locator('#unprotected')).toBeVisible()
  await page.click('#stop')
  await expect(page.locator('#stop')).toHaveCount(0)
  await expect(page.locator('#unprotected')).toBeVisible()
})
