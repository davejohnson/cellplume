import { test, expect } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import { serveRenderModules } from './render-modules.js'

test('measure full draws and cached pans at 1920 × 1440 with a GPU readback', async ({ page }) => {
  // Software WebGL alone took over six seconds per 10M redraw on the Linux runner.
  test.setTimeout((process.platform === 'linux' ? 30 : 5) * 60 * 1000)
  page.on('console', (message) => {
    if (message.text().startsWith('Benchmark ')) console.log(message.text())
  })
  await serveRenderModules(page)
  const clustered = existsSync('scale10000000.bin')
  if (clustered) {
    const input = readFileSync('scale10000000.bin')
    expect(crc32(input.subarray(0, 80000000))).toBe(3631270508)
    expect(crc32(Float32Array.from(input.subarray(80000000)))).toBe(2967830386)
    // Keep binary transfers small. Sending the 90 MB fixture in one DevTools message closed Chromium.
    await page.route('**/bench/clustered/*', (route) => {
      const start = Number(new URL(route.request().url()).pathname.split('/').pop())
      return route.fulfill({ body: input.subarray(start, start + 5000000) })
    })
  }
  expect(crc32(readFileSync('public/heart/map0.bin'))).toBe(4089730386)
  expect(crc32(Float32Array.from(readFileSync('public/heart/field0.bin')))).toBe(1139091282)
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  const stats = await page.evaluate(async (clustered) => {
    const { createRenderer } = await import('/bench/renderer.js')
    const { fit } = await import('/bench/camera.js')
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'width:960px;height:720px;position:absolute;left:-2000px'
    document.body.appendChild(canvas)
    const renderer = createRenderer(canvas)
    const { gl } = renderer
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const device = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'Unknown GPU'
    const { createGridRenderer, initWebGPU } = await import('/bench/webgpu.js')
    const { pixelReader } = await import('/bench/readback.js')
    const errors = []
    const gpu = await initWebGPU((error) => errors.push(error.message))
    const gridCanvas = canvas.cloneNode()
    document.body.appendChild(gridCanvas)
    const grid = createGridRenderer(gridCanvas, gpu)
    const read = pixelReader(gridCanvas, gpu)
    const { architecture, vendor, isFallbackAdapter } = gpu.device.adapterInfo
    const result = { device, architecture, vendor, isFallbackAdapter, errors }
    const lung = (await (await fetch('./catalog.json')).json()).find((d) => d.cells === 2282447)
    const data = await fetch('./maps/' + lung.id + '.bin')
    const map = await new Response(data.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    const lungPoints = new Float32Array(map, 0, lung.cells * 2)
    const pixel = new Uint8Array(4)
    async function measure(input, points, codes) {
      const rgba = new Uint8Array(points.length * 2)
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = (codes ? codes[i / 4] : (i / 4) % 16) * 9
        rgba[i + 1] = 207
        rgba[i + 2] = 185
        rgba[i + 3] = 255
      }
      const state = { points, dims: 2, camera: fit(points, 2), rgba, size: 1.8, opacity: 0.8, depth: false }
      const series = { webgl: {}, webgpu: {} }
      async function sample(name, count, update) {
        const times = { webgl: [], webgpu: [] }
        for (let i = 0; i < count; i++) {
          update(i)
          for (const mode of i % 2 ? ['webgpu', 'webgl'] : ['webgl', 'webgpu']) {
            const t = performance.now()
            if (mode === 'webgl') {
              renderer.render(state, 2)
              gl.readPixels(960, 720, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
            } else {
              grid.render(state, 2)
              await read(960, 720)
            }
            times[mode].push(performance.now() - t)
          }
        }
        if (name === 'warmup') return
        for (const [mode, values] of Object.entries(times)) {
          values.sort((a, b) => a - b)
          const median = (values[Math.floor(count / 2)] + values[Math.floor((count - 1) / 2)]) / 2
          series[mode][name] = +median.toFixed(2)
          if (count > 1) series[mode][name + '95'] = +values[Math.ceil(count * 0.95) - 1].toFixed(2)
        }
        console.log(
          'Benchmark ' +
            input +
            ' ' +
            name +
            ' (ms) WebGL ' +
            series.webgl[name] +
            ', WebGPU ' +
            series.webgpu[name]
        )
      }
      await sample('first', 1, () => {})
      await sample('pan', 40, (i) => {
        state.camera.x = i % 2 === 0 ? 40 : 0
      })
      state.zooming = true
      await sample('zoom', 40, (i) => {
        state.camera.zoom = 1.05 + i / 200
      })
      state.zooming = false
      // Match the native harness's 40 changes in world space after a warm-up.
      const start = state.camera.center[0]
      state.camera.zoom = 1
      await sample('warmup', 1, () => {})
      await sample('redraw', 40, (i) => {
        state.camera.zoom = 1 + (i + 1) * 0.002
        state.camera.center[0] = start + (i + 1) * 0.003
      })
      return { ...series, error: gl.getError() }
    }
    const load = async (path) => (await fetch(path)).arrayBuffer()
    result.heart = await measure(
      'heart',
      new Float32Array(await load('./heart/map0.bin')),
      new Uint8Array(await load('./heart/field0.bin'))
    )
    result.lung = await measure('lung', lungPoints)
    const ten = new Float32Array(20000000)
    let seed = 9876
    for (let i = 0; i < ten.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      ten[i] = seed / 4294967296
    }
    result.synthetic10M = await measure('uniform 10M', ten)
    if (clustered) {
      const input = new ArrayBuffer(90000000)
      const bytes = new Uint8Array(input)
      for (let i = 0; i < bytes.length; i += 5000000)
        bytes.set(new Uint8Array(await load('/bench/clustered/' + i)), i)
      result.clustered10M = await measure(
        'clustered 10M',
        new Float32Array(input, 0, 20000000),
        new Uint8Array(input, 80000000)
      )
    }
    grid.destroy()
    gpu.device.destroy()
    return result
  }, clustered)
  console.log(JSON.stringify(stats))
  expect(stats.errors).toEqual([])
  for (const trial of [stats.heart, stats.lung, stats.synthetic10M]) expect(trial.error).toBe(0)
  if (clustered) expect(stats.clustered10M.error).toBe(0)
})
