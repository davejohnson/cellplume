import { test, expect } from '@playwright/test'

async function useUMAP(page) {
  await page.locator('#flat').click()
  await expect(page.locator('#embedding option:checked')).toHaveText('UMAP')
}

test('pin and compare gene summaries and select nonzero cells', async ({ page }) => {
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  for (const name of ['TTN', 'MYH7']) {
    await page.getByRole('searchbox', { name: 'Search genes' }).fill(name)
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.locator('#geneName')).toHaveText(name)
    await page.getByRole('button', { name: 'Pin', exact: true }).click()
  }
  await page.getByText('Compare by group').click()
  await expect(page.locator('tr')).toHaveCount(28)
  await page.getByText('Show heatmap').click()
  await expect(page.locator('td').first()).not.toBeEmpty()
  await page.locator('th').getByText('TTN').click()
  await expect(page.locator('#fraction')).toHaveText('49.7% nonzero')
  await page.locator('#fraction').click()
  await expect(page.locator('#selected')).toHaveText('241,824 selected')
})
test('drag a box to select and clear, and wheel to zoom', async ({ page }) => {
  await page.goto('/explore.html')
  await useUMAP(page)
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page.getByRole('button', { name: 'Box select' }).click()
  await page.mouse.move(680, 125)
  await page.mouse.down()
  await page.mouse.move(990, 346, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('#selected')).toHaveText(/^[1-9][0-9,]* selected/)
  await page.locator('#clear').click()
  await expect(page.locator('#selectedCount')).toHaveText('0 selected')
  await page.mouse.wheel(0, -200)
  await expect(page.locator('#zoom')).not.toHaveText('100%')
})

test('inspect a cell, open its gene profile, then plot two expression columns', async ({ page }) => {
  await page.goto('/explore.html')
  await useUMAP(page)
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  // The cluster label is clickable. Inspect a point just above it.
  await page.mouse.click(850, 165)
  await expect(page.locator('#zoom')).toHaveText('300%')
  const map = await page.locator('#map').boundingBox()
  // The rounded percentage can reach 300% one frame before the point settles.
  await expect
    .poll(async () => {
      const marker = await page.locator('.marker:visible').boundingBox()
      const dx = marker.x + marker.width / 2 - map.x - map.width / 2
      const dy = marker.y + marker.height / 2 - map.y - map.height / 2
      return Math.max(Math.abs(dx), Math.abs(dy))
    })
    .toBeLessThan(1)
  await page.getByText('View gene values').click()
  await expect(page.locator('#content .group')).toHaveCount(24)
  await page.locator('#content .group').filter({ hasText: 'TTN' }).click()
  await expect(page.locator('#geneName')).toHaveText('TTN')
  await page.locator('#embedding').selectOption({ label: 'Custom scatter' })
  await page.getByLabel('X', { exact: true }).fill('TTN')
  await page.getByLabel('Y', { exact: true }).fill('MYH7')
  await page.getByText('Plot cells').click()
  await expect(page.locator('#axes')).toContainText('MYH7')
  await expect(page.locator('#axes')).toContainText('TTN')
})

test('mobile controls are visible and a nonmatching gene search is recoverable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await expect(page.locator('#expand')).toHaveText('Cell types')
  await page.locator('#expand').click()
  await expect(page.locator('aside')).toBeVisible()
  await page.locator('.group').first().click()
  await expect(page.locator('aside')).toBeHidden()
  await expect(page.locator('#zoom')).toHaveText('300%')
  await page.locator('#search').fill('absent')
  await expect(page.getByText('No match among 24 genes in this dataset.')).toBeVisible()
  await page.locator('#search').fill('TTN')
  await page.locator('#search').press('Enter')
  await expect(page.locator('#geneName')).toHaveText('TTN')
  await page.locator('#expand').click()
  await expect(page.locator('#fraction')).toHaveText('49.7% nonzero')
})

test('map labels and group rows zoom to the cluster while keeping every selected cell', async ({ page }) => {
  await page.goto('/explore.html')
  await useUMAP(page)
  const label = page.locator('button.caption').filter({ hasText: 'Fibroblast' })
  await label.click()
  await expect(page.locator('#zoom')).toHaveText('300%')
  await expect(page.locator('#selected')).toHaveText('59,341 selected')
  const rect = await page.locator('#map').boundingBox()
  const focused = await label.boundingBox()
  expect(Math.abs(focused.x + focused.width / 2 - rect.x - rect.width / 2)).toBeLessThan(15)
  expect(Math.abs(focused.y + focused.height / 2 - rect.y - rect.height / 2)).toBeLessThan(15)
  await page.locator('#fit').click()
  await expect(page.locator('#zoom')).toHaveText('100%')
  await page.locator('#groups .group').first().click()
  await expect(page.locator('#selected')).toHaveText('125,289 selected')
  await expect(page.locator('#zoom')).toHaveText('300%')
  await page.locator('#frame').click()
  await expect(page.locator('#zoom')).toHaveText('100%')
  await expect(page.locator('#selected')).toHaveText('125,289 selected')
})

test('gene focus follows TTN in both linked maps without selecting or filtering rows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/explore.html')
  await useUMAP(page)
  await page.locator('#compare').click()
  await expect(page.locator('#pair')).toBeVisible()
  await expect(page.locator('#zoom')).toHaveText('100%')
  await page.locator('#geneName').click()
  await expect(page.locator('#zoom')).toHaveText('300%')
  await expect(page.locator('#selectedCount')).toHaveText('0 selected')
  await expect(page.locator('#fraction')).toHaveText('49.7% nonzero')
  for (const view of await page.locator('.view').all()) {
    const r = await view.boundingBox()
    const t = await view.locator('.caption').filter({ hasText: 'Ventricular myocyte' }).boundingBox()
    expect(Math.abs(t.x + t.width / 2 - r.x - r.width / 2)).toBeLessThan(40)
    expect(Math.abs(t.y + t.height / 2 - r.y - r.height / 2)).toBeLessThan(60)
  }
  await page.keyboard.press('0')
  await expect(page.locator('#zoom')).toHaveText('100%')
})

