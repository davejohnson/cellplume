import {
  $,
  el,
  button,
  options,
  icon,
  fmt,
  number,
  percent,
  title,
  mapName,
  modal,
  report,
  save
} from './ui.js'
import { heartSource, fileSource, previewSource, cachedGenes } from './sources.js'
import { fit, bounds, focusCenter, focusPath, rotation, minZoom, maxZoom, zoomAt, projector } from './camera.js'
import { groupsFor, colors, combine, ramp } from './analysis.js'
import { createRenderer } from './renderer.js'
import { createGridRenderer, initWebGPU, supportsGrid } from './webgpu.js'
import { enterVR } from './vr.js'
import { gestures } from './gestures.js'
import {
  showProfile,
  scatterDialog,
  showOpen,
  showHelp,
  showDetails,
  showExport,
  showSummary
} from './panels.js'

if (import.meta.env.MODE !== 'offline') document.querySelector('.brand').href = './'

let state, pending, queued, immersive, zoomTimer, motion
const views = [...document.querySelectorAll('.view')].map((node) => ({
  node,
  canvas: node.querySelector('canvas'),
  marker: node.querySelector('.marker'),
  grid: node.querySelector('.grid'),
  captions: node.querySelector('.captions'),
  label: node.querySelector('.viewName')
}))

let gpu
const gpuReady = initWebGPU(disableGPU)
  .then((result) => {
    gpu = result
  })
  .catch(disableGPU)

function releaseGrid(view) {
  if (!view.compute) return
  view.compute.destroy()
  view.compute = null
  view.grid.hidden = true
}

function disableGPU(error) {
  if (gpu === null) return
  const failed = gpu
  gpu = null
  for (const view of views) releaseGrid(view)
  failed?.device.destroy()
  report(Error('WebGPU failed. Using WebGL 2. ' + error.message))
  redraw()
}

// Loads serialize. Install a new dataset or field only after it is fully read.
async function run(message, action) {
  if (pending || immersive) return
  pending = true
  motion = null
  $('error').hidden = true
  $('loading').textContent = message
  $('loading').hidden = false
  if ($('dialog').open) $('dialog').close()
  $('results').hidden = true
  for (const node of document.querySelectorAll('header,aside,main,footer')) node.inert = true
  try {
    await action()
  } catch (error) {
    report(error)
  } finally {
    pending = false
    for (const node of document.querySelectorAll('header,aside,main,footer')) node.inert = false
    $('loading').hidden = true
  }
}

function open(make) {
  return run('Opening atlas…', async () => {
    const source = await make()
    const { meta } = source
    try {
      const map = Math.max(0, meta.maps.findIndex((m) => m.dims === 3))
      const [points, field] = await Promise.all([source.map(map), source.field(0), gpuReady])
      const dims = meta.maps[map].dims
      if (points.length !== meta.n * dims || field.values.length !== meta.n)
        throw Error('Incomplete atlas data.')
      const camera = fit(points, dims)
      const groups = groupsFor(field, points, dims)
      const paint = colors(field, groups, null, true)
      for (const view of views) releaseGrid(view)
      state?.source.close?.()
      state = {
        source,
        meta,
        points,
        dims,
        field,
        groups,
        camera,
        paint,
        map,
        annotation: 0,
        depth: dims === 3,
        mode: 'move',
        gene: null,
        getGene: cachedGenes(source),
        layer: 0,
        selection: null,
        selectedCount: 0,
        history: [],
        future: [],
        pins: [],
        paired: false,
        alphabetical: false
      }
    } catch (error) {
      source.close?.()
      throw error
    }
    $('dataset').querySelector('span').textContent = meta.name
    $('count').textContent = fmt(meta.n)
    $('genes').textContent = fmt(meta.genes.length)
    $('search').disabled = !meta.genes.length
    $('search').placeholder = meta.genes.length
      ? 'Search ' + fmt(meta.genes.length) + ' genes…'
      : 'No genes on this map'
    $('search').parentElement.hidden = !meta.genes.length
    $('matrix').hidden = !!meta.genes.length
    $('matrix').textContent = meta.entry ? 'Map only · Get gene data' : 'Map only · Dataset details'
    $('search').value = $('filter').value = ''
    $('sortButton').replaceChildren(icon('ArrowDownWideNarrow'))
    $('filter').hidden = true
    $('operation').value = 'replace'
    options(
      $('embedding'),
      meta.maps.map((m) => mapName(m.key))
    )
    if (meta.genes.length || meta.annotations.length)
      $('embedding').add(new Option('Custom scatter', meta.maps.length))
    options($('layer'), meta.layers)
    $('layerBox').hidden = meta.layers.length < 2
    $('space').disabled = !meta.maps.some((m) => m.dims === 3)
    $('compare').disabled = !meta.genes.length
    $('flat').disabled = false
    $('log').checked = true
    setMode('move')
    update()
    document.body.classList.remove('expanded')
  })
}

