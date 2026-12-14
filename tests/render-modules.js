import { resolve } from 'node:path'

export async function serveRenderModules(page) {
  await page.route('**/bench/*.js', (route) => {
    const module = new URL(route.request().url()).pathname.split('/').pop()
    if (!['renderer.js', 'camera.js', 'webgpu.js', 'readback.js'].includes(module)) return route.abort()
    const folder = module === 'readback.js' ? 'tests' : 'src'
    return route.fulfill({ path: resolve(folder, module), contentType: 'text/javascript' })
  })
}
