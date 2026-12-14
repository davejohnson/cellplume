import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'

test('measure full draws and cached pans at 1920 × 1440 with a GPU readback', async ({ page }) => {
  test.setTimeout(120000)
  await page.route('**/bench/*.js', (route) => {
    const module = new URL(route.request().url()).pathname.split('/').pop()
    if (!['renderer.js', 'camera.js'].includes(module)) return route.abort()
    return route.fulfill({ path: resolve('src', module), contentType: 'text/javascript' })
  })
  await page.goto('/')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  const stats = await page.evaluate(async () => {
    const { createRenderer } = await import('/bench/renderer.js')
    const { fit } = await import('/bench/camera.js')
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'width:960px;height:720px;position:absolute;left:-2000px'
    document.body.appendChild(canvas)
    const renderer = createRenderer(canvas)
    const { gl } = renderer
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const device = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'Unknown GPU'
    const result = { device }
    const lung = (await (await fetch('./catalog.json')).json()).find((d) => d.cells === 2282447)
    const data = await fetch('./maps/' + lung.id + '.bin')
    const map = await new Response(data.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    const lungPoints = new Float32Array(map, 0, lung.cells * 2)
    const pixel = new Uint8Array(4)
    function measure(points) {
      const rgba = new Uint8Array(points.length * 2)
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = ((i / 4) % 16) * 16
        rgba[i + 1] = 207
        rgba[i + 2] = 185
        rgba[i + 3] = 255
      }
      const state = { points, dims: 2, camera: fit(points, 2), rgba, size: 1.8, opacity: 0.8, depth: false }
      function draw() {
        const t = performance.now()
        renderer.render(state, 2)
        gl.readPixels(960, 720, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        return performance.now() - t
      }
      const first = draw()
      const pan = [],
        full = [],
        zoom = []
      for (let i = 0; i < 40; i++) {
        state.camera.x = i % 2 === 0 ? 40 : 0
        pan.push(draw())
      }
      state.zooming = true
      for (let i = 0; i < 40; i++) {
        state.camera.zoom = 1.05 + i / 200
        zoom.push(draw())
      }
      state.zooming = false
      for (let i = 0; i < 11; i++) {
        state.camera.zoom = i % 2 === 0 ? 1.02 : 1
        full.push(draw())
      }
      const sorted = (a) => a.sort((a, b) => a - b)
      return {
        first,
        panMedian: sorted(pan)[19],
        pan95: pan[37],
        movingZoomMedian: sorted(zoom)[19],
        redrawMedian: sorted(full)[5],
        error: gl.getError()
      }
    }
    result.heart = measure(new Float32Array(await (await fetch('./heart/map0.bin')).arrayBuffer()))
    result.lung = measure(lungPoints)
    const ten = new Float32Array(20000000)
    let seed = 9876
    for (let i = 0; i < ten.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      ten[i] = seed / 4294967296
    }
    result.synthetic10M = measure(ten)
    return result
  })
  console.log(JSON.stringify(stats))
  for (const trial of [stats.heart, stats.lung, stats.synthetic10M]) expect(trial.error).toBe(0)
})
