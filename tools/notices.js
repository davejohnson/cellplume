import { readFile, writeFile } from 'node:fs/promises'

const packages = [
  '@fontsource-variable/inter',
  'lucide',
  'h5wasm',
  'zarrita',
  '@zarrita/storage',
  'numcodecs',
  'fflate',
  'unzipit',
  'reference-spec-reader'
]
const notices = [await readFile('CREDITS.md', 'utf8')]
for (const name of packages) {
  const dir = 'node_modules/' + name + '/'
  const file = name === 'h5wasm' ? 'LICENSE.txt' : name === 'unzipit' ? 'LICENSE.md' : 'LICENSE'
  notices.push(name + '\n\n' + (await readFile(dir + file, 'utf8')))
}
await writeFile('public/notices.txt', notices.join('\n\n-----\n\n'))