function shortName(text) {
  return title(
    text
      .replace('regular ventricular cardiac myocyte', 'Ventricular myocyte')
      .replace('regular atrial cardiac myocyte', 'Atrial myocyte')
      .replace('endothelial cell of artery', 'Arterial endothelial cell')
      .replace('endothelial cell of lymphatic vessel', 'Lymphatic endothelial cell')
  )
}

function chooseGroup(group, event) {
  const { field, selectedCount } = state
  const active = group.active
  const op =
    event.metaKey || event.ctrlKey || event.shiftKey ? (active ? 'subtract' : 'add') : $('operation').value
  if (active && group.count === selectedCount && op === 'replace') {
    select(null)
    reset()
  } else {
    const mask = new Uint8Array(field.values.length)
    for (let i = 0; i < mask.length; i++) mask[i] = Number(field.values[i] === group.id)
    select(mask, op)
    if (op === 'replace') focusRegion()
  }
  document.body.classList.remove('expanded')
}

function renderGroups() {
  const { groups, field, selection } = state
  const filter = $('filter').value.toLowerCase()
  const list = groups.filter((g) => g.name.toLowerCase().includes(filter))
  if (state.alphabetical) list.sort((a, b) => a.name.localeCompare(b.name))
  const counts = new Uint32Array(groups.length)
  if (selection) {
    for (let i = 0; i < field.values.length; i++) if (selection[i]) counts[field.values[i]]++
  }
  for (const group of groups) group.active = group.count > 0 && counts[group.id] === group.count
  const holder = $('groups')
  holder.replaceChildren()
  if (!list.length)
    holder.append(
      el('p', groups.length ? 'No matching groups.' : 'Choose a categorical annotation to see groups.')
    )
  let offset = 0
  function more() {
    for (const group of list.slice(offset, offset + 100)) {
      const b = button(null, (e) => chooseGroup(group, e), 'group')
      b.disabled = !group.count
      b.title = group.name + ' · ' + fmt(group.count) + ' cells'
      b.setAttribute('aria-pressed', group.active)
      const dot = el('i', null, 'dot')
      dot.style.background = group.color
      b.append(dot, el('span', shortName(group.name)), el('small', fmt(group.count)))
      holder.append(b)
    }
    offset += 100
    if (offset < list.length) {
      const next = button(
        'Show more',
        () => {
          next.remove()
          more()
        },
        'plain'
      )
      holder.append(next)
    }
  }
  more()
}

