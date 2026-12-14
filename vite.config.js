import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ mode }) => {
  const local = mode === 'offline'
  const worker = fileURLToPath(new URL('src/file.worker.js', import.meta.url))
  return {
    base: './',
    resolve: { alias: { 'atlas-reader': worker + (local ? '?worker&inline' : '?worker') } },
    worker: local
      ? { format: 'iife', rollupOptions: { output: { inlineDynamicImports: true } } }
      : { format: 'es' },
    optimizeDeps: { exclude: ['h5wasm'] },
    build: {
      target: 'es2022',
      rollupOptions: { input: ['index.html', 'explore.html'] },
      ...(local && {
        outDir: 'offline',
        assetsInlineLimit: 64000,
        copyPublicDir: false,
        rollupOptions: { input: 'explore.html', output: { format: 'iife', inlineDynamicImports: true } }
      })
    }
  }
})
