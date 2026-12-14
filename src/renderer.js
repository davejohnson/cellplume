import { projection, pointDiameter } from './camera.js'

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec4 color;
uniform mat4 clip;
uniform vec3 center;
uniform float size;
uniform bool depth;
out vec4 ink;
void main() {
  gl_Position = clip * vec4(position - center, 1.);
  if (!depth) gl_Position.z = 0.9 - color.a;
  gl_PointSize = size;
  ink = color;
}`
const fragment = `#version 300 es
precision highp float;
in vec4 ink;
uniform float opacity;
out vec4 pixel;
void main() {
  float d = distance(gl_PointCoord, vec2(.5));
  if (d > .5) discard;
  pixel = vec4(ink.rgb, opacity * ink.a * (1. - smoothstep(.32, .53, d)));
}`

function program(gl) {
  const id = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment]
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(id, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(id)
  if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(id))
  gl.useProgram(id)
  return Object.fromEntries(
    ['clip', 'center', 'depth', 'size', 'opacity'].map((k) => [k, gl.getUniformLocation(id, k)])
  )
}

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    powerPreference: 'high-performance'
  })
  if (!gl) throw Error('WebGL 2 is unavailable. Enable hardware acceleration or use a WebGL 2 browser.')
  const uniforms = program(gl)
  const position = gl.createBuffer()
  const paint = gl.createBuffer()
  const target = gl.createFramebuffer()
  const rgba = gl.createRenderbuffer()
  const depthBuffer = gl.createRenderbuffer()
  const maxSize = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)
  let points, colors, dims, count, cached, frameWidth, frameHeight
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(16 / 255, 18 / 255, 22 / 255, 1)

  function upload(data, channels, offset, buffer, type) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(offset)
    gl.vertexAttribPointer(offset, channels, type, type === gl.UNSIGNED_BYTE, 0, 0)
    cached = null
  }

  function prepare(state) {
    if (points !== state.points || dims !== state.dims) {
      points = state.points
      dims = state.dims
      count = points.length / dims
      upload(points, dims, 0, position, gl.FLOAT)
    }
    if (colors !== state.rgba) {
      colors = state.rgba
      upload(colors, 4, 1, paint, gl.UNSIGNED_BYTE)
    }
  }

  function draw(matrix, center, depth, size, opacity) {
    gl.uniformMatrix4fv(uniforms.clip, false, matrix)
    gl.uniform3fv(uniforms.center, center)
    gl.uniform1i(uniforms.depth, depth)
    gl.uniform1f(uniforms.size, size)
    gl.uniform1f(uniforms.opacity, opacity)
    gl.drawArrays(gl.POINTS, 0, count)
  }
  function clear() {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
  }

  function resizeTarget(w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    if (w === frameWidth && h === frameHeight) return
    for (const [buffer, format, attachment] of [
      [rgba, gl.RGBA8, gl.COLOR_ATTACHMENT0],
      [depthBuffer, gl.DEPTH_COMPONENT16, gl.DEPTH_ATTACHMENT]
    ]) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer)
      gl.renderbufferStorage(gl.RENDERBUFFER, format, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer)
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw Error('Not enough GPU memory for this map. Reduce the window size.')
    }
    frameWidth = w
    frameHeight = h
    cached = null
  }

  function render(state, ratio = Math.min(devicePixelRatio, 2)) {
    const { camera, size, opacity, depth } = state
    const w = Math.round(canvas.clientWidth * ratio),
      h = Math.round(canvas.clientHeight * ratio)
    if (!w || !h) return
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      cached = null
    }
    prepare(state)
    const diameter = pointDiameter(state, ratio)
    const margin = 192
    const width = w + 2 * margin,
      height = h + 2 * margin
    if ((depth && !state.zooming) || count < 100000 || Math.max(width, height) > maxSize) {
      cached = null
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, w, h)
      clear()
      draw(projection(camera, w / ratio, h / ratio, depth), camera.center, depth, diameter, opacity)
      return
    }

    // A moving zoom can display a crop of the last full render for one gesture.
    // Once it settles we always reproject every row at the final magnification.
    resizeTarget(width, height)
    if (cached && (cached.yaw !== camera.yaw || cached.pitch !== camera.pitch)) cached = null
    if (
      state.zooming &&
      cached &&
      cached.center === camera.center &&
      cached.opacity === opacity &&
      cached.size === size &&
      cached.zoom !== camera.zoom
    ) {
      const factor = cached.zoom / camera.zoom
      const cx = width / 2 + ratio * (cached.x - factor * camera.x)
      const cy = height / 2 - ratio * (cached.y - factor * camera.y)
      const x0 = Math.round(cx - (w * factor) / 2),
        x1 = Math.round(cx + (w * factor) / 2)
      const y0 = Math.round(cy - (h * factor) / 2),
        y1 = Math.round(cy + (h * factor) / 2)
      if (factor >= 0.65 && x0 >= 0 && y0 >= 0 && x1 <= width && y1 <= height) {
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
        gl.blitFramebuffer(x0, y0, x1, y1, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        return
      }
    }
    const dx = Math.round((camera.x - (cached?.x ?? 0)) * ratio)
    const dy = Math.round((camera.y - (cached?.y ?? 0)) * ratio)
    let x = margin - dx,
      y = margin + dy
    if (
      !cached ||
      cached.center !== camera.center ||
      cached.zoom !== camera.zoom ||
      cached.opacity !== opacity ||
      cached.diameter !== diameter ||
      Math.abs(dx) > margin ||
      Math.abs(dy) > margin
    ) {
      gl.viewport(0, 0, width, height)
      clear()
      const m = projection(camera, w / ratio, h / ratio, depth)
      for (let i = 0; i < 16; i += 4) {
        m[i] *= w / width
        m[i + 1] *= h / height
      }
      draw(m, camera.center, depth, diameter, opacity)
      cached = { ...camera, size, opacity, diameter }
      x = y = margin
    }
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
    gl.blitFramebuffer(x, y, x + w, y + h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }
  // WebGL and WebGPU share each view. Release the old arrays and framebuffer
  // storage while another renderer is active or a comparison is closed.
  function release() {
    if (!points) return
    points = colors = cached = null
    for (const buffer of [position, paint]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, 0, gl.STATIC_DRAW)
    }
    if (frameWidth && !gl.isContextLost()) {
      resizeTarget(1, 1)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
  }
  return { gl, render, prepare, draw, clear, release }
}
