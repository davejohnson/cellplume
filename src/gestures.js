import { $, report } from './ui.js'
import { zoomAt, projector, hitTest } from './camera.js'

export function gestures(canvas, getState, redraw, select, inspect, reset) {
  const touches = new Map()
  let drag
  const center = () => {
    const [a, b] = [...touches.values()]
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]
  }
  function local(e) {
    const rect = canvas.getBoundingClientRect()
    return [e.clientX - rect.left, e.clientY - rect.top]
  }
  function zoom(factor, x, y) {
    zoomAt(getState().camera, factor, x - canvas.clientWidth / 2, y - canvas.clientHeight / 2)
    redraw(true)
  }
  canvas.parentElement.onwheel = (e) => {
    e.preventDefault()
    if (getState()) zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), ...local(e))
  }
  canvas.ondblclick = reset
  canvas.onpointerdown = (e) => {
    const state = getState()
    if (!state || e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    const [x, y] = local(e)
    touches.set(e.pointerId, [x, y])
    if (touches.size > 1) {
      drag = null
      $('brush').firstElementChild.removeAttribute('points')
      return
    }
    const mode = e.shiftKey ? 'rectangle' : e.altKey ? 'lasso' : state.mode
    drag = {
      x,
      y,
      mode,
      path: [[x, y]],
      camera: { ...state.camera },
      rotate: state.depth && !e.metaKey && !e.ctrlKey
    }
  }
  canvas.onpointermove = (e) => {
    if (!touches.has(e.pointerId)) return
    const [x, y] = local(e)
    const { camera } = getState()
    if (touches.size > 1) {
      const [ax, ay, d] = center()
      touches.set(e.pointerId, [x, y])
      const [bx, by, next] = center()
      camera.x += bx - ax
      camera.y += by - ay
      if (d) zoom(next / d, bx, by)
      return
    }
    touches.set(e.pointerId, [x, y])
    if (!drag) return
    const dx = x - drag.x,
      dy = y - drag.y
    if (drag.mode === 'move') {
      if (drag.rotate) {
        camera.yaw = drag.camera.yaw + dx * 0.008
        camera.pitch = drag.camera.pitch + dy * 0.008
      } else {
        camera.x = drag.camera.x + dx
        camera.y = drag.camera.y + dy
      }
      redraw()
      return
    }
    if (drag.mode === 'rectangle') drag.path[1] = [x, y]
    else {
      const last = drag.path.at(-1)
      if (Math.hypot(x - last[0], y - last[1]) > 3) drag.path.push([x, y])
    }
    const path =
      drag.mode === 'rectangle'
        ? [
            [drag.x, drag.y],
            [x, drag.y],
            [x, y],
            [drag.x, y]
          ]
        : drag.path
    const rect = canvas.getBoundingClientRect(),
      origin = $('maps').getBoundingClientRect()
    $('brush').firstElementChild.setAttribute(
      'points',
      path.map(([a, b]) => [a + rect.left - origin.left, b + rect.top - origin.top].join(',')).join(' ')
    )
  }
  canvas.onlostpointercapture = (e) => {
    touches.delete(e.pointerId)
    drag = null
    $('brush').firstElementChild.removeAttribute('points')
  }
  canvas.onpointerup = (e) => {
    if (!drag) return
    const { camera, points, dims, selection } = getState()
    const project = projector(camera, canvas.clientWidth, canvas.clientHeight)
    if (drag.mode === 'move') {
      const [x, y] = local(e)
      if (Math.hypot(drag.x - x, drag.y - y) < 3) inspect(hitTest(points, dims, project, [[x, y]], selection))
    } else if (drag.path.length >= (drag.mode === 'rectangle' ? 2 : 3)) {
      select(hitTest(points, dims, project, drag.path))
    } else report(Error('Drag across the map to select cells.'))
  }
}
