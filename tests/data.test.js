import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { gunzipSync, crc32 } from 'node:zlib'
import { openAnnData, hdfStore, categorical } from '../src/anndata.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import h5 from 'h5wasm/node'

test('the 52 packed maps reproduce the reference UMAP and group checksums', async () => {
  const entries = JSON.parse(await readFile('public/catalog.json'))
  assert.equal(entries.length, 52)
  for (const e of entries) {
    const packed = await readFile('public/maps/' + e.id + '.bin')
    assert.equal(packed.length, e.preview)
    const raw = gunzipSync(packed)
    assert.equal(raw.length, (8 + Object.keys(e.fields).length) * e.cells)
    assert.equal(crc32(raw.subarray(0, e.cells * 8)), e.xyCRC)
    assert.equal(crc32(new Float32Array(raw.subarray(8 * e.cells, 9 * e.cells))), e.codesCRC)
  }
})
test('unknown categories remain distinct from the first label', () => {
  assert.deepEqual(categorical([0, -1, 1], ['A', 'B']), {
    names: ['A', 'B', 'Missing'],
    values: Uint8Array.of(0, 2, 1)
  })
  assert.throws(() => categorical([2], ['A', 'B']), /Invalid category/)
})
test('dense, compressed CSR and CSC return the same rows including zeros and duplicates', async (t) => {
  await h5.ready
  const dir = await mkdtemp(join(tmpdir(), 'cellglass-fixture-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = new h5.File(join(dir, 'sparse.h5ad'), 'w')
  t.after(() => file.close())
  file.create_group('var').create_dataset({ name: '_index', data: ['A', 'B'] })
  file.create_group('obs').create_dataset({ name: '_index', data: ['a', 'b', 'c', 'd'] })
  file.create_dataset({ name: 'X', shape: [4, 2], data: [1, 2, 0, 0, 0, 5, 0, 0] })
  const layers = file.create_group('layers')
  for (const kind of ['csc', 'csr']) {
    const g = layers.create_group(kind)
    g.create_attribute('encoding-type', kind + '_matrix')
    g.create_attribute('shape', new Int32Array([4, 2]))
    g.create_dataset({ name: 'indptr', data: new Int32Array(kind === 'csr' ? [0, 2, 2, 4, 4] : [0, 1, 4]) })
    g.create_dataset({ name: 'indices', data: new Int32Array(kind === 'csr' ? [0, 1, 1, 1] : [0, 0, 2, 2]) })
    g.create_dataset({ name: 'data', data: new Float32Array([1, 2, 1, 4]), compression: 6, chunks: [2] })
  }
  const data = await openAnnData(hdfStore(file), 'sparse.h5ad')
  assert.equal(data.meta.layers.length, 3)
  for (const i of [0, 1, 2]) assert.deepEqual([...(await data.gene(1, i))], [2, 0, 5, 0])
  for (const i of [0, 1, 2]) assert.deepEqual([...(await data.profile(2, i))], [0, 5])
  assert.deepEqual([...(await data.map(0))], [1, 2, 0, 0, 0, 5, 0, 0])
  assert.deepEqual(await data.ids(), ['a', 'b', 'c', 'd'])
})
