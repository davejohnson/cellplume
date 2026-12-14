import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4291',
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      args:
        process.platform === 'darwin'
          ? ['--use-angle=metal']
          : ['--enable-unsafe-swiftshader', '--enable-unsafe-webgpu']
    }
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4291 --strictPort',
    url: 'http://127.0.0.1:4291',
    timeout: 15000
  }
})
