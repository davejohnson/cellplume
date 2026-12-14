import { projection, pointDiameter } from './camera.js'

// One atomic operation per visible cell. The high byte is the same priority
// used for depth in WebGL. The row breaks ties independently of thread order.
const shader = `
struct View {
  center: vec2f,
  scale: vec2f,
  offset: vec2f,
  extent: vec2u,
  radius: f32,
  opacity: f32,
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> points: array<vec2f>;
@group(0) @binding(2) var<storage, read> paint: array<u32>;
@group(0) @binding(3) var<storage, read_write> bins: array<atomic<u32>>;

@compute @workgroup_size(256)
fn project(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let row = id.x + id.y * groups.x * 256u;
  if (row >= arrayLength(&points)) { return; }
  let p = (points[row] - view.center) * view.scale + view.offset;
  if (any(p < vec2f(0)) || any(p >= vec2f(view.extent))) { return; }
  let pixel = vec2u(p);
  let key = (paint[row] & 0xff000000u) | row;
  atomicMax(&bins[pixel.y * view.extent.x + pixel.x], key);
}

// The render pass reads the completed bins as ordinary, immutable integers.
@group(0) @binding(4) var<storage, read> grid: array<u32>;
@vertex fn triangle(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2. - 1., f32(i & 2u) * 2. - 1., 0., 1.);
}

fn neighbors(i: i32, a: i32, b: i32) -> u32 {
  return max(max(grid[i-a],grid[i+a]), max(grid[i-b],grid[i+b]));
}

@fragment fn shade(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let p = vec2i(pixel.xy);
  let w = i32(view.extent.x);
  let address = p.y * w + p.x;
  let background = vec3f(16., 18., 22.) / 255.;
  // Four extra pixels around the pan cache keep all neighborhood reads in bounds.
  if (any(p < vec2i(4)) || any(p >= vec2i(view.extent) - 4)) {
    return vec4f(background, 1.);
  }
  var winner = grid[address];
  var coverage = 1.;
  // Expand occupied pixels to the requested mark diameter. A center always
  // owns its own pixel. Only sample neighbors for unoccupied pixels.
  if (winner == 0u && view.radius > 0.5) {
    let radius = view.radius + 0.5;
    // Most marks fit within two pixels. Search those rings nearest-first
    // without branching for each tap, then handle larger marks as needed.
    var distance = 1.;
    winner = neighbors(address, 1, w);
    if (winner == 0u && radius > sqrt(2.)) {
      distance = sqrt(2.);
      winner = neighbors(address, w-1, w+1);
    }
    if (winner == 0u && radius > 2.) {
      distance = 2.;
      winner = neighbors(address, 2, w*2);
    }
    if (winner == 0u && radius > sqrt(5.)) {
      distance = sqrt(5.);
      winner = max(neighbors(address, w-2, w+2), neighbors(address, w*2-1, w*2+1));
    }
    if (winner == 0u && radius > sqrt(8.)) {
      let reach = i32(radius);
      var best = radius * radius;
      for (var y = -reach; y <= reach; y++) {
        for (var x = -reach; x <= reach; x++) {
          let d = f32(x*x + y*y);
          if (d < 8. || d > best) { continue; }
          let cell = grid[address + y*w + x];
          if (cell != 0u && (d < best || cell > winner)) {
            best = d;
            winner = cell;
          }
        }
      }
      distance = sqrt(best);
    }
    coverage = clamp(radius - distance, 0., 1.);
  }
  if (winner == 0u) { return vec4f(background, 1.); }
  let color = unpack4x8unorm(paint[winner & 0xffffffu]);
  return vec4f(mix(background, color.rgb, coverage * color.a * view.opacity), 1.);
}`

const panLimit = 192
const margin = panLimit + 4
export async function initWebGPU(onFailure) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) return null
  const device = await adapter.requestDevice()
  const format = navigator.gpu.getPreferredCanvasFormat()
  try {
    const module = device.createShaderModule({ code: shader })
    const [project, shade] = await Promise.all([
      device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'project' } }),
      device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'triangle' },
        fragment: { module, entryPoint: 'shade', targets: [{ format }] }
      })
    ])
    device.lost.then((info) => {
      if (info.reason !== 'destroyed') onFailure(Error(info.message || 'GPU device lost.'))
    })
    device.addEventListener('uncapturederror', (event) => onFailure(event.error))
    return { device, format, project, shade }
  } catch (error) {
    device.destroy()
    throw error
  }
}

