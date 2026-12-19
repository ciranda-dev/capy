// What you chose to look at on your own stage: zoom on a shared thing, side by side, full screen
import { icon } from '../../ui/icons.js'
import { safely } from '../../safe.js'
import * as zoom from '../../ui/zoom.js'
import { emptyView, zoomOf, setZoom, toggleBeside, setExpanded, keepOnly } from './stage-view.js'
import { t } from '../../i18n.js'
import { render, root, el, TILE_BUTTON, roomId } from '../call.js'
import { canvasOpen, canvas } from './canvas-notes.js'
import { pinOver } from './guests.js'
import { layout } from './stage.js'

// each shared thing's zoom, the one beside the main one, the one full screen; nothing is sent
export let stageView = emptyView()

// The main place, or beside the open canvas
export function putOnStage(id) {
  if (canvasOpen && canvas) stageView = { ...stageView, beside: id }
  else pinOver(id, true)
  render()
  const tile = root.querySelector(`[data-tile="${window.CSS.escape(id)}"]`)
  ;(tile?.querySelector('.call__full') || tile)?.focus?.({ preventScroll: true })
}

export function resetStageView() {
  stageView = emptyView()
}

export function keepView(ids, canvasShown) {
  stageView = keepOnly(stageView, ids)
  if (stageView.expanded === 'canvas' && !canvasShown) stageView = setExpanded(stageView, null)
}

// Both pictures are drawn fitted whole, so a transform round their centre zooms what is seen
function zoomParts(id) {
  const card = root.querySelector(`.call__tile--main[data-tile="${window.CSS.escape(id)}"]`)
  if (!card) return null
  const deckTile = card.classList.contains('call__tile--deck')
  const frame = deckTile ? card.querySelector('.deck__stage') : card
  const picture = deckTile
    ? card.querySelector('.deck__page')
    : card.querySelector(':scope > canvas, :scope > video')
  if (!frame || !picture) return null
  const w = picture.naturalWidth || picture.videoWidth || picture.width || 0
  const h = picture.naturalHeight || picture.videoHeight || picture.height || 0
  const box = frame.getBoundingClientRect()
  if (!w || !h || !box.width || !box.height) return null
  const ratio = Math.min(box.width / w, box.height / h)
  return {
    card,
    picture,
    box,
    fit: { w: w * ratio, h: h * ratio },
    frame: { w: box.width, h: box.height },
    natural: { w, h }
  }
}

export function applyZoom(id) {
  const parts = zoomParts(id)
  const card = parts?.card || root.querySelector(`[data-tile="${window.CSS.escape(id)}"]`)
  const tools = card?.querySelector('.call__zoom')
  // nothing to measure yet (no page or frame came): no level is claimed
  if (!parts) {
    if (tools) tools.querySelector('.call__zoom-level').textContent = '—'
    return
  }
  let view = zoomOf(stageView, id)
  view = zoom.isZoomed(view) ? zoom.clampPan(view, parts.fit, parts.frame) : zoom.FIT
  stageView = setZoom(stageView, id, view)
  const zoomed = zoom.isZoomed(view)
  parts.picture.style.transform = zoomed ? zoom.transform(view) : ''
  parts.card.classList.toggle('is-zoomed', zoomed)
  if (!tools) return
  const max = zoom.maxScale(parts.fit, parts.natural)
  const level = zoom.percent(view, parts.fit, parts.natural)
  tools.querySelector('.call__zoom-level').textContent = level + '%'
  tools.setAttribute('aria-label', t('Zoom {percent}%', { percent: level }))
  const set = (part, off) => {
    const button = tools.querySelector(`[data-zoom="${part}"]`)
    if (!button) return
    if (off && button === document.activeElement) parts.card.focus({ preventScroll: true })
    button.disabled = off
  }
  set('out', !zoomed)
  set('fit', !zoomed)
  set('in', view.scale >= max - 0.001)
  set('actual', Math.abs(view.scale - zoom.actualScale(parts.fit, parts.natural, max)) < 0.005)
}

