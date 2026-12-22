import { t } from '../js/i18n.js'
import { svg } from '../js/views/call/canvas/draw.js'
import { applyInk, createInk, inkNow } from '../js/views/call/ink-model.js'
import { drawOn, inkTools, paintInk } from '../js/views/call/ink.js'

const ink = window.ink
const bar = document.getElementById('bar')
const layer = svg('svg', { class: 'ink', preserveAspectRatio: 'none' })
document.body.prepend(layer)
const state = createInk()
const colors = new Map()
let me = null
let tool = null
let keep = false
let frame = 0

drawOn(layer, {
  size,
  tool: () => tool,
  keep: () => keep,
  screen: () => me,
  onInk: drawn
})

ink.onSetup((setup) => {
  me = setup.me
  colors.set(me, setup.color)
  use(setup, false)
})
ink.onPaint(({ from, ink: message, color }) => {
  colors.set(from, color)
  applyInk(state, from, message)
  schedule()
})
ink.onTool((next) => use(next, false))
ink.onSafe(({ top, left, right }) => {
  const root = document.documentElement.style
  root.setProperty('--safe-top', top + 'px')
  root.setProperty('--safe-left', left + 'px')
  root.setProperty('--safe-right', right + 'px')
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && tool) use({ tool: null, keep }, true)
})

function use(next, tell) {
  tool = next?.tool === 'laser' || next?.tool === 'pen' ? next.tool : null
  keep = next?.keep === true
  document.body.classList.toggle('is-drawing', tool !== null)
  bar.hidden = tool === null
  bar.setAttribute('aria-label', t('Draw on the screen'))
  bar.replaceChildren(
    ...inkTools({
      tool,
      keep,
      sharer: true,
      onTool: (picked) => use({ tool: picked, keep }, true),
      onKeep: () => use({ tool, keep: !keep }, true),
      onClear: clear
    }),
    done()
  )
  if (tell) ink.tool({ tool, keep })
}

function clear() {
  drawn({ screen: me, kind: 'clear' })
}

function drawn(message) {
  applyInk(state, me, message)
  ink.drawn(message)
  schedule()
}

function done() {
  const item = document.createElement('button')
  item.type = 'button'
  item.className = 'btn btn--sm btn--primary ink-bar__done'
  item.title = t('Done') + ' · Esc'
  item.textContent = t('Done')
  item.addEventListener('click', () => use({ tool: null, keep }, true))
  return item
}

function size() {
  return [window.innerWidth, window.innerHeight]
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(paint)
}

function paint() {
  frame = 0
  const view = inkNow(state)
  paintInk(layer, view, { colorOf: (key) => colors.get(key) || '#c7a6ff', size: size() })
  if (view.moving) schedule()
}
