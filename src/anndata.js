// Both readers expose the same small set of hierarchical array operations.
export function hdfStore(file) {
  const cache = new Map([['', file]])
  function get(key) {
    if (!cache.has(key)) cache.set(key, file.get(key))
    return cache.get(key)
  }
  return {
    keys: (key) => get(key).keys(),
    shape: (key) => get(key).shape,
    attr: (key, name) => get(key).attrs[name]?.value,
    read(key, slices) {
      const array = get(key)
      return slices ? array.slice(slices) : array.value
    }
  }
}

export async function zarrStore(files) {
  const z = await import('zarrita')
  const entries = new Map()
  const children = new Map()
  for (const file of files) {
    const parts = file.webkitRelativePath.split('/').slice(1)
    const last = parts.pop()
    const path = parts.join('/')
    entries.set('/' + [...parts, last].join('/'), file)
    if (parts.length && ['zarr.json', '.zarray', '.zgroup'].includes(last)) {
      const leaf = parts.pop()
      const parent = parts.join('/')
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent).push(leaf)
    }
  }
  const root = z.root({
    async get(path) {
      const file = entries.get(path)
      if (file) return new Uint8Array(await file.arrayBuffer())
    }
  })
  const cache = new Map()
  function get(key) {
    if (!cache.has(key)) cache.set(key, z.open(root.resolve('/' + key)))
    return cache.get(key)
  }
  return {
    keys: (key) => children.get(key) ?? [],
    shape: async (key) => (await get(key)).shape,
    attr: async (key, name) => (await get(key)).attrs[name],
    async read(key, slices) {
      const { data, stride, shape } = await z.get(
        await get(key),
        slices?.map((range) => (range.length ? z.slice(...range) : null))
      )
      if (shape.length === 2 && stride[1] !== 1) {
        const out = new Float32Array(data.length)
        for (let i = 0; i < out.length; i++) {
          out[i] = Number(data[Math.floor(i / shape[1]) * stride[0] + (i % shape[1]) * stride[1]])
        }
        return out
      }
      return data instanceof z.ByteStringArray ||
        data instanceof z.UnicodeStringArray ||
        data instanceof z.BoolArray
        ? Array.from(data)
        : data
    }
  }
}

async function readColumn(store, key) {
  const type = await store.attr(key, 'encoding-type')
  if (type === 'categorical') {
    const names = await store.read(key + '/categories')
    return { values: await store.read(key + '/codes'), names: Array.from(names, String) }
  }
  if (type?.startsWith('nullable-')) {
    const values = await store.read(key + '/values')
    const mask = await store.read(key + '/mask')
    return { values: Array.from(values, (value, i) => (mask[i] ? null : value)) }
  }
  return { values: await store.read(key) }
}

async function labels(store, key) {
  const { values, names } = await readColumn(store, key)
  return Array.from(values, (v) => String((names ? names[Number(v)] : v) ?? ''))
}

function floats(values) {
  return values instanceof Float32Array
    ? values
    : Float32Array.from(values, (v) => (v == null ? NaN : Number(v)))
}

export function categorical(values, labels) {
  const names = labels ? [...labels] : []
  const index = new Map()
  const codes = new Uint16Array(values.length)
  let missing
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    let id
    if (v == null || (labels && Number(v) === -1)) {
      if (missing === undefined) missing = names.push('Missing') - 1
      id = missing
    } else if (labels) {
      id = Number(v)
      if (!Number.isInteger(id) || id < 0 || id >= labels.length) throw Error('Invalid category code')
    } else {
      if (!index.has(v)) index.set(v, names.push(String(v)) - 1)
      id = index.get(v)
    }
    if (names.length > 8192) throw Error('More than 8,192 categories. Choose a different annotation.')
    codes[i] = id
  }
  return { names, values: names.length <= 256 ? new Uint8Array(codes) : codes }
}

async function matrix(store, key) {
  const shape = await store.shape(key)
  if (shape?.length === 2) return { key, shape, type: 'dense' }
  const type = await store.attr(key, 'encoding-type')
  if (type === 'csc_matrix' || type === 'csr_matrix') {
    return { key, type, shape: Array.from(await store.attr(key, 'shape'), Number) }
  }
}