function update() {
  const { meta, gene, annotation, groups, pins, layer, paired, depth, paint, selectedCount, selection } =
    state
  hideInspector()
  $('embedding').value = state.map
  $('flat').setAttribute('aria-pressed', !depth)
  $('space').setAttribute('aria-pressed', depth)
  $('compare').setAttribute('aria-pressed', paired)
  views[1].node.hidden = !paired
  if (!paired) {
    releaseGrid(views[1])
    views[1].renderer?.release()
  }
  views[0].label.hidden = !paired
  views[0].label.textContent = title(meta.annotations[annotation])
  views[1].label.textContent = gene?.name ?? ''
  $('selection').hidden = !selection
  if (!selection) $('operation').value = 'replace'
  $('selected').textContent = fmt(selectedCount) + ' selected'
  $('selectedCount').textContent = selection ? $('selected').textContent : '0 selected'
  $('frame').disabled = !selectedCount
  $('expand').querySelector('span').textContent =
    meta.annotations[annotation] === 'cell_type' ? 'Cell types' : 'Controls'
  $('groupTitle').replaceChildren(
    meta.annotations[annotation] === 'cell_type' ? 'Cell types' : title(meta.annotations[annotation]),
    el('small', groups.length)
  )
  const fields = meta.annotations.map(title)
  if (gene) fields.push('Gene expression')
  options($('annotation'), fields)
  $('annotation').value = gene ? meta.annotations.length : annotation
  $('geneInfo').hidden = !gene
  $('layer').value = layer
  if (gene) {
    $('geneName').textContent = gene.name
    const pinned = pins.includes(gene.index)
    $('pin').replaceChildren(icon(pinned ? 'Check' : 'Pin'), pinned ? 'Pinned' : 'Pin')
    $('pin').setAttribute('aria-pressed', pinned)
  }
  $('pins').hidden = !pins.length
  $('pins').replaceChildren(...pins.map((i) => button(meta.genes[i], () => chooseGene(i))))
  if (pins.length && groups.length) {
    $('pins').append(
      button('Compare by group', () => run('Summarizing genes…', () => showSummary(state, chooseGene)))
    )
  }
  $('scale').hidden = !paint.limits
  if (paint.limits) {
    $('min').textContent = number(paint.limits.min)
    $('max').textContent = number(paint.limits.max)
    $('fraction').textContent = percent(paint.limits.fraction) + ' nonzero'
  }
  $('labels').disabled = !groups.length
  renderGroups()
  redraw()
}

function recolor() {
  const { field, gene, groups, selection, paired } = state
  state.paint = colors(gene ?? field, groups, selection, $('log').checked)
  state.reference = paired ? colors(field, groups, selection, $('log').checked).rgba : null
  update()
}

function focusGene() {
  focusRegion(state.gene.values)
  document.body.classList.remove('expanded')
}

function chooseGene(index, { layer = state.layer, paired = state.paired, focus = true } = {}) {
  return run('Reading ' + state.meta.genes[index] + '…', async () => {
    const values = await state.getGene(index, layer)
    const gene = { values, name: state.meta.genes[index], index }
    const paint = colors(gene, state.groups, state.selection, $('log').checked)
    Object.assign(state, { gene, paint, layer, paired })
    state.reference = paired ? colors(state.field, state.groups, state.selection, true).rgba : null
    $('search').value = ''
    $('search').blur()
    update()
    if (focus) focusGene()
  })
}

function chooseMap(index, depth) {
  return run('Reading coordinates…', async () => {
    const { meta, source, field } = state
    const map = meta.maps[index]
    const raw = await source.map(index)
    const dims = depth ? 3 : 2
    let points = raw
    if (!depth && map.dims === 3) {
      points = new Float32Array(2 * meta.n)
      for (let i = 0; i < meta.n; i++) {
        points[i * 2] = raw[i * 3]
        points[i * 2 + 1] = raw[i * 3 + 1]
      }
    }
    if (points.length !== meta.n * dims) throw Error('Incorrect number of map coordinates.')
    const camera = fit(points, dims)
    const groups = groupsFor(field, points, dims)
    Object.assign(state, { map: index, points, dims, camera, groups, depth, axes: null })
    setMode('move')
    update()
  })
}

function remember() {
  state.history.push(state.selection)
  const limit = Math.max(1, Math.min(20, Math.floor(32000000 / state.meta.n)))
  if (state.history.length > limit) state.history.shift()
  state.future = []
}
function applySelection(mask) {
  motion = null
  state.selection = mask
  let count = 0
  if (mask) for (let i = 0; i < mask.length; i++) count += mask[i]
  state.selectedCount = count
  recolor()
}
function select(mask, op = $('operation').value) {
  remember()
  applySelection(mask ? combine(state.selection, mask, op) : null)
}
function undo(redo) {
  const { history, future } = state
  const [from, to] = redo ? [future, history] : [history, future]
  if (!from.length) return
  to.push(state.selection)
  applySelection(from.pop())
}

