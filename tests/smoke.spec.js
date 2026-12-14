import { test, expect } from '@playwright/test'
import { localHeart, zarrFixture, zarr3Fixture } from './fixtures.js'
import { readFile } from 'node:fs/promises'

test('opens the saved map and searches genes', async ({ page }) => {
  await page.goto('/explore.html')
  await expect(page.locator('#loading')).toBeHidden()
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await expect(page.locator('#space')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#embedding option:checked')).toHaveText('PCA')
  await expect(page.locator('.engine')).toHaveText('WebGL 2')
  await page.screenshot({ path: 'test-results/desktop.png' })
  await page.locator('#search').fill('ttn')
  await page.locator('#search').press('Enter')
  await expect(page.locator('#geneName')).toHaveText('TTN')
  await expect(page.locator('#zoom')).toHaveText('300%')
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await expect(page.locator('#pair')).toBeVisible()
  await page.screenshot({ path: 'test-results/compare.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page.screenshot({ path: 'test-results/mobile.png' })
  const slider = page.getByRole('slider', { name: 'Map zoom' })
  await expect(slider).toBeInViewport({ ratio: 1 })
  await slider.click()
  // The midpoint is the geometric mean of 10% and 30,000%, rounded to a track pixel.
  await expect(page.locator('#zoom')).toHaveText(/^5[2-7]\d%$/)
})

test('reads local H5AD using the same heart data', async ({ page }, info) => {
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page
    .locator('#file')
    .setInputFiles(process.env.HEART_H5AD ?? (await localHeart(info.outputPath('Heart.h5ad'))))
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 })
  await expect(page.locator('#dataset')).toContainText('Heart.h5ad')
  await page.locator('#search').fill('TTN')
  await page.locator('#search').press('Enter')
  await expect(page.locator('#geneName')).toHaveText('TTN')
  await expect(page.locator('#fraction')).toHaveText('49.7% nonzero')
})

test('opens the full lung map with no expression matrix', async ({ page }) => {
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page.locator('#dataset').click()
  await page.getByText('Browse public datasets').click()
  await page.getByPlaceholder('Search datasets…').fill('Full atlas')
  await page.getByRole('button', { name: /Map ·/ }).click()
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '2282447')
  await expect(page.locator('#flat')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#space')).toBeDisabled()
  await expect(page.locator('#search')).toBeDisabled()
  await expect(page.locator('#count')).toHaveText('2,282,447')
  await page.screenshot({ path: 'test-results/lung.png' })
})

test('opens a local Zarr directory and exports selected expression with original IDs', async ({
  page
}, info) => {
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page.locator('#folder').setInputFiles(await zarrFixture(info.outputPath('example.zarr')))
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '3')
  await page.locator('#search').fill('G2')
  await page.locator('#search').press('Enter')
  await expect(page.locator('#fraction')).toHaveText('66.7% nonzero')
  await page.locator('.group').first().click()
  await expect(page.locator('#selected')).toHaveText('2 selected')
  await page.locator('#export').click()
  const download = page.waitForEvent('download')
  await page.getByText('Selected cells as CSV').click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv.split('\r\n').slice(1)).toEqual(['2,"b",0,0,"A",0', '3,"c",1,0,"A",3', ''])
})

test('a failed open preserves the prior view and the ability to search', async ({ page }) => {
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page
    .locator('#file')
    .setInputFiles({
      name: 'bad.h5ad',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('not an atlas')
    })
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('#dataset')).toContainText('Adult human heart')
  await page.locator('#search').fill('TTN')
  await page.locator('#search').press('Enter')
  await expect(page.locator('#fraction')).toHaveText('49.7% nonzero')
})

test('select, undo, redo and frame a group, then switch to PCA and export a point image', async ({
  page
}) => {
  await page.goto('/explore.html')
  await page.locator('#flat').click()
  await expect(page.locator('#embedding option:checked')).toHaveText('UMAP')
  await page.locator('.group').first().click()
  await expect(page.locator('#selected')).toHaveText('125,289 selected')
  await page.keyboard.press('Control+z')
  await expect(page.locator('#selection')).toBeHidden()
  await page.keyboard.press('Control+Shift+z')
  await expect(page.locator('#selected')).toHaveText('125,289 selected')
  await page.locator('#frame').click()
  await page.locator('#space').click()
  await expect(page.locator('#space')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#selected')).toHaveText('125,289 selected')
  await page.locator('#clear').click()
  await page.mouse.move(900, 450)
  await page.mouse.down()
  await page.mouse.move(1000, 480, { steps: 4 })
  await page.mouse.up()
  await page.screenshot({ path: 'test-results/pca.png' })
  await page.locator('#vr').click()
  await expect(page.getByText('VR unavailable')).toBeVisible()
  await page.locator('#dismiss').click()
  await page.locator('#export').click()
  const download = page.waitForEvent('download')
  await page.getByText('Map as PNG').click()
  const png = await readFile(await (await download).path())
  expect(png.readUInt32BE(16)).toEqual(2 * (await page.locator('#map').evaluate((c) => c.clientWidth)))
  expect(png.length).toBeGreaterThan(50000)
})

test('direct file launch opens the heart map and reads a local H5AD with no server', async ({
  page
}, info) => {
  const { pathToFileURL } = await import('node:url')
  const external = []
  page.on('request', (req) => {
    if (req.url().startsWith('http')) external.push(req.url())
  })
  await page.goto(pathToFileURL('offline/index.html').href)
  await expect(page.locator('#space')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.engine')).toHaveText('WebGL 2')
  await page.locator('#flat').click()
  await expect(page.locator('.engine')).toHaveText('WebGPU')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page.locator('#search').fill('TTN')
  await page.locator('#search').press('Enter')
  await expect(page.locator('#fraction')).toHaveText('49.7% nonzero')
  await page.locator('#file').setInputFiles(await localHeart(info.outputPath('Heart.h5ad')))
  await expect(page.locator('#dataset')).toContainText('Heart.h5ad')
  expect(external).toEqual([])
})

test('Zarr 3 map-only data displays stored numeric annotation values', async ({ page }, info) => {
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page.locator('#folder').setInputFiles(await zarr3Fixture(info.outputPath('v3.zarr')))
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '4')
  await expect(page.locator('#fraction')).toHaveText('75.0% nonzero')
  await expect(page.locator('#max')).toHaveText('3')
  await expect(page.locator('#search')).toBeDisabled()
})
