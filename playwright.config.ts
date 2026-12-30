import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 45000,
  use: {
    channel: edge ? 'msedge' : undefined,
    baseURL: 'http://127.0.0.1:5173',
    viewport: {width:390, height:844},
    deviceScaleFactor:1, isMobile:true, hasTouch:true,
    locale:'zh-CN', timezoneId:'Asia/Shanghai',
    screenshot:'only-on-failure',
  },
  webServer: {
    command:'npm run dev', url:'http://127.0.0.1:5173', reuseExistingServer:true,
  },
})
