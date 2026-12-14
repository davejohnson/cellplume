const canvas = document.querySelector('canvas')
const status = document.querySelector('[role=status]')
const choices = [...document.querySelectorAll('.switch button')]

async function preview() {
  const response = await fetch('./preview.bin', { signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw Error('Preview returned HTTP ' + response.status)
  const data = new DataView(await response.arrayBuffer())
  if (!data.byteLength || data.byteLength % 13) throw Error('Incomplete map preview')
  const ctx = canvas.getContext('2d')
  function show(layer) {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.globalAlpha = 0.85
    for (let i = 0; i < data.byteLength; i += 13) {
      const c = i + 4 + 3 * layer
      ctx.fillStyle = 'rgb(' + [0, 1, 2].map((k) => data.getUint8(c + k)).join(',') + ')'
      ctx.beginPath()
      ctx.arc(data.getUint16(i, true), data.getUint16(i + 2, true), 2.05, 0, 2 * Math.PI)
      ctx.fill()
    }
    const label = layer ? choices[layer].textContent + ' expression' : 'cell type'
    canvas.setAttribute('aria-label', 'Sample of the adult heart UMAP colored by ' + label)
    document.querySelector('.legend').hidden = layer === 0
    choices.forEach((button, i) => (button.ariaPressed = String(layer === i)))
  }
  show(0)
  status.hidden = true
  choices.forEach((button, i) => {
    button.disabled = false
    button.onclick = () => show(i)
  })
}

preview().catch((error) => {
  console.error(error)
  status.textContent = 'Map preview unavailable. Reload to retry or open the explorer.'
})