function hideInspector() {
  $('inspect').hidden = true
  state.inspected = null
  for (const view of views) view.marker.hidden = true
}

function inspect(row) {
  const box = $('inspect')
  if (row < 0) return hideInspector()
  box.hidden = false
  const { field, gene, points, dims, meta, annotation } = state
  const offset = row * dims
  state.inspected = [points[offset], points[offset + 1], dims === 3 ? points[offset + 2] : 0]
  focusAt(state.inspected)
  const heading = el('div', null, 'row')
  const close = button(null, hideInspector, 'icon plain')
  close.append(icon('X'))
  close.ariaLabel = 'Close cell details'
  heading.append(el('strong', 'Cell ' + fmt(row + 1)), close)
  box.replaceChildren(heading)
  const value = field.values[row]
  box.append(el('p', title(meta.annotations[annotation]) + ' · ' + (field.names?.[value] ?? number(value))))
  if (gene) box.append(el('strong', gene.name + '  ' + number(gene.values[row])))
  box.append(
    el(
      'small',
      axisNames()
        .map((name, j) => name + '  ' + number(points[dims * row + j]))
        .join('   ')
    )
  )
  if (meta.genes.length)
    box.append(
      button('View gene values', () => run('Reading cell…', () => showProfile(state, row, chooseGene)))
    )
  box.append(
    button('Select cell', () => {
      const next = new Uint8Array(meta.n)
      next[row] = 1
      select(next)
    })
  )
}

function setMode(mode) {
  state.mode = mode
  for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.mode === mode)
  $('maps').classList.toggle('brushing', mode !== 'move')
  $('hint').textContent =
    mode === 'move'
      ? state.depth
        ? 'Drag to rotate     ⌘ drag to pan'
        : 'Drag to pan     ·     Scroll to zoom     ·     Click to zoom in'
      : 'Drag to select cells     Esc to pan'
}

function axisNames() {
  const { meta, map, dims } = state
  if (state.axes) return state.axes
  const name = mapName(meta.maps[map].key)
  if (name === 'Gene scatter') return [meta.genes[0], meta.genes[1] ?? 'Row']
  return Array.from({ length: dims }, (_, i) => (name === 'PCA' ? 'PC' : name) + ' ' + (i + 1))
}
let lastAxes
function drawAxes() {
  const { home, yaw, pitch } = state.camera
  if (lastAxes?.home === home && lastAxes.yaw === yaw && lastAxes.pitch === pitch) return
  lastAxes = { home, yaw, pitch }
  const svg = $('axes').firstElementChild
  const r = rotation(state.camera)
  svg.replaceChildren()
  axisNames().forEach((name, i) => {
    const line = document.createElementNS(svg.namespaceURI, 'path')
    const x = 38 + 33 * r[i],
      y = 57 - 33 * r[i + 3]
    line.setAttribute('d', 'M38 57 L' + x + ' ' + y)
    line.setAttribute('stroke', state.depth ? ['#ed879d', '#56dfbe', '#90baff'][i] : 'currentColor')
    line.setAttribute('stroke-width', 1.3)
    const text = document.createElementNS(svg.namespaceURI, 'text')
    text.textContent = name
    text.setAttribute('x', x)
    text.setAttribute('y', y + (y < 53 ? -6 : 14))
    text.setAttribute('text-anchor', 'middle')
    svg.append(line, text)
  })
}

