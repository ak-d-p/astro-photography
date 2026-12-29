// Rasterise Night Arc's own header mark for the native app projects.
import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const page = await browser.newPage()
const svg = readFileSync('index.html', 'utf8').match(/<svg width="37"[^]*?<\/svg>/)[0]
await page.setContent(svg)
const cache = new Map()
async function icon(path, size, fraction) {
  const key = size + '-' + fraction
  if (!cache.has(key)) {
    cache.set(
      key,
      await page.evaluate(
        ({ size, fraction }) => {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = size
          const ctx = canvas.getContext('2d', { alpha: false })
          ctx.fillStyle = '#060708'
          ctx.fillRect(0, 0, size, size)
          ctx.translate(size / 2, size / 2)
          ctx.scale((size * fraction) / 40, (size * fraction) / 40)
          ctx.translate(-20, -16)
          const [arc, star] = [...document.querySelectorAll('path')].map(
            (p) => new Path2D(p.getAttribute('d')),
          )
          ctx.lineWidth = 2.5
          ctx.strokeStyle = ctx.fillStyle = '#eeeeee'
          ctx.stroke(arc)
          ctx.strokeStyle = '#060708'
          ctx.stroke(star)
          ctx.fill(star)
          return canvas.toDataURL().split(',')[1]
        },
        { size, fraction },
      ),
    )
  }
  writeFileSync(path, Buffer.from(cache.get(key), 'base64'))
}
const android = 'android/app/src/main/res'
for (const [density, dp] of Object.entries({
  mdpi: 1,
  hdpi: 1.5,
  xhdpi: 2,
  xxhdpi: 3,
  xxxhdpi: 4,
})) {
  const base = android + '/mipmap-' + density + '/ic_launcher'
  await icon(base + '.png', 48 * dp, 0.7)
  await icon(base + '_round.png', 48 * dp, 0.7)
  await icon(base + '_foreground.png', 108 * dp, 0.54)
}
for (const dir of readdirSync(android).filter((dir) => /^drawable(-land|-port|$)/.test(dir))) {
  await icon(android + '/' + dir + '/splash.png', 512, 0.14)
}
const ios = 'ios/App/App/Assets.xcassets/'
await icon(ios + 'AppIcon.appiconset/AppIcon-512@2x.png', 1024, 0.68)
for (const name of readdirSync(ios + 'Splash.imageset').filter((n) => n.endsWith('.png'))) {
  await icon(ios + 'Splash.imageset/' + name, 1024, 0.13)
}
await browser.close()
