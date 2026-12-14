import {
  createElement,
  Database,
  ChevronDown,
  Search,
  FolderOpen,
  Download,
  CircleQuestionMark,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowDownWideNarrow,
  SlidersHorizontal,
  RotateCcw,
  ChartScatter,
  Columns2,
  Hand,
  SquareDashed,
  Lasso,
  Maximize,
  Focus,
  Blend,
  X,
  Minus,
  Plus,
  Scan,
  CircleDot,
  Dna,
  Info,
  Pin,
  FileUp,
  LayoutGrid,
  Image,
  Table2,
  Check,
  Folder,
  ArrowDownAZ,
  CircleCheck
} from 'lucide'

const icons = {
  Database,
  ChevronDown,
  Search,
  FolderOpen,
  Download,
  CircleQuestionMark,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowDownWideNarrow,
  SlidersHorizontal,
  RotateCcw,
  ChartScatter,
  Columns2,
  Hand,
  SquareDashed,
  Lasso,
  Maximize,
  Focus,
  Blend,
  X,
  Minus,
  Plus,
  Scan,
  CircleDot,
  Dna,
  Info,
  Pin,
  FileUp,
  LayoutGrid,
  Image,
  Table2,
  Check,
  Folder,
  ArrowDownAZ,
  CircleCheck
}
export const $ = (id) => document.getElementById(id)
export const icon = (name) => createElement(icons[name], { class: 'lucide', 'aria-hidden': 'true' })
export const fmt = (n) => n.toLocaleString('en-US')
export const number = (n) => (Number.isFinite(n) ? Number(n.toPrecision(4)).toString() : '—')
export const percent = (n) => (Number.isFinite(n) ? (100 * n).toFixed(1) + '%' : '—')
export const title = (s) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
export const mapName = (key) => (key.startsWith('X_') ? key.slice(2).toUpperCase() : title(key))
export function el(tag, text, className) {
  const item = document.createElement(tag)
  if (text != null) item.textContent = text
  if (className) item.className = className
  return item
}
export function button(text, handler, className) {
  const b = el('button', text, className)
  b.onclick = handler
  return b
}
export function options(selector, names) {
  selector.replaceChildren(...names.map((n, i) => new Option(n, i)))
}
export function modal(heading, wide = false) {
  const dialog = $('dialog')
  dialog.querySelector('h1').textContent = heading
  dialog.classList.toggle('wide', wide)
  $('content').replaceChildren()
  if (!dialog.open) dialog.showModal()
  return $('content')
}
export function card(symbol, heading, detail, action) {
  const b = button(null, action, 'card')
  const body = el('div')
  body.append(el('strong', heading), el('small', detail))
  b.append(icon(symbol), body)
  return b
}
export function report(error) {
  if ($('dialog').open) $('dialog').close()
  $('error').querySelector('span').textContent = error.message
  $('error').hidden = false
}
export function save(name, blob) {
  const a = el('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
for (const node of document.querySelectorAll('[data-icon]')) node.replaceWith(icon(node.dataset.icon))
$('dismiss').onclick = () => $('dialog').close()
$('dialog').onclick = (e) => {
  if (e.target === $('dialog') && !e.target.matches(':hover')) e.target.close()
}
$('error').querySelector('button').onclick = () => {
  $('error').hidden = true
}
