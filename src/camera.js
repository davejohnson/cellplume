export function bounds(points, dims, mask, camera) {
  const r = dims === 3 && camera && rotation(camera)
  const lo = [Infinity, Infinity, dims === 3 ? Infinity : 0]
  const hi = lo.map((v) => -v)
  for (let i = 0; i < points.length; i += dims) {
    if (mask && !mask[i / dims]) continue
    for (let j = 0; j < dims; j++) {
      const value = r
        ? r[3 * j] * points[i] + r[3 * j + 1] * points[i + 1] + r[3 * j + 2] * points[i + 2]
        : points[i + j]
      if (!Number.isFinite(value)) throw Error('Map coordinates must be finite.')
      if (value < lo[j]) lo[j] = value
      if (value > hi[j]) hi[j] = value
    }
  }
  if (!Number.isFinite(lo[0])) throw Error('No points to frame.')
  const span = hi.map((v, i) => v - lo[i])
  const center = hi.map((v, i) => (v + lo[i]) / 2)
  if (!r) return { center, span }
  // Fit in the current viewing plane, then rotate the midpoint back into map coordinates.
  const [x, y, z] = center
  return { center: center.map((_, j) => r[j] * x + r[j + 3] * y + r[j + 6] * z), span }
}

export function fit(points, dims) {
  const home = bounds(points, dims)
  return { ...home, home, x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0 }
}

// Fitting every outlier leaves many groups at nearly the full map scale.
// Look for the most populated neighborhood, or the greatest sum of positive
// expression, then center on the actual cells there. Include adjacent bins
// so a cluster split by a grid boundary still counts as one neighborhood.
export function focusCenter({ points, dims, selection, camera }, values) {
  const { center, span } = camera.home
  const side = 12
  const scale = span.map((v) => side / (v || 1))
  const plane = side * side
  const bins = new Float64Array(4 * side ** dims)
  const bin = (v, axis) =>
    Math.min(side - 1, Math.max(0, Math.floor((v - center[axis]) * scale[axis] + side / 2)))
  for (let row = 0, i = 0; i < points.length; row++, i += dims) {
    if (selection && !selection[row]) continue
    const weight = values ? values[row] : 1
    if (!(weight > 0) || !Number.isFinite(weight)) continue
    const x = points[i],
      y = points[i + 1],
      z = dims === 3 ? points[i + 2] : 0
    const k = 4 * (bin(x, 0) + side * bin(y, 1) + (dims === 3 ? plane * bin(z, 2) : 0))
    bins[k] += weight
    bins[k + 1] += x * weight
    bins[k + 2] += y * weight
    bins[k + 3] += z * weight
  }
  // Sum three neighboring bins along each axis. Walking forward keeps
  // the two bins ahead untouched until their own window starts.
  for (let stride = 4; stride < bins.length; stride *= side) {
    for (let i = 0; i < bins.length; i += 4) {
      if (Math.floor(i / stride) % side > side - 3) {
        bins.fill(0, i, i + 4)
        continue
      }
      for (let k = i; k < i + 4; k++) bins[k] += bins[k + stride] + bins[k + 2 * stride]
    }
  }
  let best = 0
  for (let k = 4; k < bins.length; k += 4) if (bins[k] > bins[best]) best = k
  const sum = bins[best]
  return sum ? [bins[best + 1] / sum, bins[best + 2] / sum, bins[best + 3] / sum] : null
}

function ease(t) {
  return t * t * (3 - 2 * t)
}

function mapScale(span, zoom, width, height) {
  return 0.86 * zoom * Math.min(width / (span[0] || 1), height / (span[1] || 1))
}

function framePath(from, to, width, height) {
  const start = mapScale(from.span, from.zoom, width, height)
  return (t) => {
    const progress = ease(t)
    const scale = (a, b) => a * (b / a) ** progress
    const zoom = scale(from.zoom, to.zoom)
    const span = from.span.map((v, i) => v === to.span[i] ? v : scale(v || 1, to.span[i] || 1))
    const ratio = mapScale(span, zoom, width, height) / start
    // Keep the target moving inward in screen space even when fitting a tiny box.
    // Scatter plots can stretch their two axes independently.
    const change = (i) => from.independent
      ? (zoom / from.zoom) * ((from.span[i] || 1) / (span[i] || 1))
      : ratio
    const offset = (i) => (1 - progress) * Math.min(1, change(i))
    return {
      ...from,
      x: from.x * offset(0),
      y: from.y * offset(1),
      zoom,
      span,
      center: from.center.map((v, i) => to.center[i] + (v - to.center[i]) * offset(i) / change(i))
    }
  }
}

export function focusPath(from, to, width, height) {
  if (from.span !== to.span) return framePath(from, to, width, height)
  const [x, y] = projector(from, width, height)(...to.center)
  const distance = Math.hypot(x - width / 2, y - height / 2) / Math.min(width, height)
  // At equal endpoint zooms, the midpoint scale is 1 / cosh(arc / 2).
  // Keep both locations within half a viewport there, with a shallow dip for short hops.
  const arc = from.zoom > 1 ? 2 * Math.asinh(2 * Math.min(distance, from.zoom)) : 0
  const divisor = Math.sinh(arc)
  const weight = (u) => (arc ? Math.sinh(arc * u) / divisor : u)
  return (t) => {
    const progress = ease(t)
    const left = weight(1 - progress)
    const right = weight(progress)
    const zoom = left * from.zoom + right * to.zoom
    // Blend projected positions so a previous drag shrinks with the map
    // and the clicked point travels straight to the middle of the screen.
    const pan = (right * to.zoom) / zoom
    return {
      ...from,
      x: from.x * left,
      y: from.y * left,
      zoom,
      center: from.center.map((v, i) => v + (to.center[i] - v) * pan)
    }
  }
}

export const minZoom = 0.1
export const maxZoom = 300

export function zoomAt(camera, factor, x, y) {
  const zoom = Math.max(minZoom, Math.min(camera.zoom * factor, maxZoom))
  const ratio = zoom / camera.zoom
  camera.x = x - (x - camera.x) * ratio
  camera.y = y - (y - camera.y) * ratio
  camera.zoom = zoom
  // Only manual zoom changes the detail preferred for subsequent clicks.
  camera.detailZoom = zoom > 1 ? zoom : undefined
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
  const scale = mapScale(camera.span, camera.zoom, width, height)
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
