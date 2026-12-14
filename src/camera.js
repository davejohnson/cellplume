export function bounds(points, dims, mask) {
  const lo = [Infinity, Infinity, dims === 3 ? Infinity : 0]
  const hi = lo.map((v) => -v)
  for (let i = 0; i < points.length; i += dims) {
    if (mask && !mask[i / dims]) continue
    for (let j = 0; j < dims; j++) {
      const value = points[i + j]
      if (!Number.isFinite(value)) throw Error('Map coordinates must be finite.')
      if (value < lo[j]) lo[j] = value
      if (value > hi[j]) hi[j] = value
    }
  }
  if (!Number.isFinite(lo[0])) throw Error('No points to frame.')
  const span = hi.map((v, i) => v - lo[i])
  return { center: hi.map((v, i) => (v + lo[i]) / 2), span }
}

export function fit(points, dims, mask) {
  return { ...bounds(points, dims, mask), x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0 }
}

export function zoomAt(camera, factor, x, y) {
  const zoom = Math.max(0.1, Math.min(camera.zoom * factor, 300))
  const ratio = zoom / camera.zoom
  camera.x = x - (x - camera.x) * ratio
  camera.y = y - (y - camera.y) * ratio
  camera.zoom = zoom
}

export function rotation({ yaw, pitch }) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    a = Math.cos(pitch),
    b = Math.sin(pitch)
  return [c, 0, s, s * b, a, -c * b, -s * a, b, a * c]
}

export function projection(camera, width, height, depth) {
  const [sx, sy, sz] = camera.span
  const scale = 0.86 * camera.zoom * Math.min(width / (sx || 1), height / (sy || 1))
  const r = rotation(camera)
  const x = camera.independent ? (1.72 * camera.zoom) / (sx || 1) : (2 * scale) / width
  const y = camera.independent ? (1.72 * camera.zoom) / (sy || 1) : (2 * scale) / height
  const z = depth ? -1.8 / (Math.hypot(sx, sy, sz) || 1) : 0
  return new Float32Array([
    x * r[0],
    y * r[3],
    z * r[6],
    0,
    x * r[1],
    y * r[4],
    z * r[7],
    0,
    x * r[2],
    y * r[5],
    z * r[8],
    0,
    (2 * camera.x) / width,
    (-2 * camera.y) / height,
    0,
    1
  ])
}

export function projector(camera, width, height) {
  const m = projection(camera, width, height, true)
  const [cx, cy, cz] = camera.center
  const point = [0, 0, 0]
  return (x, y, z = 0) => {
    x -= cx
    y -= cy
    z -= cz
    point[0] = ((1 + m[12] + m[0] * x + m[4] * y + m[8] * z) * width) / 2
    point[1] = ((1 - m[13] - m[1] * x - m[5] * y - m[9] * z) * height) / 2
    point[2] = m[2] * x + m[6] * y + m[10] * z
    return point
  }
}

function inside(x, y, path) {
  let odd = false
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const [ax, ay] = path[i],
      [bx, by] = path[j]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd
  }
  return odd
}

// A brush selects through the volume. A click picks one visible foreground point.
export function hitTest(points, dims, project, path, selection) {
  const picking = path.length === 1
  const mask = picking ? null : new Uint8Array(points.length / dims)
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const [x, y] of path) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  let row = -1,
    best = Infinity
  for (let i = 0, k = 0; i < points.length; i += dims, k++) {
    const p = project(points[i], points[i + 1], dims === 3 ? points[i + 2] : 0)
    const x = p[0],
      y = p[1]
    if (picking) {
      const dist = (x - left) ** 2 + (y - top) ** 2
      if (dist > 64 || (selection && !selection[k])) continue
      const score = dist + (dims === 3 ? p[2] : 0)
      if (score < best) {
        best = score
        row = k
      }
    } else if (x >= left && x <= right && y >= top && y <= bottom) {
      mask[k] = Number(path.length === 2 || inside(x, y, path))
    }
  }
  return picking ? row : mask
}

export function pointDiameter({ size, camera }, ratio) {
  return Math.max(1, ratio * size * Math.min(3, camera.zoom ** 0.35))
}
