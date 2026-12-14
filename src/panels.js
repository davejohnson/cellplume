import { $, el, button, fmt, number, percent, title, modal, options, card, save, report } from './ui.js'
import { csvRow, summarize, heat } from './analysis.js'
import { request } from './sources.js'

function link(text, url) {
  const a = el('a', text)
  a.href = url
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  return a
}

export function showOpen(heart, preview) {
  const content = modal('Open dataset')
  content.append(
    card('FileUp', 'Open H5AD', 'Read an AnnData file on this device.', () => $('file').click()),
    card('Folder', 'Open Zarr folder', 'Choose a local .zarr directory.', () => $('folder').click()),
    card('ChartScatter', 'Adult human heart', '486,134 cells, 24 genes, UMAP and PCA', heart),
    card('LayoutGrid', 'Browse public datasets', '52 maps and original H5AD downloads', () =>
      catalog(preview).catch(report)
    ),
    el('p', 'Your files stay in this browser. You can also drop an H5AD file onto the map.')
  )
}

async function catalog(preview) {
  const content = modal('Public datasets', true)
  const query = el('input')
  query.type = 'search'
  query.placeholder = 'Search datasets…'
  const group = el('select')
  group.ariaLabel = 'Collection'
  const sort = el('select')
  sort.ariaLabel = 'Sort datasets'
  options(sort, ['By name', 'Most cells', 'Smallest download'])
  const controls = el('div', null, 'row')
  controls.append(group, sort)
  const list = el('div', 'Reading catalog…')
  list.id = 'catalog'
  content.append(
    el(
      'p',
      'Open a map to see cell types and positions. For gene expression, download the full H5AD and open it locally.'
    ),
    query,
    controls,
    list
  )
  query.focus()
  const entries = await (await request('./catalog.json')).json()
  const series = ['All collections', ...new Set(entries.map((e) => e.series))]
  options(group, series)
  function render() {
    const all = entries.filter(
      (e) =>
        (group.value === '0' || e.series === series[group.value]) &&
        (e.series + ' ' + e.name).toLowerCase().includes(query.value.toLowerCase())
    )
    all.sort((a, b) => [a.name.localeCompare(b.name), b.cells - a.cells, a.bytes - b.bytes][sort.value])
    list.replaceChildren()
    if (!all.length) list.append(el('p', 'No matching datasets.'))
    let offset = 0
    function more() {
      for (const e of all.slice(offset, offset + 12)) {
        const row = el('div', null, 'row entry')
        const label = el('div')
        label.append(
          el('strong', e.name),
          el('p', e.series + ' · ' + fmt(e.cells) + ' cells · ' + fmt(e.features) + ' features')
        )
        row.append(
          label,
          el('div', null, 'grow'),
          link('Source', e.page),
          button('Map · ' + (e.preview / 1e6).toFixed(2) + ' MB', () => preview(e)),
          link('Download ' + (e.bytes / 1e9).toFixed(2) + ' GB', e.url)
        )
        list.append(row)
      }
      offset += 12
      if (offset < all.length) {
        const next = button('Show more', () => {
          next.remove()
          more()
        })
        list.append(next)
      }
    }
    more()
  }
  group.onchange = sort.onchange = query.oninput = render
  render()
}

export function showHelp() {
  const body = modal('Using Cellplume')
  for (const [key, detail] of [
    [
      'Find a gene',
      'Press / to search. Pick a gene to zoom to the strongest area of positive expression within the current selection or across all cells. Click the gene name to refocus.'
    ],
    [
      'Compare',
      'Compare links the annotation and gene views. Pin genes to compare means and nonzero fractions by group.'
    ],
    [
      'Navigate',
      'Click a point to inspect it. Switching targets pulls back and returns to the same zoom level. Drag the zoom slider, scroll or pinch to change that level. Drag to rotate in 3D or pan in 2D. Hold Ctrl or ⌘ to pan in 3D. Press 0 or double-click the map to fit.'
    ],
    [
      'Select cells',
      'Click a label or group to zoom to its main cluster. Fit selection brings every selected cell into view at your current angle. Shift-drag a box or Alt-drag a lasso to select through every depth.'
    ],
    [
      'Shortcuts',
      'Ctrl or ⌘ with Z to undo a selection, Shift Z to redo, K to clear or D to compare. Press Esc to leave a tool.'
    ],
    [
      'VR',
      'Use a WebXR headset on HTTPS or localhost with a saved 3D map. Use the controller trigger to rotate.'
    ]
  ])
    body.append(el('strong', key), el('p', detail))
}