async function openWithPausedClock(page, flat = false) {
  await page.clock.install({ time: new Date('2026-12-14T12:00:00Z') })
  await page.goto('/explore.html')
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  if (flat) await useUMAP(page)
  await page.clock.pauseAt(new Date('2026-12-14T12:01:00Z'))
}

test('drag and Fit map each cancel an in-progress zoom without a late jump', async ({ page }) => {
  await openWithPausedClock(page)
  await page.locator('#groups .group').first().click()
  await page.clock.fastForward(120)
  const zoom = page.locator('#zoom')
  const partial = await zoom.textContent()
  expect(parseInt(partial)).toBeGreaterThan(100)
  expect(parseInt(partial)).toBeLessThan(250)
  await page.mouse.move(670, 470)
  await page.mouse.down()
  await page.mouse.move(715, 470)
  await page.mouse.up()
  await page.clock.fastForward(500)
  await expect(zoom).toHaveText(partial)
  await page.locator('#groups .group').nth(1).click()
  await page.clock.fastForward(120)
  await page.locator('#fit').click()
  await page.clock.fastForward(500)
  await expect(zoom).toHaveText('100%')
  await expect(page.locator('#selected')).toHaveText('77,856 selected')
})

test('switching genes pulls back to the overview and restores the same detail', async ({ page }) => {
  await openWithPausedClock(page, true)
  const zoom = page.locator('#zoom')
  async function choose(name) {
    await page.locator('#search').fill(name)
    await page.locator('#results').getByRole('button', { name, exact: true }).click()
    await expect(page.locator('#geneName')).toHaveText(name)
  }
  await choose('TTN')
  await page.clock.fastForward(650)
  await expect(zoom).toHaveText('300%')
  await choose('PECAM1')
  await page.clock.fastForward(240)
  expect(parseInt(await zoom.textContent())).toBeLessThan(110)
  await expect(page.locator('.caption').filter({ hasText: 'Fibroblast' })).toBeVisible()
  await page.clock.fastForward(410)
  await expect(zoom).toHaveText('300%')
  await expect(page.locator('.caption').filter({ hasText: 'Capillary endothelial cell' })).toBeVisible()

  await page.locator('#in').click()
  await page.clock.fastForward(50)
  await expect(zoom).toHaveText('405%')
  await choose('TTN')
  await page.clock.fastForward(150)
  await choose('PECAM1')
  await page.clock.fastForward(650)
  await expect(zoom).toHaveText('405%')
  await expect(page.locator('.caption').filter({ hasText: 'Capillary endothelial cell' })).toBeVisible()
  await page.locator('#fit').click()
  await page.clock.fastForward(50)
  await expect(zoom).toHaveText('100%')
  await choose('MYH7')
  await page.clock.fastForward(650)
  await expect(zoom).toHaveText('300%')
  await expect(page.locator('.caption').filter({ hasText: 'Ventricular myocyte' })).toBeVisible()
  await expect(page.locator('#selectedCount')).toHaveText('0 selected')
})

test('a clicked cell moves straight toward center throughout the zoom out and back', async ({ page }) => {
  await openWithPausedClock(page, true)
  const map = await page.locator('#map').boundingBox()
  const marker = page.locator('.marker:visible')
  async function sample(ms) {
    await page.clock.fastForward(ms)
    const rect = await marker.boundingBox()
    const x = rect.x + rect.width / 2 - map.x - map.width / 2
    const y = rect.y + rect.height / 2 - map.y - map.height / 2
    const zoom = parseInt(await page.locator('#zoom').textContent())
    return { x, y, distance: Math.hypot(x, y), zoom }
  }

  await page.mouse.click(850, 165)
  await page.clock.fastForward(650)
  // A manual pan adds a screen offset to the previous cell's map coordinates.
  await page.mouse.move(670, 470)
  await page.mouse.down()
  await page.mouse.move(750, 510)
  await page.mouse.up()
  await page.clock.fastForward(50)
  await page.mouse.click(985, 525)
  const start = await sample(16)
  expect(start.distance).toBeGreaterThan(80)
  const outbound = await sample(134)
  const before = await sample(90)
  const after = await sample(60)
  const inbound = await sample(105)
  const end = await sample(245)
  let previous = start
  for (const frame of [outbound, before, after, inbound, end]) {
    const deviation = Math.abs(start.x * frame.y - start.y * frame.x) / start.distance
    expect(deviation).toBeLessThan(1)
    expect(frame.distance).toBeLessThan(previous.distance - 1)
    previous = frame
  }
  expect(before.zoom).toBeLessThan(outbound.zoom)
  // The next cell is nearby. Keep its neighborhood in view at the widest point.
  expect(before.zoom).toBeGreaterThan(240)
  expect(inbound.zoom).toBeGreaterThan(after.zoom)
  expect(end.zoom).toBe(300)
  expect(end.distance).toBeLessThan(1)
})

test('clicking a second cell keeps the detail level with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/explore.html')
  await useUMAP(page)
  await expect(page.locator('#map')).toHaveAttribute('data-rows', '486134')
  await page.mouse.click(850, 165)
  await expect(page.locator('#zoom')).toHaveText('300%')
  const cell = page.locator('#inspect strong').first()
  const first = await cell.textContent()
  await page.mouse.click(905, 485)
  await expect(cell).toBeVisible()
  await expect(cell).not.toHaveText(first)
  await expect(page.locator('#zoom')).toHaveText('300%')
})
