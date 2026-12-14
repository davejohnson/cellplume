import Reader from 'atlas-reader'
import meta from './heart.json'

export async function request(path) {
  if (import.meta.env.MODE === 'offline') return readLocal(path)
  const response = await fetch(path, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw Error('Could not read data (HTTP ' + response.status + ').')
  return response
}

async function bytes(key, compressed, Type = Float32Array) {
  const response = await request('./heart/' + key + '.bin')
  const result = compressed
    ? new Response(response.body.pipeThrough(new DecompressionStream('gzip')))
    : response
  return new Type(await result.arrayBuffer())
}

export function heartSource() {
  return {
    meta,
    map: (i) => bytes('map' + i, false),
    field: async (i) => ({
      names: meta.categories[i],
      values: await bytes('field' + i, i > 0, meta.categories[i] ? Uint8Array : Float32Array)
    }),
    gene: (i) => bytes('gene' + i, true),
    ids: () => null
  }
}

// Each open owns its worker. Closing it rejects every pending request so stale
// replies cannot overwrite the next dataset or keep the previous file alive.
export async function fileSource(files) {
  const worker = new Reader()
  let sequence = 0
  const pending = new Map()
  let failure
  function close(reason = Error('File closed.')) {
    failure = reason
    worker.terminate()
    for (const op of pending.values()) op.reject(reason)
    pending.clear()
  }
  worker.onerror = (event) => close(Error(event.message || 'The file reader stopped.'))
  worker.onmessage = ({ data: { id, error, result } }) => {
    const op = pending.get(id)
    if (!op) return
    pending.delete(id)
    if (error) op.reject(Error(error))
    else op.resolve(result)
  }
  function read(action, ...args) {
    if (failure) return Promise.reject(failure)
    return new Promise((resolve, reject) => {
      const id = ++sequence
      pending.set(id, { resolve, reject })
      worker.postMessage({ id, action, args })
    })
  }
  try {
    const meta = await read('open', files)
    return {
      meta,
      close,
      map: (i) => read('map', i),
      field: (i) => read('field', i),
      gene: (i, layer) => read('gene', i, layer),
      profile: (row, layer) => read('profile', row, layer),
      ids: () => read('ids')
    }
  } catch (error) {
    close(error)
    throw error
  }
}

export function cachedGenes(source) {
  const cache = new Map()
  const capacity = Math.max(1, Math.floor((64 * 1024 ** 2) / (4 * source.meta.n)))
  return (index, layer = 0) => {
    const key = layer + '/' + index
    const result =
      cache.get(key) ??
      source
        .gene(index, layer)
        .then((values) => {
          if (values.length !== source.meta.n) throw Error('Incorrect gene length.')
          return values
        })
        .catch((error) => {
          if (cache.get(key) === result) cache.delete(key)
          throw error
        })
    cache.delete(key)
    cache.set(key, result)
    if (cache.size > capacity) cache.delete(cache.keys().next().value)
    return result
  }
}

export async function previewSource(entry) {
  const response = await request('./maps/' + entry.id + '.bin')
  const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const n = entry.cells
  const annotations = Object.keys(entry.fields)
  if (data.byteLength !== n * (8 + annotations.length)) throw Error('Incomplete map data.')
  return {
    meta: {
      name: entry.series + ' · ' + entry.name,
      n,
      annotations,
      entry,
      genes: [],
      layers: [],
      maps: [{ key: 'X_umap', rows: n, dims: 2 }]
    },
    map: () => new Float32Array(data, 0, n * 2),
    field: (i) => ({ names: entry.fields[annotations[i]], values: new Uint8Array(data, (8 + i) * n, n) }),
    ids: () => null
  }
}

// Browsers block fetch(file:). A classic script can load the specific packaged
// asset from disk without granting the app access to any other local files.
function readLocal(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = path + '.js'
    script.onerror = () => {
      script.remove()
      reject(Error('Missing offline data. Keep the entire Cellplume folder together.'))
    }
    script.onload = () => {
      script.remove()
      try {
        const binary = atob(script.payload)
        const data = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i)
        resolve(new Response(data))
      } catch (error) {
        reject(error)
      }
    }
    document.head.append(script)
  })
}
