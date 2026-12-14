import { readFile, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { colors, groupsFor } from '../src/analysis.js'
import { fit, projector } from '../src/camera.js'

const { categories, genes, n } = JSON.parse(await readFile('src/heart.json'))
const points = new Float32Array((await readFile('public/heart/map0.bin')).buffer)
const field = { names: categories[0], values: await readFile('public/heart/field0.bin') }
const layers = [colors(field, groupsFor(field, points, 2))]
for (const name of ['TTN', 'PECAM1']) {
  const bytes = gunzipSync(await readFile('public/heart/gene' + genes.indexOf(name) + '.bin'))
  layers.push(colors({ values: new Float32Array(bytes.buffer) }, [], null, true))
}

// Reuse the explorer's full-data scales. Only the landing page uses a sample.
// Each record has two 16-bit screen coordinates followed by three RGB triples.
const project = projector(fit(points, 2), 1200, 1200)
const stride = 12
const data = Buffer.alloc(Math.ceil(n / stride) * 13)
for (let row = 0, offset = 0; row < n; row += stride, offset += 13) {
  const [x, y] = project(points[2 * row], points[2 * row + 1])
  data.writeUInt16LE(Math.round(x), offset)
  data.writeUInt16LE(Math.round(y), offset + 2)
  layers.forEach(({ rgba }, i) => data.set(rgba.subarray(4 * row, 4 * row + 3), offset + 4 + 3 * i))
}
await writeFile('public/preview.bin', data)
