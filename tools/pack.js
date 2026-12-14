import { mkdir, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import h5 from 'h5wasm/node'
import { hdfStore, openAnnData } from '../src/anndata.js'

await h5.ready
const file = new h5.File(process.argv[2], 'r')
const atlas = await openAnnData(hdfStore(file), 'Adult human heart')
const { meta } = atlas
if (meta.n !== 486134 || meta.genes.length !== 24) throw Error('Expected the heart excerpt')
const dir = 'public/heart/'
await mkdir(dir, { recursive: true })
async function save(key, data, compress) {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  await writeFile(dir + key + '.bin', compress ? gzipSync(bytes) : bytes)
}
for (const i of meta.maps.keys()) await save('map' + i, await atlas.map(i), false)
meta.categories = []
for (const i of meta.annotations.keys()) {
  const field = await atlas.field(i)
  meta.categories.push(field.names)
  await save('field' + i, field.values, i > 0)
}
for (const i of meta.genes.keys()) await save('gene' + i, await atlas.gene(i), true)
await writeFile('src/heart.json', JSON.stringify(meta, null, 2) + '\n')
file.close()
