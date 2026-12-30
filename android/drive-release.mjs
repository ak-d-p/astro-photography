// Drives the installed release APK on an emulator through its real web view:
// open the camera, take photos, save all originals, restart. Run it from the repo root.
// The emulator image must be a userdebug build, because only that lets tools attach to
// the web view of an app that is not debuggable.
import { _android as android, expect } from '@playwright/test'

const pkg = 'app.nightarc.field'
const [device] = await android.devices()
const shell = async (command) => (await device.shell(command)).toString().trim()

async function start() {
  await shell('am force-stop ' + pkg)
  console.log(await shell('am start -W -n ' + pkg + '/.MainActivity'))
  const view = await device.webView({ pkg })
  const page = await view.page()
  page.setDefaultTimeout(30000)
  await page.waitForSelector('#target')
  return page
}

try {
  const flags = await shell('dumpsys package ' + pkg + ' | grep -m1 -i "flags=\\["')
  console.log(flags)
  expect(flags).toContain('HAS_CODE')
  expect(flags).not.toContain('DEBUGGABLE')
  for (const name of ['CAMERA', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'])
    await shell('pm grant ' + pkg + ' android.permission.' + name)

  let page = await start()
  // Android writes localStorage late, so a forced stop here would lose the site. Reload instead.
  await page.evaluate(() => localStorage.setItem('site', JSON.stringify({ lat: 0, lon: 0 })))
  await page.reload()
  await page.waitForSelector('#next')
  for (let i = 0; i < 3; i++) await page.click('#next')
  await page.click('#open')
  await expect(page.locator('#caption')).toContainText('RAW + JPEG', { timeout: 60000 })
  await page.click('#next')
  await page.click('#next')
  await page.selectOption('#delay', '3')
  await page.selectOption('#plan', '10')
  await page.click('#launch')
  await expect(page.locator('#history button').nth(1)).toBeVisible({ timeout: 90000 })
  await page.click('#stop')
  await expect(page.locator('#dark')).toBeVisible({ timeout: 60000 })
  await expect(page.locator('#last')).toContainText('RAW saved', { timeout: 60000 })
  const count = await page.locator('#history button').count()
  console.log(count + ' photos · ' + (await page.textContent('#last')))

  // A restart must keep the photos and must not need a check of each one.
  page = await start()
  await expect(page.locator('#error')).toContainText('Saved session')
  await page.click('#menu')
  await expect(page.locator('#sheet')).toContainText(count + ' local files')
  await page.click('#restore')
  await expect(page.locator('#counts dd').nth(2)).toHaveText('0', { timeout: 60000 })
  await page.click('#all')
  await expect(page.locator('#savestop')).toHaveText('Done', { timeout: 120000 })
  console.log(await page.textContent('#saving'))
  const files = (await shell('find "/sdcard/Documents/Night Arc" -type f')).split('\n')
  console.log(files.join('\n'))
  for (const type of ['.jpg', '.dng'])
    expect(files.filter((f) => f.endsWith(type))).toHaveLength(count)
} catch (err) {
  console.log(await shell('logcat -d | grep -E "AndroidRuntime|Capacitor|chromium" | tail -80'))
  throw err
} finally {
  await device.close()
}
