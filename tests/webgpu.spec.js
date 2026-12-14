import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { serveRenderModules } from './render-modules.js'

test('switches between priority and blended maps, retaining the selection and linked views', async ({
  page
}) => {
  await page.goto('/explore.html')
  await page.locator('#flat').click()
  const engine = page.locator('.engine')
  await expect(engine).toHaveText('WebGPU')
  await page.locator('.group').first().click()
  await page.locator('#compare').click()
  await expect(page.locator('canvas.grid:visible')).toHaveCount(2)
  await page.locator('#blend').check()
  await expect(engine).toHaveText('WebGL 2')
  await expect(page.locator('canvas.grid:visible')).toHaveCount(0)
  await page.locator('#resetDisplay').click()
  await expect(engine).toHaveText('WebGPU')
  await page.locator('#space').click()
  await expect(engine).toHaveText('WebGL 2')
  await expect(page.locator('#blend')).toBeHidden()
  await page.locator('#flat').click()
  await expect(engine).toHaveText('WebGPU')
  await expect(page.locator('#selected')).toHaveText('125,289 selected')
  await expect(page.locator('#error')).toBeHidden()
})

test('exports the WebGPU point layer at double resolution', async ({ page }) => {
  await page.goto('/explore.html')
  await page.locator('#flat').click()
  await expect(page.locator('.engine')).toHaveText('WebGPU')
  await page.locator('#export').click()
  const download = page.waitForEvent('download')
  await page.getByText('Map as PNG').click()
  const png = await readFile(await (await download).path())
  expect(png.readUInt32BE(16)).toEqual(2 * (await page.locator('#map').evaluate((c) => c.clientWidth)))
  expect(png.length).toBeGreaterThan(50000)
})

test('a browser without WebGPU can select heart cells with WebGL', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))
  await page.goto('/explore.html')
  await page.locator('#flat').click()
  await expect(page.locator('.engine')).toHaveText('WebGL 2')
  await expect(page.locator('#blend')).toBeHidden()
  await page.locator('.group').first().click()
  await expect(page.locator('#selected')).toHaveText('125,289 selected')
  await expect(page.locator('#error')).toBeHidden()
})

test('a GPU error restores the same selection on the WebGL map', async ({ page }) => {
  await page.goto('/explore.html')
  await page.locator('#flat').click()
  await expect(page.locator('.engine')).toHaveText('WebGPU')
  await page.locator('.group').first().click()
  await page.locator('canvas.grid:visible').evaluate(async (canvas) => {
    const { device } = canvas.getContext('webgpu').getConfiguration()
    // Writing without COPY_DST triggers a real device validation error.
    const readOnly = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM })
    device.queue.writeBuffer(readOnly, 0, new Uint32Array(1))
    await device.queue.onSubmittedWorkDone()
  })
  await expect(page.locator('#error')).toContainText('WebGPU failed. Using WebGL 2.')
  await expect(page.locator('.engine')).toHaveText('WebGL 2')
  await expect(page.locator('#selected')).toHaveText('125,289 selected')
  await expect(page.locator('canvas.grid:visible')).toHaveCount(0)
})

test('higher intensity wins a pixel, with deterministic ties, even after a cached pan and recolor', async ({
  page
}) => {
  await serveRenderModules(page)
  await page.goto('/explore.html')
  const pixels = await page.evaluate(async () => {
    const { createGridRenderer, initWebGPU } = await import('/bench/webgpu.js')
    const { pixelReader } = await import('/bench/readback.js')
    const { fit } = await import('/bench/camera.js')
    const errors = []
    const gpu = await initWebGPU((e) => errors.push(e.message))
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'width:128px;height:112px;position:absolute;left:-2000px'
    document.body.append(canvas)
    const renderer = createGridRenderer(canvas, gpu)
    const read = pixelReader(canvas, gpu)
    const points = new Float32Array([0, 0, 0, 0, 0, 0])
    const state = {
      camera: fit(points, 2),
      points,
      dims: 2,
      size: 1,
      opacity: 1,
      rgba: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 80, 0, 0, 255, 30])
    }
    function pixel(x, y) {
      renderer.render(state, 1)
      return read(x, y)
    }
    const stronger = await pixel(64, 56)
    state.camera.x = 12
    state.camera.y = -8
    const moved = await pixel(76, 48)
    const empty = await pixel(64, 56)
    state.rgba = new Uint8Array([255, 0, 0, 30, 0, 255, 0, 255, 0, 0, 255, 30])
    const selected = await pixel(76, 48)
    state.rgba = state.rgba.slice()
    state.rgba[11] = 255
    const tied = await pixel(76, 48)
    canvas.style.width = '200px'
    const resized = await pixel(112, 48)
    renderer.destroy()
    gpu.device.destroy()
    return { stronger, moved, empty, selected, tied, resized, errors }
  })
  expect(pixels).toEqual({
    stronger: [255, 0, 0, 255],
    moved: [255, 0, 0, 255],
    empty: [16, 18, 22, 255],
    selected: [0, 255, 0, 255],
    tied: [0, 0, 255, 255],
    resized: [0, 0, 255, 255],
    errors: []
  })
})