function drawCaptions(view) {
  const { captions, canvas } = view
  const { camera, groups } = state
  const width = canvas.clientWidth,
    height = canvas.clientHeight
  const project = projector(camera, width, height)
  const placed = []
  view.marker.hidden = !state.inspected
  if (state.inspected) {
    const [x, y] = project(...state.inspected)
    view.marker.style.left = x + 'px'
    view.marker.style.top = y + 'px'
    placed.push({ x, y, half: 10 })
  }
  let used = 0
  if ($('labels').checked) {
    for (const group of groups.slice(0, 20)) {
      if (!group.count) continue
      const [x, y] = project(...group.center)
      const name = shortName(group.name)
      const half = name.length * 3.4 + 10
      if (x < half || x > width - half || y < 64 || y > height - 52) continue
      if (placed.some((p) => Math.abs(p.y - y) < 29 && Math.abs(p.x - x) < p.half + half + 5)) continue
      placed.push({ x, y, half })
      let label = captions.children[used++]
      if (!label) {
        label = el('button', '', 'caption')
        captions.append(label)
      }
      if (label.textContent !== name) label.textContent = name
      if (label.group !== group) {
        label.group = group
        label.title = 'Select and zoom to ' + group.name
        label.onclick = (e) => chooseGroup(group, e)
      }
      if (label.ariaPressed !== String(group.active)) label.ariaPressed = String(group.active)
      label.style.left = x + 'px'
      label.style.top = y + 'px'
      if (used >= (width < 600 ? 6 : 10)) break
    }
  }
  while (captions.children.length > used) captions.lastElementChild.remove()
}

function scene(view) {
  const rgba = state.paired && view === views[0] ? state.reference : state.paint.rgba
  return { ...state, rgba, size: Number($('size').value), opacity: $('opacity').value / 100 }
}
function focusRegion(values) {
  const center = focusCenter(state, values)
  if (center) focusAt(center)
}

function focusAt(center) {
  const from = state.camera
  const to = { ...from, ...from.home, center, x: 0, y: 0, zoom: from.detailZoom ?? 3 }
  moveCamera(to, from.zoom > 1 || from.span !== from.home.span ? 480 : 300)
}

function moveCamera(to, duration) {
  const from = state.camera
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    motion = null
    state.camera = to
  } else {
    const { clientWidth, clientHeight } = views[0].canvas
    const frame = focusPath(from, to, clientWidth, clientHeight)
    motion = { frame, to, start: performance.now(), duration }
  }
  redraw()
}

function advanceFocus(now) {
  const { frame, to, start, duration } = motion
  const t = Math.max(0, now - start) / duration
  if (t >= 1) {
    state.camera = to
    motion = null
  } else state.camera = frame(t)
}

function navigation(zooming) {
  motion = null
  clearTimeout(zoomTimer)
  zoomTimer = zooming ? setTimeout(settleZoom, 100) : null
  redraw()
}
function settleZoom() {
  clearTimeout(zoomTimer)
  zoomTimer = null
  redraw()
}
function drawView(view, ratio, zooming = false) {
  const frame = scene(view)
  const eligible = supportsGrid(gpu, frame, ratio, view.canvas)
  if (view === views[0]) $('blendControl').hidden = !eligible
  if (!$('blend').checked && eligible) {
    view.renderer?.release()
    try {
      view.compute ??= createGridRenderer(view.grid, gpu)
      view.grid.hidden = false
      view.compute.render(frame, ratio)
      return view.grid
    } catch (error) {
      disableGPU(error)
    }
  }
  releaseGrid(view)
  view.renderer ??= createRenderer(view.canvas)
  view.renderer.render({ ...frame, zooming }, ratio)
  return view.canvas
}

function redraw() {
  if (queued || !state || immersive) return
  queued = requestAnimationFrame((now) => {
    queued = null
    try {
      if (motion) advanceFocus(now)
      const ratio = Math.min(devicePixelRatio, 2)
      for (const view of views) {
        if (view.node.hidden) continue
        const output = drawView(view, ratio, Boolean(zoomTimer))
        if (view === views[0]) {
          const engine = output === view.grid ? 'WebGPU' : 'WebGL 2'
          if ($('engine').textContent !== engine) $('engine').textContent = engine
        }
        drawCaptions(view)
      }
      drawAxes()
      syncZoom()
      if ($('map').dataset.rows !== String(state.meta.n)) $('map').dataset.rows = state.meta.n
      if (motion) redraw()
    } catch (error) {
      report(error)
    }
  })
}
function reset() {
  motion = null
  const { camera } = state
  state.camera = { ...camera, ...camera.home, x: 0, y: 0, zoom: 1, detailZoom: undefined, yaw: 0, pitch: 0 }
  hideInspector()
  redraw()
}