export function supportsGrid(gpu, state, ratio, canvas) {
  if (
    !gpu ||
    state.depth ||
    state.dims !== 2 ||
    state.points.length < 200000 ||
    state.points.length > 2 * 2 ** 24 ||
    pointDiameter(state, ratio) > 8
  )
    return false
  const { limits } = gpu.device
  const width = Math.round(canvas.clientWidth * ratio) + 2 * margin
  const height = Math.round(canvas.clientHeight * ratio) + 2 * margin
  return (
    Math.max(width, height) <= limits.maxTextureDimension2D &&
    Math.max(width * height * 4, state.points.byteLength) <= limits.maxStorageBufferBindingSize
  )
}

export function createGridRenderer(canvas, gpu) {
  const { device, format, project, shade } = gpu
  const context = canvas.getContext('webgpu')
  if (!context) throw Error('Cannot create a WebGPU canvas.')
  context.configure({
    device,
    format,
    alphaMode: 'opaque',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC
  })
  const uniforms = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const params = new Float32Array(12)
  const extent = new Uint32Array(params.buffer, 24, 2)
  let positions, colors, grid, image, computeGroup, renderGroup, cached, points, rgba

  function upload(buffer, array) {
    if (!buffer || buffer.size !== array.byteLength) {
      buffer?.destroy()
      buffer = device.createBuffer({
        size: array.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      })
      computeGroup = null
    }
    device.queue.writeBuffer(buffer, 0, array)
    cached = null
    return buffer
  }

  function prepare(state, w, h) {
    if (points !== state.points) {
      positions = upload(positions, state.points)
      points = state.points
    }
    if (rgba !== state.rgba) {
      colors = upload(colors, state.rgba)
      rgba = state.rgba
    }
    if (!image || canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      const width = w + margin * 2,
        height = h + margin * 2
      grid?.destroy()
      image?.destroy()
      grid = device.createBuffer({
        size: width * height * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      })
      image = device.createTexture({
        size: [width, height],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
      })
      extent.set([width, height])
      cached = computeGroup = null
    }
    if (!computeGroup) {
      const bind = (pipeline, bindings) =>
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: bindings.map(([binding, buffer]) => ({ binding, resource: { buffer } }))
        })
      computeGroup = bind(project, [
        [0, uniforms],
        [1, positions],
        [2, colors],
        [3, grid]
      ])
      renderGroup = bind(shade, [
        [0, uniforms],
        [2, colors],
        [4, grid]
      ])
    }
  }

  function render(state, ratio = Math.min(devicePixelRatio, 2)) {
    const w = Math.round(canvas.clientWidth * ratio),
      h = Math.round(canvas.clientHeight * ratio)
    if (!w || !h) return
    prepare(state, w, h)
    const { camera, opacity } = state
    const diameter = pointDiameter(state, ratio)
    const m = projection(camera, w / ratio, h / ratio, false)
    const sx = (m[0] * w) / 2,
      sy = (-m[5] * h) / 2
    const x = Math.round(camera.x * ratio),
      y = Math.round(camera.y * ratio)
    const [cx, cy] = camera.center
    const encoder = device.createCommandEncoder()
    // Preserve the projected image across whole-pixel pans only. All zoom
    // frames, including wheel and pinch updates, use the original positions.
    if (
      !cached ||
      sx !== cached.sx ||
      sy !== cached.sy ||
      cx !== cached.cx ||
      cy !== cached.cy ||
      opacity !== cached.opacity ||
      diameter !== cached.diameter ||
      Math.abs(x - cached.x) > panLimit ||
      Math.abs(y - cached.y) > panLimit
    ) {
      params.set([cx, cy, sx, sy, extent[0] / 2 + x, extent[1] / 2 + y])
      params.set([diameter / 2, opacity], 8)
      device.queue.writeBuffer(uniforms, 0, params)
      encoder.clearBuffer(grid)
      const pass = encoder.beginComputePass()
      pass.setPipeline(project)
      pass.setBindGroup(0, computeGroup)
      const groups = Math.ceil(points.length / 512)
      const rows = Math.ceil(groups / device.limits.maxComputeWorkgroupsPerDimension)
      pass.dispatchWorkgroups(Math.ceil(groups / rows), rows)
      pass.end()
      const paint = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: image.createView(),
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: [0, 0, 0, 1]
          }
        ]
      })
      paint.setPipeline(shade)
      paint.setBindGroup(0, renderGroup)
      paint.draw(3)
      paint.end()
      cached = { cx, cy, sx, sy, x, y, diameter, opacity }
    }
    const origin = [margin + cached.x - x, margin + cached.y - y]
    encoder.copyTextureToTexture({ texture: image, origin }, { texture: context.getCurrentTexture() }, [w, h])
    device.queue.submit([encoder.finish()])
  }

  function destroy() {
    context.unconfigure()
    for (const buffer of [uniforms, positions, colors, grid, image]) buffer?.destroy()
  }
  return { render, destroy }
}