// About the pointer, or the picture's centre
function zoomTo(id, scale, point = null) {
  const parts = zoomParts(id)
  if (!parts) return
  const centre = {
    x: parts.box.left + parts.box.width / 2,
    y: parts.box.top + parts.box.height / 2
  }
  const at = point ? { x: point.x - centre.x, y: point.y - centre.y } : { x: 0, y: 0 }
  const max = zoom.maxScale(parts.fit, parts.natural)
  stageView = setZoom(
    stageView,
    id,
    zoom.zoomAt(zoomOf(stageView, id), scale, at, parts.fit, parts.frame, max)
  )
  applyZoom(id)
}

function zoomStep(id, direction) {
  zoomTo(id, zoom.stepScale(zoomOf(stageView, id).scale, direction))
}

function zoomFit(id) {
  stageView = setZoom(stageView, id, zoom.FIT)
  applyZoom(id)
}

function zoomActual(id) {
  const parts = zoomParts(id)
  if (!parts) return
  zoomTo(id, zoom.actualScale(parts.fit, parts.natural, zoom.maxScale(parts.fit, parts.natural)))
}

// A PDF keeps its own arrows, which turn pages, and its page bar works while zoomed
function wireZoom(card, id) {
  card.addEventListener(
    'wheel',
    safely((event) => {
      if (event.target.closest?.('.deck__bar, .call__corner')) return
      event.preventDefault()
      zoomTo(id, zoomOf(stageView, id).scale * zoom.wheelFactor(event), {
        x: event.clientX,
        y: event.clientY
      })
    }),
    { passive: false }
  )
  card.addEventListener(
    'dblclick',
    safely((event) => {
      if (event.target.closest?.('button, .deck__bar')) return
      const parts = zoomParts(id)
      if (!parts) return
      const max = zoom.maxScale(parts.fit, parts.natural)
      zoomTo(id, zoom.toggleScale(zoomOf(stageView, id), parts.fit, parts.natural, max), {
        x: event.clientX,
        y: event.clientY
      })
    })
  )
  let drag = null
  card.addEventListener(
    'pointerdown',
    safely((event) => {
      if (event.button !== 0 || !zoom.isZoomed(zoomOf(stageView, id))) return
      if (event.target.closest?.('button, .deck__bar')) return
      const view = zoomOf(stageView, id)
      drag = { x: event.clientX - view.x, y: event.clientY - view.y }
      card.setPointerCapture(event.pointerId)
      card.classList.add('is-panning')
    })
  )
  card.addEventListener(
    'pointermove',
    safely((event) => {
      const parts = drag ? zoomParts(id) : null
      if (!parts) return
      const view = zoomOf(stageView, id)
      const next = { scale: view.scale, x: event.clientX - drag.x, y: event.clientY - drag.y }
      stageView = setZoom(stageView, id, zoom.clampPan(next, parts.fit, parts.frame))
      applyZoom(id)
    })
  )
  const drop = () => {
    drag = null
    card.classList.remove('is-panning')
  }
  card.addEventListener('pointerup', drop)
  card.addEventListener('pointercancel', drop)
  card.addEventListener(
    'keydown',
    safely((event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target.closest?.('input, textarea')) return
      const key = event.key
      const view = zoomOf(stageView, id)
      if (key.startsWith('Arrow') && zoom.isZoomed(view) && !id.startsWith('deck:')) {
        const parts = zoomParts(id)
        if (!parts) return
        event.preventDefault()
        stageView = setZoom(stageView, id, zoom.panBy(view, key, parts.fit, parts.frame))
        applyZoom(id)
        return
      }
      const direction =
        key === '+' || key === '=' || event.code === 'NumpadAdd'
          ? 1
          : key === '-' || key === '_' || event.code === 'NumpadSubtract'
            ? -1
            : 0
      if (direction) zoomStep(id, direction)
      else if (key === '0') zoomFit(id)
      else if (key === '1') zoomActual(id)
      else return
      event.preventDefault()
    })
  )
}

