import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'

test('a zoom settles to a fresh render and a cached translation keeps the same pixels', async ({ page }) => {
  for (const name of ['camera', 'renderer']) {
    await page.route('**/bench/' + name + '.js', (route) =>
      route.fulfill({ path: resolve('src/' + name + '.js'), contentType: 'text/javascript' })
    )
  }
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const { createRenderer } = await import('/bench/renderer.js')
    const { fit } = await import('/bench/camera.js')
    const points = new Float32Array(await (await fetch('./heart/map0.bin')).arrayBuffer())
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'width:480px;height:360px;position:absolute;left:-1000px'
    document.body.append(canvas)
    const { gl, render } = createRenderer(canvas)
    const state = {
      points,
      dims: 2,
      camera: fit(points, 2),
      rgba: new Uint8Array(points.length * 2).fill(255),
      size: 2,
      opacity: 0.8,
      depth: false
    }
    function pixels() {
      render(state, 1)
      const out = new Uint8Array(480 * 360 * 4)
      gl.readPixels(0, 0, 480, 360, gl.RGBA, gl.UNSIGNED_BYTE, out)
      return out
    }
    function difference(a, b) {
      return a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length
    }
    const initial = pixels()
    state.camera.x = 42
    const pan = pixels()
    state.camera.center = [...state.camera.center]
    const fresh = pixels()
    state.zooming = true
    state.camera.zoom = 1.2
    const moving = pixels()
    state.zooming = false
    const settled = pixels()
    state.camera.center = [...state.camera.center]
    return {
      pan: difference(pan, fresh),
      change: difference(initial, pan),
      zoom: difference(moving, settled),
      settled: difference(settled, pixels())
    }
  })
  expect(result.change).toBeGreaterThan(10)
  expect(result.pan).toBeLessThan(0.1)
  expect(result.zoom).toBeGreaterThan(0.1)
  expect(result.settled).toBe(0)
})
