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
        process.platform === 'linux'
          ? [
              // Use the same software Vulkan driver for compositing and WebGPU.
              '--enable-gpu',
              '--enable-features=Vulkan',
              '--use-vulkan=swiftshader',
              '--use-angle=swiftshader',
              '--enable-unsafe-swiftshader',
              '--enable-unsafe-webgpu'
            ]
          : process.platform === 'darwin'
            ? ['--use-angle=metal']
            : []
    }
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4291 --strictPort',
    url: 'http://127.0.0.1:4291',
    timeout: 15000
  }
})