$('maps').addEventListener(
  'pointerdown',
  () => {
    motion = null
  },
  true
)
for (const view of views) {
  new ResizeObserver(redraw).observe(view.canvas)
  gestures(
    view.canvas,
    () => state,
    navigation,
    select,
    inspect,
    () => reset()
  )
  view.canvas.onwebglcontextlost = (e) => {
    e.preventDefault()
    report(Error('Graphics context lost. Waiting for the browser to restore it.'))
  }
  view.canvas.onwebglcontextrestored = () => {
    view.renderer = null
    $('error').hidden = true
    redraw()
  }
}

function search() {
  if (!state || !state.meta.genes.length) return
  const term = $('search').value.trim().toUpperCase()
  const { genes } = state.meta
  const matches = []
  for (let i = 0; i < genes.length; i++) {
    const name = genes[i].toUpperCase()
    if (name.includes(term)) matches.push({ i, rank: name === term ? 0 : name.startsWith(term) ? 1 : 2 })
  }
  matches.sort((a, b) => a.rank - b.rank)
  const results = $('results')
  results.hidden = false
  results.replaceChildren(
    el(
      'p',
      matches.length
        ? fmt(matches.length) + ' genes'
        : 'No match among ' + fmt(genes.length) + ' genes in this dataset.'
    )
  )
  let offset = 0
  function more() {
    for (const { i } of matches.slice(offset, offset + 50)) {
      const b = button(genes[i], () => chooseGene(i))
      b.prepend(icon('Dna'))
      results.append(b)
    }
    offset += 50
    if (offset < matches.length) {
      const next = button('More genes', () => {
        next.remove()
        more()
      })
      results.append(next)
    }
  }
  more()
}
$('search').onfocus = $('search').oninput = search
$('finder').onfocusout = (e) => {
  if (!$('finder').contains(e.relatedTarget)) $('results').hidden = true
}
$('finder').onkeydown = (e) => {
  if (e.key === 'Enter' && e.target === $('search')) $('results').querySelector('button')?.click()
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const buttons = [$('search'), ...$('results').querySelectorAll('button')]
    buttons[buttons.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }
}
$('annotation').onchange = (e) => {
  const index = Number(e.target.value)
  e.target.value = state.gene ? state.meta.annotations.length : state.annotation
  run('Reading annotations…', async () => {
    const field = await state.source.field(index)
    const groups = groupsFor(field, state.points, state.dims)
    const paint = colors(field, groups, state.selection, $('log').checked)
    Object.assign(state, { annotation: index, field, groups, gene: null, paired: false, paint })
    $('filter').value = ''
    update()
  })
}
$('layer').onchange = (e) => {
  const layer = Number(e.target.value)
  e.target.value = state.layer
  chooseGene(state.gene.index, { layer, focus: false })
}
$('embedding').onchange = (e) => {
  const index = Number(e.target.value)
  e.target.value = state.map
  if (index === state.meta.maps.length) {
    scatterDialog(state, (axes, load) =>
      run('Reading axes…', async () => {
        const [x, y] = await Promise.all(axes.map(load))
        const points = new Float32Array(2 * state.meta.n)
        for (let i = 0; i < state.meta.n; i++) {
          points[i * 2] = x[i]
          points[i * 2 + 1] = y[i]
        }
        const camera = fit(points, 2)
        camera.independent = true
        const groups = groupsFor(state.field, points, 2)
        Object.assign(state, { points, axes, camera, groups, map: index, dims: 2, depth: false })
        setMode('move')
        update()
      })
    )
    e.target.value = state.map
  } else chooseMap(index, state.meta.maps[index].dims === 3)
}
$('flat').onclick = () => {
  if (!state.depth) return
  const map = state.meta.maps.findIndex((m) => m.dims === 2)
  chooseMap(map < 0 ? state.map : map, false)
}
$('space').onclick = () => {
  if (!state.depth)
    chooseMap(
      state.meta.maps.findIndex((m) => m.dims === 3),
      true
    )
}
$('vr').onclick = async () => {
  try {
    if (!state.depth) {
      const content = modal('View in VR')
      content.append(
        el(
          'p',
          $('space').disabled
            ? 'This atlas has no saved 3D coordinates.'
            : 'VR uses the saved 3D map. Connect a WebXR headset, open the 3D view, then choose VR again. Use the controller trigger to turn the map.'
        )
      )
      if (!$('space').disabled) content.append(button('Open 3D map', () => $('space').click(), 'primary'))
      return
    }
    if (!navigator.xr || !(await navigator.xr.isSessionSupported('immersive-vr'))) {
      modal('VR unavailable').append(
        el(
          'p',
          'This browser has no connected WebXR headset. Use a compatible headset browser on HTTPS or localhost. You can still drag the 3D map to rotate it.'
        )
      )
      return
    }
    const view = state.paired ? views[1] : views[0]
    view.renderer ??= createRenderer(view.canvas)
    immersive = await enterVR(view.renderer, scene(view), () => {
      immersive = null
      redraw()
    })
  } catch (error) {
    report(error)
  }
}
$('compare').onclick = () => {
  if (state.gene) {
    state.paired = !state.paired
    recolor()
  } else {
    const i = state.meta.genes.indexOf('TTN')
    chooseGene(i < 0 ? 0 : i, { paired: true, focus: false })
  }
}
$('geneName').onclick = focusGene
$('pin').onclick = () => {
  const { gene, pins } = state
  if (pins.includes(gene.index)) pins.splice(pins.indexOf(gene.index), 1)
  else if (pins.length < 12) pins.push(gene.index)
  else return report(Error('Unpin a gene before adding more than 12.'))
  update()
}
$('sortButton').onclick = (e) => {
  state.alphabetical = !state.alphabetical
  e.currentTarget.replaceChildren(icon(state.alphabetical ? 'ArrowDownAZ' : 'ArrowDownWideNarrow'))
  e.currentTarget.title = state.alphabetical ? 'Sort by count' : 'Sort by name'
  renderGroups()
}
$('filterButton').onclick = () => {
  $('filter').hidden = !$('filter').hidden
  $('filter').value = ''
  if (!$('filter').hidden) $('filter').focus()
  renderGroups()
}
$('filter').oninput = renderGroups
$('fraction').onclick = () => {
  const { values } = state.gene ?? state.field
  const mask = new Uint8Array(values.length)
  for (let i = 0; i < mask.length; i++) mask[i] = Number(Number.isFinite(values[i]) && values[i] !== 0)
  const replace = $('operation').value === 'replace'
  select(mask)
  if (replace) focusRegion()
  document.body.classList.remove('expanded')
}
$('log').onchange = recolor
document.querySelector('.gradient').style.background = 'linear-gradient(to right,' + ramp.join(',') + ')'
for (const b of $('modes').children) b.onclick = () => setMode(b.dataset.mode)
$('fit').onclick = $('zoom').onclick = () => reset()
$('frame').onclick = () => {
  const { points, dims, selection, camera } = state
  const frame = bounds(points, dims, selection, camera)
  hideInspector()
  moveCamera({ ...camera, ...frame, x: 0, y: 0, zoom: 1, detailZoom: undefined }, 420)
}
$('clear').onclick = () => select(null)
$('invert').onclick = () =>
  select(
    state.selection.map((x) => 1 - x),
    'replace'
  )
