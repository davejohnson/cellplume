// Repack published UMAP and annotation chunks using the Cellglass range index.
// Pass the upstream checkout path and optionally a directory of saved ranges.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { inflateSync, gzipSync, crc32 } from 'node:zlib'
import assert from 'node:assert/strict'

const [, , upstream, saved] = process.argv
const json = async (path) => JSON.parse(await readFile(upstream + '/' + path, 'utf8'))
const entries = await json('Resources/Catalog.json')
const plans = await json('Resources/Previews.json')
const { checks } = await json('Docs/catalog-checks.json')
await mkdir('public/maps', { recursive: true })

async function getPart(plan, i, j) {
  const [start, end] = plan.ranges[j]
  if (saved) return readFile(saved + '/' + i + '-' + j)
  assert.match(plan.url, /^https:\/\/datasets\.cellxgene\.cziscience\.com\/[a-f0-9-]+\.h5ad$/)
  const response = await fetch(plan.url, {
    signal: AbortSignal.timeout(60000),
    redirect: 'error',
    headers: { Range: 'bytes=' + start + '-' + (end - 1), 'If-Match': plan.etag }
  })
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('etag'), plan.etag)
  return Buffer.from(await response.arrayBuffer())
}

function decode(plan, ranges, spec) {
  const [rows, cols = 1] = spec.shape
  const [height, width = 1] = spec.block
  const Type = { '<f4': Float32Array, '|i1': Int8Array, '<i2': Int16Array }[spec.dtype]
  const result = new Type(rows * cols)
  for (const [offset, length, r, c = 0] of spec.tiles) {
    const j = plan.ranges.findIndex(([lo, hi]) => offset >= lo && offset + length <= hi)
    const pos = offset - plan.ranges[j][0]
    const raw = inflateSync(ranges[j].subarray(pos, pos + length))
    const tile = new Type(raw.buffer, raw.byteOffset, raw.byteLength / Type.BYTES_PER_ELEMENT)
    assert.equal(tile.length, width * height)
    for (let y = 0; y < height && r * height + y < rows; y++) {
      for (let x = 0; x < width && c * width + x < cols; x++) {
        result[(r * height + y) * cols + c * width + x] = tile[y * width + x]
      }
    }
  }
  return result
}

for (const [i, entry] of entries.entries()) {
  const plan = plans.find((d) => d.id === entry.id)
  const check = checks.find((d) => d.id === entry.id)
  assert.equal(plan.url, entry.url)
  const chunks = []
  for (const [j, [lo, hi]] of plan.ranges.entries()) {
    const chunk = await getPart(plan, i, j)
    assert.equal(chunk.length, hi - lo)
    chunks.push(chunk)
  }
  const xy = decode(plan, chunks, plan.arrays['obsm/X_umap'])
  assert.equal(xy.length, entry.cells * 2)
  assert.equal(crc32(xy), check.xy_crc32)
  const parts = [Buffer.from(xy.buffer)]
  const fields = {}
  for (const [path, spec] of Object.entries(plan.arrays)) {
    if (!spec.labels) continue
    const key = path.split('/')[1]
    const values = decode(plan, chunks, spec)
    if (key === 'cell_type') assert.equal(crc32(new Float32Array(values)), check.cell_type_crc32)
    assert.equal(values.length, entry.cells)
    assert.ok(spec.labels.length <= 256 && values.every((x) => x >= 0 && x < spec.labels.length))
    fields[key] = spec.labels
    parts.push(Buffer.from(values))
  }
  const data = gzipSync(Buffer.concat(parts))
  await writeFile('public/maps/' + entry.id + '.bin', data)
  Object.assign(entry, {
    fields,
    preview: data.length,
    xyCRC: check.xy_crc32,
    codesCRC: check.cell_type_crc32
  })
}
await writeFile('public/catalog.json', JSON.stringify(entries, null, 2) + '\n')
console.log('Verified', entries.length, 'published maps and cell-type checksums')