// Avoid expanding a sparse matrix, or copying all its values into the WASM heap.
export async function readGene(store, { key, shape, type }, column) {
  const [n, genes] = shape
  if (!Number.isInteger(column) || column < 0 || column >= genes) throw Error('Unknown gene')
  if (type === 'dense') return floats(await store.read(key, [[], [column, column + 1]]))
  const csc = type === 'csc_matrix'
  const ptr = await store.read(key + '/indptr', csc ? [[column, column + 2]] : undefined)
  if (ptr.length !== (csc ? 2 : n + 1)) throw Error('Invalid sparse matrix pointers')
  const out = new Float32Array(n)
  let row = 0
  for (let start = Number(ptr[0]), end = Number(ptr[ptr.length - 1]); start < end;) {
    const stop = Math.min(end, start + 2 ** 21)
    const range = [[start, stop]]
    const indices = await store.read(key + '/indices', range)
    const data = await store.read(key + '/data', range)
    if (indices.length !== stop - start || data.length !== indices.length)
      throw Error('Incomplete matrix block')
    for (let i = 0; i < indices.length; i++) {
      const index = Number(indices[i])
      if (index < 0 || index >= (csc ? n : genes)) throw Error('Invalid sparse matrix index')
      if (csc) out[index] += Number(data[i])
      else if (index === column) {
        while (Number(ptr[row + 1]) <= start + i) row++
        out[row] += Number(data[i])
      }
    }
    start = stop
  }
  return out
}

const order = ['umap', 'tsne', 'pca', 'spatial']
function priority(key) {
  const pos = order.indexOf(key.toLowerCase().replace(/^x_/, ''))
  return pos < 0 ? order.length : pos
}

export async function openAnnData(store, name) {
  const root = store.keys('')
  const obs = root.includes('obs') ? store.keys('obs') : []
  const id = obs.length && ((await store.attr('obs', '_index')) || '_index')
  const annotations = obs
    .filter((k) => k !== id && k !== '_index')
    .sort((a, b) => Number(b === 'cell_type') - Number(a === 'cell_type'))
  const maps = []
  for (const key of root.includes('obsm')
    ? store.keys('obsm').sort((a, b) => priority(a) - priority(b))
    : []) {
    const shape = await store.shape('obsm/' + key)
    if (shape?.length === 2 && shape[1] >= 2 && (!maps.length || shape[0] === maps[0].rows)) {
      maps.push({ key, rows: shape[0], dims: Math.min(3, shape[1]) })
    }
  }
  const layers = []
  const candidates = root.includes('X') ? ['X'] : []
  if (root.includes('layers')) candidates.push(...store.keys('layers').map((k) => 'layers/' + k))
  if (root.includes('raw') && store.keys('raw').includes('X')) candidates.push('raw/X')
  let n = maps[0]?.rows
  for (const key of candidates) {
    const layer = await matrix(store, key)
    if (!layer || (n && n !== layer.shape[0])) continue
    if (key === 'raw/X' && layers.length) continue
    if (layers.length && layer.shape[1] !== layers[0].shape[1]) continue
    n = layer.shape[0]
    layers.push(layer)
  }
  if (!n || n > 20000000) throw Error('Expected a saved map or expression matrix with 1 to 20 million rows.')
  let genes = []
  if (layers.length) {
    const key = layers[0].key === 'raw/X' ? 'raw/var' : 'var'
    const columns = store.keys(key)
    const field = [
      'feature_name',
      'gene_symbols',
      'gene_symbol',
      await store.attr(key, '_index'),
      '_index'
    ].find((k) => columns.includes(k))
    if (!field) throw Error('No gene names or index found in var.')
    genes = await labels(store, key + '/' + field)
    if (genes.length !== layers[0].shape[1]) throw Error('Gene names and matrix columns differ.')
  }
  const gene = (column, layer = 0) => readGene(store, layers[layer], column)
  if (!maps.length) maps.push({ key: 'Gene scatter', rows: n, dims: 2 })
  if (!annotations.length) annotations.push('All cells')
  const meta = { name, n, maps, annotations, genes, layers: layers.map((l) => l.key) }
  return {
    meta,
    gene,
    async profile(row, layer = 0) {
      const { key, shape, type } = layers[layer]
      if (type === 'dense') return floats(await store.read(key, [[row, row + 1], []]))
      // A row is a column of the transpose, with CSR and CSC roles reversed.
      return readGene(
        store,
        {
          key,
          shape: [shape[1], shape[0]],
          type: type === 'csr_matrix' ? 'csc_matrix' : 'csr_matrix'
        },
        row
      )
    },
    async map(index) {
      const { key, dims } = maps[index]
      if (key === 'Gene scatter') {
        const x = await gene(0)
        const y = genes.length > 1 ? await gene(1) : null
        const values = new Float32Array(n * 2)
        for (let i = 0; i < n; i++) {
          values[i * 2] = x[i]
          values[i * 2 + 1] = y ? y[i] : i + 1
        }
        return values
      }
      return floats(await store.read('obsm/' + key, [[], [0, dims]]))
    },
    async field(index) {
      const key = annotations[index]
      if (!obs.includes(key)) return { names: ['All cells'], values: new Uint8Array(n) }
      const { names, values } = await readColumn(store, 'obs/' + key)
      if (values.length !== n) throw Error('Annotation length does not match the cell count.')
      const first = values[0] ?? Array.from(values).find((v) => v != null)
      return names || typeof first === 'string' || typeof first === 'boolean'
        ? categorical(values, names)
        : { values: floats(values) }
    },
    ids: () => (obs.includes(id) ? labels(store, 'obs/' + id) : null)
  }
}
