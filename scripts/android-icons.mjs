// Run with node scripts/android-icons.mjs after updating public/icon.svg.
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { chromium } from '@playwright/test'

const svg = await readFile('public/icon.svg', 'utf8')
const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
const browser = await chromium.launch({channel: edge ? 'msedge' : undefined})
try {
  const page = await browser.newPage()
  await page.setContent(svg)
  const variants = [
    ['ic_launcher', 48],
    ['ic_launcher_round', 48],
    ['ic_launcher_foreground', 108],
  ]
  for (const [density, scale] of Object.entries({mdpi:1,hdpi:1.5,xhdpi:2,xxhdpi:3,xxxhdpi:4})) {
    for (const [name, dp] of variants) {
      const png = await page.evaluate(async ({name, size}) => {
        const icon = document.querySelector('svg').cloneNode(true)
        const background = icon.querySelector('rect')
        if (name === 'ic_launcher_round') background.setAttribute('rx', icon.viewBox.baseVal.width / 2)
        if (name === 'ic_launcher_foreground') {
          // Android masks the central 72 dp of each 108 dp adaptive layer.
          background.remove()
          const {x,y,width} = icon.viewBox.baseVal
          icon.setAttribute('viewBox', [x-width/4, y-width/4, width*1.5, width*1.5].join(' '))
        }
        icon.setAttribute('width', size)
        icon.setAttribute('height', size)
        const image = new Image()
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(icon.outerHTML)
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        canvas.getContext('2d').drawImage(image, 0, 0)
        return canvas.toDataURL().split(',')[1]
      }, {name, size:dp*scale})
      await writeFile(`android/app/src/main/res/mipmap-${density}/${name}.png`, Buffer.from(png,'base64'))
    }
  }
} finally {
  await browser.close()
}
