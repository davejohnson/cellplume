import { test, expect } from '@playwright/test'
import { serveRenderModules } from './render-modules.js'

test('a zoom settles to a fresh render and a cached translation keeps the same pixels', async ({ page }) => {
  await serveRenderModules(page)
  await page.goto('/explore.html')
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

test('3D zoom previews reuse a frame and settle to a full depth-tested draw', async ({ page }) => {
  test.setTimeout(120000)
  await serveRenderModules(page)
  await page.goto('/explore.html')
  const result = await page.evaluate(async () => {
    const { createRenderer } = await import('/bench/renderer.js')
    const { fit } = await import('/bench/camera.js')
    const points = new Float32Array(await (await fetch('./heart/map1.bin')).arrayBuffer())
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'width:960px;height:720px;position:absolute;left:-2000px'
    document.body.append(canvas)
    const { gl, render } = createRenderer(canvas)
    const state = {
      points,
      dims: 3,
      camera: fit(points, 3),
      depth: true,
      rgba: new Uint8Array((points.length / 3) * 4).fill(255),
      size: 1.8,
      opacity: 0.8
    }
    const pixel = new Uint8Array(4)
    function median(zooming) {
      state.zooming = zooming
      const samples = []
      for (let i = 0; i <= 21; i++) {
        state.camera.zoom = 1 + i / 100
        const start = performance.now()
        render(state, 2)
        gl.readPixels(960, 720, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        if (i) samples.push(performance.now() - start)
      }
      return samples.sort((a, b) => a - b)[10]
    }
    function pixels() {
      const out = new Uint8Array(canvas.width * canvas.height * 4)
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, out)
      return out
    }
    const full = median(false)
    const reference = pixels()
    const preview = median(true)
    const moving = pixels()
    state.zooming = false
    render(state, 2)
    const settled = pixels()
    return {
      full,
      preview,
      visible: reference.some((v, i) => i % 4 === 0 && v > 100),
      reused: moving.some((v, i) => v !== reference[i]),
      exact: settled.every((v, i) => v === reference[i]),
      error: gl.getError()
    }
  })
  console.log('slider timings (ms)', JSON.stringify(result))
  expect(result).toMatchObject({ visible: true, reused: true, exact: true, error: 0 })
})