export function showDetails(meta) {
  const body = modal('Dataset details')
  body.append(el('strong', meta.name), el('p', fmt(meta.n) + ' cells · ' + fmt(meta.genes.length) + ' genes'))
  if (meta.categories)
    body.append(
      el(
        'p',
        'Litviňuková et al., Cells of the adult human heart, Nature (2020). Curated by CZ CELLxGENE Discover.'
      ),
      el(
        'p',
        'This heart atlas excerpt includes all positions, 24 expression columns, selected annotations and sequential IDs. Values and coordinates were repacked for browser access.'
      ),
      link('Publication', 'https://doi.org/10.1038/s41586-020-2797-4'),
      link('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'),
      link('Source of the heart excerpt', 'https://github.com/arshamg/cellglass')
    )
  else if (meta.entry)
    body.append(
      el(
        'p',
        'Map only. Saved UMAP and annotations from CZ CELLxGENE Discover, repacked with sequential IDs. For expression, download the H5AD and open it locally.'
      ),
      link('Original collection and contributors', meta.entry.page),
      link('Publication', 'https://doi.org/' + meta.entry.doi),
      link('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'),
      link('Download H5AD · ' + (meta.entry.bytes / 1e9).toFixed(2) + ' GB', meta.entry.url)
    )
  else
    body.append(
      el('p', 'Local AnnData. Values are displayed as stored. IDs are read on export when present.')
    )
  body.append(
    el('p', 'For research visualization. No uploads or analytics.'),
    link('Software credits', './notices.txt')
  )
}

export function showExport(state, run, axes, png) {
  const body = modal('Export')
  const count = state.selection ? state.selectedCount : state.meta.n
  const csv = card(
    'Table2',
    state.selection ? 'Selected cells as CSV' : 'All cells as CSV',
    fmt(count) + ' rows with IDs, coordinates and values',
    () =>
      run('Preparing CSV…', async () => {
        const { meta, field, dims, points, annotation, gene, selection } = state
        const ids = await state.source.ids()
        const names = ['Row', 'ID', ...axes, meta.annotations[annotation]]
        if (gene) names.push(gene.name)
        const parts = [csvRow(names)]
        let chunk = ''
        for (let i = 0; i < meta.n; i++) {
          if (selection && !selection[i]) continue
          const row = [i + 1, ids?.[i] ?? i + 1]
          for (let j = 0; j < dims; j++) row.push(points[i * dims + j])
          row.push(field.names?.[field.values[i]] ?? field.values[i])
          if (gene) row.push(gene.values[i])
          chunk += csvRow(row)
          if (chunk.length > 1000000) {
            parts.push(new TextEncoder().encode(chunk))
            chunk = ''
            await new Promise((resolve) => requestAnimationFrame(resolve))
          }
        }
        parts.push(chunk)
        save('cells.csv', new Blob(parts, { type: 'text/csv' }))
      })
  )
  csv.disabled = !count
  body.append(
    card('Image', 'Map as PNG', '2× resolution, points only. In Compare, saves the gene panel.', () =>
      run('Rendering image…', png)
    ),
    csv
  )
}

export async function showSummary(state, chooseGene) {
  const { pins, field, groups, annotation, meta, layer } = state
  const summaries = []
  for (const i of pins) {
    const data = summarize(await state.getGene(i, layer), field.values, groups.length)
    const means = data.map((g) => g.mean).filter((x) => x != null)
    summaries.push({ i, name: meta.genes[i], data, min: Math.min(...means), max: Math.max(...means) })
  }
  const content = modal('Expression by ' + title(meta.annotations[annotation]).toLowerCase(), true)
  const table = el('table')
  const scroll = el('div', null, 'scroll')
  scroll.append(table)
  let dot = true
  const toggle = button('Heatmap', () => {
    dot = !dot
    render()
  })
  const download = button('Save CSV', () => {
    const rows = [csvRow(['Group', 'Gene', 'Finite cells', 'Mean', 'Nonzero fraction'])]
    for (const g of groups)
      for (const s of summaries) {
        const v = s.data[g.id]
        rows.push(csvRow([g.name, s.name, v.count, v.mean, v.fraction]))
      }
    save('expression.csv', new Blob(rows, { type: 'text/csv' }))
  })
  const toolbar = el('div', null, 'row')
  toolbar.append(toggle, download)
  const tip = el('p')
  content.append(toolbar, scroll, tip)
  function render() {
    toggle.textContent = dot ? 'Show heatmap' : 'Show dot plot'
    tip.textContent =
      'All cells. Each gene has its own mean color scale. ' +
      (dot ? 'Dot area shows the nonzero fraction. ' : '') +
      'Choose a gene above to map it.'
    const header = el('tr')
    header.append(el('th', 'Group'))
    for (const s of summaries) {
      const th = el('th')
      th.append(button(s.name, () => chooseGene(s.i)))
      header.append(th)
    }
    table.replaceChildren(header)
    for (const g of groups) {
      const tr = el('tr')
      tr.append(el('th', title(g.name)))
      for (const s of summaries) {
        const td = el('td')
        const { mean, fraction } = s.data[g.id]
        td.title = s.name + ' · mean ' + number(mean) + ' · ' + percent(fraction) + ' nonzero'
        td.tabIndex = 0
        td.onfocus = td.onmouseenter = () => {
          tip.textContent = g.name + ' · ' + td.title
        }
        if (mean == null) td.textContent = '—'
        else {
          const color = 'rgb(' + heat((mean - s.min) / (s.max - s.min || 1)).join(',') + ')'
          if (dot) {
            const mark = el('span')
            mark.style.width = mark.style.height = 26 * Math.sqrt(fraction) + 'px'
            mark.style.background = color
            td.append(mark)
          } else {
            td.style.background = color
            td.style.color = mean - s.min > 0.4 * (s.max - s.min) ? '#101216' : 'white'
            td.textContent = number(mean)
          }
        }
        tr.append(td)
      }
      table.append(tr)
    }
  }
  render()
}

