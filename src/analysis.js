const swatches = [
  '#41dbc5',
  '#9c84ff',
  '#ff829a',
  '#5fb6ff',
  '#9aa8bd',
  '#ffba5b',
  '#67dc8b',
  '#fc75ce',
  '#ff8a61',
  '#7ddff4',
  '#cac777',
  '#efa9ff',
  '#a6e861',
  '#71a0ff',
  '#f56885',
  '#8fd27d',
  '#e58ad8',
  '#45cadc',
  '#be92ff',
  '#edbe7c',
  '#fe9975',
  '#98bcff',
  '#c4dd76',
  '#fb8aca',
  '#6de0ba',
  '#ffd27a',
  '#b3a3fa'
]
export const ramp = ['#323849', '#5656ab', '#3c95ce', '#38d1b3', '#eafa73', '#ffb453']
function rgb(color) {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
}

export function groupsFor({ names, values }, points, dims) {
  if (!names) return []
  const groups = names.map((name, id) => ({ name, id, count: 0, center: [0, 0, 0] }))
  for (let i = 0; i < values.length; i++) {
    const group = groups[values[i]]
    group.count++
    for (let j = 0; j < dims; j++) group.center[j] += points[i * dims + j]
  }
  groups.sort((a, b) => b.count - a.count)
  for (const [i, group] of groups.entries()) {
    group.color = swatches[i % swatches.length]
    if (group.count) group.center = group.center.map((v) => v / group.count)
  }
  return groups
}

export function range(values) {
  let min = Infinity,
    max = -Infinity,
    finite = 0,
    nonzero = 0,
    sum = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!Number.isFinite(v)) continue
    min = Math.min(min, v)
    max = Math.max(max, v)
    finite++
    sum += v
    if (v !== 0) nonzero++
  }
  if (!finite) throw Error('No finite values for this field.')
  return { min, max, mean: sum / finite, fraction: nonzero / finite }
}

export function summarize(values, codes, count) {
  const groups = Array.from({ length: count }, () => ({ count: 0, sum: 0, nonzero: 0 }))
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!Number.isFinite(v)) continue
    const group = groups[codes[i]]
    group.count++
    group.sum += v
    if (v !== 0) group.nonzero++
  }
  return groups.map((g) => ({
    count: g.count,
    mean: g.count ? g.sum / g.count : null,
    fraction: g.count ? g.nonzero / g.count : null
  }))
}

const stops = ramp.map(rgb)
export function heat(t) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  return stops[i].map((c, j) => Math.round(c + (stops[i + 1][j] - c) * (x - i)))
}
const dim = [64, 70, 84]
const missing = [91, 95, 104]
const palette = Array.from({ length: 256 }, (_, i) => heat(i / 255))

export function colors(field, groups, selection, log) {
  const { values } = field
  const lookup = []
  for (const group of groups) lookup[group.id] = rgb(group.color)
  const limits = field.names ? null : range(values)
  const span = limits ? limits.max - limits.min : 0
  const logSpan = Math.log1p(span)
  const rgba = new Uint8Array(values.length * 4)
  for (let i = 0, j = 0; i < values.length; i++, j += 4) {
    const v = values[i]
    let color,
      weight = 255
    if (selection && !selection[i]) {
      color = dim
      weight = 30
    } else if (field.names) color = lookup[v]
    else if (!Number.isFinite(v)) {
      color = missing
      weight = 35
    } else {
      const delta = v - limits.min
      const t = span ? (log ? Math.log1p(delta) / logSpan : delta / span) : Number(v !== 0)
      const idx = Math.round(t * 255)
      color = palette[idx]
      weight = 80 + Math.round(175 * t)
    }
    rgba[j] = color[0]
    rgba[j + 1] = color[1]
    rgba[j + 2] = color[2]
    rgba[j + 3] = weight
  }
  return { rgba, limits }
}

export function combine(previous, next, action) {
  if (previous && action !== 'replace') {
    for (let i = 0; i < next.length; i++) {
      if (action === 'add') next[i] |= previous[i]
      if (action === 'intersect') next[i] &= previous[i]
      if (action === 'subtract') next[i] = previous[i] & (1 - next[i])
    }
  }
  return next
}

export function csvRow(row) {
  return (
    row
      .map((value) => {
        if (value == null || (typeof value === 'number' && !Number.isFinite(value))) return ''
        if (typeof value === 'number') return String(value)
        const safe = /^[=+\-@\t\r\n]/.test(value) ? "'" + value : String(value)
        return '"' + safe.replaceAll('"', '""') + '"'
      })
      .join(',') + '\r\n'
  )
}
