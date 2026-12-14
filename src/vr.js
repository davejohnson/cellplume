import { rotation } from './camera.js'

function product(a, b) {
  const out = new Float32Array(16)
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 4; j++) out[i] += a[(i % 4) + 4 * j] * b[(i & ~3) + j]
  }
  return out
}

// The center starts 1.4 metres in front of the initial head pose.
export function model(camera, turn) {
  const r = rotation({ ...camera, yaw: camera.yaw + turn })
  const scale = 1.25 / (Math.max(...camera.span) || 1)
  return [
    r[0] * scale,
    r[3] * scale,
    r[6] * scale,
    0,
    r[1] * scale,
    r[4] * scale,
    r[7] * scale,
    0,
    r[2] * scale,
    r[5] * scale,
    r[8] * scale,
    0,
    0,
    0,
    -1.4,
    1
  ]
}

export async function enterVR(renderer, state, ended) {
  const session = await navigator.xr.requestSession('immersive-vr')
  const { gl, clear, draw, prepare } = renderer
  session.addEventListener(
    'end',
    () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      ended()
    },
    { once: true }
  )
  try {
    await gl.makeXRCompatible()
    const space = await session.requestReferenceSpace('local')
    const layer = new XRWebGLLayer(session, gl, { antialias: false })
    session.updateRenderState({ baseLayer: layer })
    prepare(state)
    let turn = 0
    session.addEventListener('select', () => {
      turn += Math.PI / 8
    })
    function frame(time, xrFrame) {
      session.requestAnimationFrame(frame)
      const pose = xrFrame.getViewerPose(space)
      if (!pose) return
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
      clear()
      const object = model(state.camera, turn)
      for (const view of pose.views) {
        const v = layer.getViewport(view)
        gl.viewport(v.x, v.y, v.width, v.height)
        const clip = product(view.projectionMatrix, product(view.transform.inverse.matrix, object))
        draw(clip, state.camera.center, true, state.size * 1.8, state.opacity)
      }
    }
    session.requestAnimationFrame(frame)
    return session
  } catch (error) {
    await session.end()
    throw error
  }
}