const slider = $('zoomSlider')
const zoomRatio = maxZoom / minZoom
let displayedZoom
function syncZoom() {
  const zoom = state.camera.zoom
  if (zoom === displayedZoom) return
  displayedZoom = zoom
  const label = Math.round(100 * zoom) + '%'
  const fraction = Math.log(zoom / minZoom) / Math.log(zoomRatio)
  slider.value = fraction * slider.max
  slider.setAttribute('aria-valuetext', label)
  slider.style.setProperty('--fill', fraction * 100 + '%')
  $('zoom').textContent = label
}
slider.oninput = () => {
  displayedZoom = undefined
  const target = minZoom * zoomRatio ** (slider.valueAsNumber / slider.max)
  zoomAt(state.camera, target / state.camera.zoom, 0, 0)
  navigation(true)
}
slider.onchange = settleZoom
for (const id of ['in', 'out'])
  $(id).onclick = () => {
    zoomAt(state.camera, id === 'in' ? 1.35 : 1 / 1.35, 0, 0)
    navigation(false)
  }
function display() {
  for (const id of ['size', 'opacity']) {
    const input = $(id)
    input.nextElementSibling.value = id === 'size' ? Number(input.value).toFixed(1) : input.value + '%'
    input.style.setProperty('--fill', (100 * (input.value - input.min)) / (input.max - input.min) + '%')
  }
  redraw()
}
$('size').oninput = $('opacity').oninput = $('labels').onchange = $('blend').onchange = display
$('resetDisplay').onclick = () => {
  for (const id of ['size', 'opacity']) $(id).value = $(id).defaultValue
  $('labels').checked = true
  $('blend').checked = false
  display()
}
function togglePanel(show) {
  document.body.classList.toggle('expanded', show)
  document.body.classList.toggle('collapsed', !show)
}
$('expand').onclick = () => togglePanel(true)
$('collapse').onclick = () => togglePanel(false)
$('maps').addEventListener('pointerdown', () => {
  if (matchMedia('(max-width:870px)').matches) togglePanel(false)
})
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch (error) {
    report(error)
  }
}
function openPicker() {
  showOpen(
    () => open(heartSource),
    (entry) => open(() => previewSource(entry))
  )
}
$('dataset').onclick = $('open').onclick = openPicker
$('help').onclick = showHelp
$('matrix').onclick = $('details').onclick = () => showDetails(state.meta)
$('export').onclick = () =>
  showExport(state, run, axisNames(), async () => {
    const view = state.paired ? views[1] : views[0]
    try {
      const output = drawView(view, 2)
      const blob = await new Promise((resolve) => output.toBlob(resolve))
      if (!blob) throw Error('Could not encode this image.')
      save('cellplume.png', blob)
    } finally {
      redraw()
    }
  })
