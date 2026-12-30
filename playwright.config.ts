import { defineConfig } from '@playwright/test'
export default defineConfig({
  testMatch: '**/*.spec.ts',
  timeout: 240000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4187',
    channel: process.env.CHROME_CHANNEL ?? 'chrome',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4187',
    port: 4187,
    reuseExistingServer: false,
  },
})
