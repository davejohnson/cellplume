// Map the pixel only after submitting the frame. This prevents counting a
// command submission as a completed draw and also checks the final canvas.
export function pixelReader(canvas, { device, format }) {
  const context = canvas.getContext('webgpu')
  const buffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  return async function read(x, y) {
    const encoder = device.createCommandEncoder()
    encoder.copyTextureToBuffer({ texture: context.getCurrentTexture(), origin: [x, y] }, { buffer }, [1, 1])
    device.queue.submit([encoder.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const [r, g, b, a] = new Uint8Array(buffer.getMappedRange())
    buffer.unmap()
    return format === 'bgra8unorm' ? [b, g, r, a] : [r, g, b, a]
  }
}