function loadFiles(files) {
  if (files.length) open(() => fileSource(files))
}
for (const id of ['file', 'folder'])
  $(id).onchange = (e) => {
    loadFiles([...e.target.files])
    e.target.value = ''
  }
document.ondragover = (e) => e.preventDefault()
document.ondrop = (e) => {
  e.preventDefault()
  if ([...e.dataTransfer.items].some((i) => i.webkitGetAsEntry?.()?.isDirectory)) {
    report(Error('To open a Zarr directory, choose Open and then Zarr folder.'))
  } else loadFiles([...e.dataTransfer.files])
}
if (!navigator.platform.includes('Mac')) $('shortcut').textContent = 'Ctrl F'
document.onkeydown = (e) => {
  if ($('dialog').open || pending || !state) return
  const cmd = e.ctrlKey || e.metaKey
  const key = e.key.toLowerCase()
  if (key === 'escape') {
    motion = null
    hideInspector()
    $('results').hidden = $('error').hidden = true
    document.activeElement.blur()
    setMode('move')
    document.body.classList.remove('expanded')
    return
  }
  if (e.target !== slider && e.target.matches('input,select') && !(cmd && key === 'f')) return
  if (cmd && key === 'z') undo(e.shiftKey)
  else if ((cmd && key === 'f') || key === '/') {
    $('search').focus()
    $('search').select()
  } else if (cmd && key === 'd') $('compare').click()
  else if (cmd && key === 'o') openPicker()
  else if (cmd && key === 'l') $('labels').click()
  else if (cmd && key === 'k') select(null)
  else if (key === '0') reset()
  else if (key === '+' || key === '=') $('in').click()
  else if (key === '-') $('out').click()
  else if (key === '?') showHelp()
  else return
  e.preventDefault()
}
display()
open(heartSource)
