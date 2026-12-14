import { readFile, writeFile, copyFile, rename, readdir, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

await rename('offline/explore.html', 'offline/index.html')
const index = await readFile('offline/index.html', 'utf8')
await writeFile(
  'offline/index.html',
  index.replace('type="module" crossorigin', 'defer').replaceAll(' crossorigin ', ' ')
)
for (const key of ['notices.txt', 'mark.svg']) await copyFile('public/' + key, 'offline/' + key)
for (const key of await readdir('public', { recursive: true })) {
  if (key.endsWith('.bin') || key === 'catalog.json') {
    const data = await readFile('public/' + key)
    await mkdir(dirname('offline/' + key), { recursive: true })
    await writeFile(
      'offline/' + key + '.js',
      'document.currentScript.payload="' + data.toString('base64') + '"\n'
    )
  }
}
