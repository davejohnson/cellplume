import { hdfStore, openAnnData, zarrStore } from './anndata.js'

let atlas
async function open(files) {
  const file = files[0]
  if (file.webkitRelativePath) {
    return openAnnData(await zarrStore(files), file.webkitRelativePath.split('/')[0])
  }
  const { default: h5 } = await import('h5wasm')
  const { FS } = await h5.ready
  FS.mkdir('/data')
  FS.mount(FS.filesystems.WORKERFS, { files: [file] }, '/data')
  const hdf = new h5.File('/data/' + file.name, 'r')
  return openAnnData(hdfStore(hdf), file.name)
}

self.onmessage = async ({ data: { id, action, args } }) => {
  try {
    if (action === 'open') atlas = await open(args[0])
    const result = action === 'open' ? atlas.meta : await atlas[action](...args)
    const buffer = result?.buffer ?? result?.values?.buffer
    self.postMessage({ id, result }, buffer ? [buffer] : [])
  } catch (error) {
    self.postMessage({ id, error: error.message || 'Unable to read the AnnData file.' })
  }
}
