import { join, dirname } from 'node:path'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import h5 from 'h5wasm/node'

export async function localHeart(path) {
  const meta = JSON.parse(await readFile('src/heart.json'))
  const map = await readFile('public/heart/map0.bin')
  const types = await readFile('public/heart/field0.bin')
  const ttn = gunzipSync(await readFile('public/heart/gene3.bin'))
  await mkdir(dirname(path), { recursive: true })
  await h5.ready
  const file = new h5.File(path, 'w')
  try {
    file
      .create_group('obsm')
      .create_dataset({
        name: 'X_umap',
        shape: [meta.n, 2],
        data: new Float32Array(map.buffer, map.byteOffset, 2 * meta.n)
      })
    const group = file.create_group('obs').create_group('cell_type')
    group.create_attribute('encoding-type', 'categorical')
    group.create_dataset({ name: 'categories', data: meta.categories[0] })
    group.create_dataset({ name: 'codes', data: new Uint8Array(types) })
    file.create_group('var').create_dataset({ name: '_index', data: ['TTN'] })
    file.create_dataset({
      name: 'X',
      shape: [meta.n, 1],
      data: new Float32Array(ttn.buffer, ttn.byteOffset, meta.n)
    })
  } finally {
    file.close()
  }
  return path
}

export async function zarrFixture(dir) {
  async function write(key, data) {
    const path = join(dir, key)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, ArrayBuffer.isView(data) ? data : JSON.stringify(data))
  }
  for (const group of ['', 'obsm', 'obs', 'var']) await write(group + '/.zgroup', { zarr_format: 2 })
  async function array(key, shape, dtype, data) {
    await write(key + '/.zarray', {
      zarr_format: 2,
      shape,
      chunks: shape,
      dtype,
      compressor: null,
      filters: null,
      order: 'C',
      fill_value: null
    })
    await write(key + '/' + shape.map(() => 0).join('.'), data)
  }
  await array('obsm/X_umap', [3, 2], '<f4', new Float32Array([-1, 0, 0, 0, 1, 0]))
  await array('var/_index', [2], '|S2', Buffer.from('G1G2'))
  await array('obs/_index', [3], '|S1', Buffer.from('abc'))
  await array('obs/cell_type', [3], '|S1', Buffer.from('BAA'))
  await array('X', [3, 2], '<f4', new Float32Array([0, 1, 2, 0, 4, 3]))
  return dir
}

export async function zarr3Fixture(dir) {
  async function write(key, bytes) {
    const path = join(dir, key)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, ArrayBuffer.isView(bytes) ? bytes : JSON.stringify(bytes))
  }
  for (const group of ['', 'obsm', 'obs'])
    await write(group + '/zarr.json', { zarr_format: 3, node_type: 'group', attributes: {} })
  async function array(key, shape, data_type, data) {
    await write(key + '/zarr.json', {
      zarr_format: 3,
      node_type: 'array',
      shape,
      data_type,
      chunk_grid: { name: 'regular', configuration: { chunk_shape: shape } },
      chunk_key_encoding: { name: 'default', configuration: { separator: '/' } },
      fill_value: 0,
      codecs: [{ name: 'bytes', configuration: { endian: 'little' } }],
      attributes: {}
    })
    await write(key + '/c/' + shape.map(() => 0).join('/'), data)
  }
  await array('obsm/X_umap', [4, 2], 'float32', new Float32Array([0, 1, 2, 0, 1, 3, 2, 2]))
  await array('obs/measurement', [4], 'float32', new Float32Array([1, 2, 3, 0]))
  return dir
}
