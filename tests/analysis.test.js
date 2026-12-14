import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize, combine, csvRow } from '../src/analysis.js'
import { fit, bounds, projector, hitTest, zoomAt, focusCenter, focusPath } from '../src/camera.js'

test('group summaries exclude missing measurements and distinguish missing from zero', () => {
  assert.deepEqual(summarize([2, 0, NaN, Infinity, 0, -3], [1, 1, 0, 1, 2, 1], 3), [
    { count: 0, mean: null, fraction: null },
    { count: 3, mean: -1 / 3, fraction: 2 / 3 },
    { count: 1, mean: 0, fraction: 0 }
  ])
})
test('union, subtraction and intersection preserve the old selection for undo', () => {
  const before = Uint8Array.of(1, 1, 0)
  for (const [mode, result] of [
    ['add', [1, 1, 1]],
    ['subtract', [1, 0, 0]],
    ['intersect', [0, 1, 0]]
  ]) {
    assert.deepEqual([...combine(before, Uint8Array.of(0, 1, 1), mode)], result)
    assert.deepEqual([...before], [1, 1, 0])
  }
})
test('rectangle and lasso select all depths in a rotated map', () => {
  const points = [-2, -2, 1, 0, 0, 0, 1, 0, 0, 2, 2, -1]
  const camera = fit(points, 3)
  camera.yaw = Math.PI / 2
  const project = projector(camera, 100, 100)
  assert.deepEqual(
    [
      ...hitTest(points, 3, project, [
        [45, 45],
        [55, 55]
      ])
    ],
    [0, 1, 1, 0]
  )
  assert.deepEqual(
    [
      ...hitTest(points, 3, project, [
        [35, 40],
        [65, 40],
        [50, 60]
      ])
    ],
    [0, 1, 1, 0]
  )
})
test('a small off-center box moves toward the middle throughout the fit', () => {
  const from = fit([-100, -100, 100, 100], 2)
  from.x = -40
  from.y = 20
  const to = { ...from, ...bounds([79, 69, 81, 71], 2), x: 0, y: 0 }
  const path = focusPath(from, to, 800, 800)
  let distance = Infinity
  for (let step = 0; step <= 20; step++) {
    const [x, y] = projector(path(step / 20), 800, 800)(...to.center)
    const next = Math.hypot(x - 400, y - 400)
    assert.ok(next < distance, `step ${step} moved from ${distance} to ${next} px`)
    distance = next
  }
  assert.ok(distance < 0.001)
})
test('a rotated fit includes the selected depth range and excludes outliers', () => {
  const points = [-1, -1, -20, 1, 1, 40, 999, 20, 99]
  const camera = { ...fit(points, 3), yaw: Math.PI / 2, pitch: 0.4 }
  const frame = bounds(points, 3, [1, 1, 0], camera)
  const project = projector({ ...camera, ...frame }, 300, 600)
  assert.ok(Math.abs(project(-1, -1, -20)[0] - 21) < 0.001)
  assert.ok(Math.abs(project(1, 1, 40)[0] - 279) < 0.001)
})
test('zoom keeps the point under the pointer fixed', () => {
  const camera = fit([-1, -1, 1, 1], 2)
  zoomAt(camera, 2, 43, 0)
  const p = projector(camera, 100, 100)(1, 0)
  assert.ok(Math.abs(p[0] - 93) < 0.001)
})
test('CSV protects formula-like IDs while retaining negative numbers and quoted labels', () => {
  assert.equal(csvRow(['=1+1', '"a,b"', -2, NaN]), '"\'=1+1","""a,b""",-2,\r\n')
})

test('focus tracks local expression and selection across adjacent bins without chasing distant outliers', () => {
  const points = [-12, -12, -1, 0, 1, 0, 12, 12]
  const state = { points, dims: 2, camera: fit(points, 2) }
  assert.deepEqual(focusCenter(state), [0, 0, 0])
  assert.deepEqual(focusCenter(state, [0, 1, 3, 2]), [0.5, 0, 0])
  assert.deepEqual(focusCenter({ ...state, selection: [1, 0, 1, 0] }, [0, 1, 3, 12]), [1, 0, 0])
  assert.equal(focusCenter(state, [NaN, 0, -1, Infinity]), null)
  assert.equal(focusCenter({ ...state, selection: [0, 0, 0, 0] }), null)
})

test('3D focus retains depth even if all points share one axis', () => {
  const points = [1, 3, -10, 1, 3, 9, 1, 3, 10]
  const state = { points, dims: 3, camera: fit(points, 3) }
  assert.deepEqual(focusCenter(state), [1, 3, 9.5])
})