// Every button always there, so nothing moves when one is pressed
export function sharedCorner(card, id, size) {
  const corner = el('div', 'call__corner')
  if (size === 'main') {
    corner.append(zoomTools(id))
    wireZoom(card, id)
    card.tabIndex = card.classList.contains('call__tile--deck') ? -1 : 0
  }
  if (size === 'strip' || stageView.beside === id) corner.append(besideButton(id))
  if (size !== 'strip') corner.append(fullButton(id))
  const min = card.querySelector(':scope > .call__min')
  const pin = card.querySelector(':scope > .call__pin')
  if (min) corner.append(min)
  if (pin) corner.append(pin)
  card.append(corner)
  card.classList.add('has-corner')
}

function cornerButton(className, glyph, label, title, run) {
  const button = el('button', TILE_BUTTON + ' ' + className)
  button.type = 'button'
  button.setAttribute('aria-label', label)
  button.title = title
  button.append(icon(glyph))
  button.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      run(button)
    })
  )
  button.addEventListener('dblclick', (event) => event.stopPropagation())
  return button
}

function zoomTools(id) {
  const tools = el('div', 'call__zoom')
  tools.setAttribute('role', 'group')
  tools.dir = 'ltr' // − 100% + reads the same in every language
  const step = (part, glyph, label, title, run) => {
    const button = cornerButton('call__zoom-btn', glyph, label, title, run)
    button.dataset.zoom = part
    return button
  }
  const word = (part, text, label, title, run) => {
    const button = el('button', 'btn btn--sm btn--stage call__zoom-btn mono', text)
    button.type = 'button'
    button.dataset.zoom = part
    button.setAttribute('aria-label', label)
    button.title = title
    button.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        run()
      })
    )
    return button
  }
  tools.append(
    step('out', 'zoomOut', t('Zoom out'), t('Zoom out (−)'), () => zoomStep(id, -1)),
    el('span', 'call__zoom-level mono', '—'),
    step('in', 'zoomIn', t('Zoom in'), t('Zoom in (+)'), () => zoomStep(id, 1)),
    word('fit', t('Fit'), t('Back to fit'), t('Back to fit (0)'), () => zoomFit(id)),
    word('actual', '1:1', t('Actual size'), t('Actual size (1)'), () => zoomActual(id))
  )
  return tools
}

function besideButton(id) {
  const on = stageView.beside === id
  const label = on ? t('Back to the strip') : t('Side by side')
  const button = cornerButton('call__beside', 'sideBySide', label, label, () => {
    stageView = toggleBeside(stageView, id)
    render()
    root.querySelector(`[data-tile="${window.CSS.escape(id)}"] .call__beside`)?.focus()
  })
  button.setAttribute('aria-pressed', String(on))
  return button
}

function fullButton(id) {
  const on = stageView.expanded === id
  const label = on ? t('Exit full screen') : t('Full screen')
  const button = cornerButton(
    'call__full',
    on ? 'shrink' : 'expand',
    label,
    label + ' · Esc',
    () => (on ? (endFullScreen(), render()) : startFullScreen(id))
  )
  button.setAttribute('aria-pressed', String(on))
  if (!on) button.title = label
  return button
}

// The thing full screen goes on the main place too, so ending full screen leaves it there
function startFullScreen(id) {
  pinOver(id, true)
  stageView = setExpanded(stageView, id)
  document.documentElement.classList.add('is-call-full')
  render()
  root.querySelector(`[data-tile="${window.CSS.escape(id)}"] .call__full`)?.focus()
  // the window full screen too, where the system lets it be; else the call fills the window
  const page = document.documentElement
  if (!document.fullscreenElement && page.requestFullscreen) {
    page.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
  }
}

export function endFullScreen() {
  const was = stageView.expanded
  stageView = setExpanded(stageView, null)
  document.documentElement.classList.remove('is-call-full')
  root?.classList.remove('is-expanded')
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {})
  }
  return was
}

// The system took the window out of full screen: the call follows
document.addEventListener(
  'fullscreenchange',
  safely(() => {
    if (document.fullscreenElement || !stageView.expanded) return
    endFullScreen()
    if (roomId) render()
  })
)
window.addEventListener(
  'resize',
  safely(() => {
    if (!roomId) return
    for (const id of zoomable()) applyZoom(id)
  })
)

export function zoomable() {
  return [layout.main, layout.beside].filter((id) => id && id !== 'canvas')
}
