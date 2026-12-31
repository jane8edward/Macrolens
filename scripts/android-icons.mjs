// Run with node scripts/android-icons.mjs after updating public/icon.png.
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { chromium } from '@playwright/test'

const source = (await readFile('public/icon.png')).toString('base64')
const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
const browser = await chromium.launch({channel: edge ? 'msedge' : undefined})
try {
  const page = await browser.newPage()
  await page.setContent(`<img src="data:image/png;base64,${source}">`)
  const variants = [
    ['ic_launcher', 48],
    ['ic_launcher_round', 48],
    ['ic_launcher_foreground', 108],
  ]
  for (const [density, scale] of Object.entries({mdpi:1,hdpi:1.5,xhdpi:2,xxhdpi:3,xxxhdpi:4})) {
    for (const [name, dp] of variants) {
      const png = await page.evaluate(async ({name, size}) => {
        const image = document.querySelector('img')
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        const ctx = canvas.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        if (name === 'ic_launcher_foreground') {
          // Leave the outer 18 dp for Android's adaptive icon mask.
          ctx.fillStyle = '#101010'
          ctx.fillRect(0, 0, size, size)
          ctx.drawImage(image, size/6, size/6, size*2/3, size*2/3)
        } else {
          ctx.beginPath()
          ctx.roundRect(0, 0, size, size, name === 'ic_launcher_round' ? size/2 : size*.2)
          ctx.clip()
          ctx.drawImage(image, 0, 0, size, size)
        }
        return canvas.toDataURL().split(',')[1]
      }, {name, size:dp*scale})
      await writeFile(`android/app/src/main/res/mipmap-${density}/${name}.png`, Buffer.from(png,'base64'))
    }
  }
} finally {
  await browser.close()
}