export async function showProfile(state, row, chooseGene) {
  const { meta, source, layer, getGene } = state
  const values = source.profile
    ? await source.profile(row, layer)
    : await Promise.all(meta.genes.map(async (_, i) => (await getGene(i, layer))[row]))
  const body = modal('Cell ' + fmt(row + 1) + ' · gene expression')
  const input = el('input')
  input.type = 'search'
  input.placeholder = 'Filter genes…'
  const order = el('select')
  order.ariaLabel = 'Sort genes'
  options(order, ['Highest value', 'Lowest value', 'Gene name'])
  const controls = el('div', null, 'row')
  controls.append(input, order)
  const list = el('div', null, 'scroll')
  body.append(
    controls,
    el('p', 'Values from ' + meta.layers[layer] + '. Choose a gene to color the map.'),
    list
  )
  function render() {
    const term = input.value.toLowerCase()
    const matches = meta.genes
      .map((name, i) => ({ name, i, value: values[i] }))
      .filter((g) => g.name.toLowerCase().includes(term))
    matches.sort((a, b) => {
      if (order.value === '2') return a.name.localeCompare(b.name)
      if (!Number.isFinite(a.value) || !Number.isFinite(b.value))
        return Number.isFinite(b.value) - Number.isFinite(a.value)
      return (a.value - b.value) * (order.value === '0' ? -1 : 1)
    })
    list.replaceChildren()
    if (!matches.length) list.append(el('p', 'No matching genes.'))
    let offset = 0
    function more() {
      for (const g of matches.slice(offset, offset + 100)) {
        const item = button(null, () => chooseGene(g.i), 'group')
        item.append(el('span', g.name), el('small', number(g.value)))
        list.append(item)
      }
      offset += 100
      if (offset < matches.length) {
        const next = button('Show more', () => {
          next.remove()
          more()
        })
        list.append(next)
      }
    }
    more()
  }
  input.oninput = order.onchange = render
  render()
}

export function scatterDialog(state, apply) {
  const { meta, source, getGene, layer } = state
  const body = modal('Custom scatter')
  body.append(
    el('p', 'Choose two genes, numeric annotations or the row number. Each axis uses its own scale.')
  )
  const choices = ['Row', ...meta.annotations.map((k) => 'obs/' + k), ...meta.genes]
  const inputs = ['X', 'Y'].map((axis, i) => {
    const label = el('label', axis)
    const input = el('input')
    input.type = 'search'
    input.value = state.axes?.[i] ?? meta.genes[i] ?? 'Row'
    const list = el('datalist')
    list.id = 'axis-' + axis
    input.setAttribute('list', list.id)
    function filter() {
      const term = input.value.toLowerCase()
      const matches = []
      for (const name of choices) {
        if (name.toLowerCase().includes(term)) matches.push(name)
        if (matches.length === 60) break
      }
      list.replaceChildren(...matches.map((name) => new Option(name, name)))
    }
    input.oninput = input.onfocus = filter
    label.append(input, list)
    body.append(label)
    return input
  })
  const problem = el('p')
  body.append(
    problem,
    button(
      'Plot cells',
      () => {
        const axes = inputs.map((input) => input.value.trim())
        if (axes.some((key) => !choices.includes(key))) {
          problem.textContent = 'Choose a field or enter an exact gene name.'
          return
        }
        apply(axes, async (key) => {
          if (key === 'Row') return Float32Array.from({ length: meta.n }, (_, i) => i + 1)
          if (key.startsWith('obs/')) {
            const field = await source.field(meta.annotations.indexOf(key.slice(4)))
            if (field.names) throw Error('Choose a numeric annotation. ' + key + ' is categorical.')
            return field.values
          }
          return getGene(meta.genes.indexOf(key), layer)
        })
      },
      'primary'
    )
  )
}
