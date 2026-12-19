// One photo at a time, full size, over the window: the room's photos (chat/files.js) and
// profile photos (ui/avatar.js). A photo is { src, alt, name, meta }: name and meta show in the
// bar (as `index of total` when there are more), and caption(photo) adds a line under it (a
// string, or an element). Actions are { icon, label, title, onClick(photo, button) }. Escape,
// the close button, a click outside the photo, and ArrowLeft/ArrowRight (with more than one)
// work as in the room's viewer.
//
// It zooms: the wheel and the trackpad (scroll and pinch) towards the pointer, + / − / 0,
// a double click between fit and 100%, a drag to pan and the arrow keys while zoomed (not zoomed,
// they go to the next photo). Only a CSS transform on the photo changes, so the frame never
// moves; the maths is in ui/zoom.js. A toolbar in the bar has zoom out (−), the level (a button
// back to fit), zoom in (+) and Actual size (1:1, the picture's own pixels one to one with the
// screen's CSS pixels, which is 100%), each disabled at its limit and with its key in the
// tooltip; the first time a viewer opens on a device, a quiet hint says how to scroll, pinch and
// drag. It goes back to fit when the photo changes. Fit is the whole picture in the space under
// the bar, by the smaller of its two scales, a tall phone screenshot by its height (the
// stylesheet's one grid cell), and zoom out goes from there to half of it (zoom.MIN).
//
// It is a native modal <dialog>: it goes in the top layer, so it shows over a card or a dialog
// that is already open, the page behind it is inert and Tab stays inside. A profile photo
// (`profile: true`) is shown as its own picture, as large as the window allows, with a soft glow
// of itself behind it and nothing to save, copy or drag out; `tint` is the CSS colour of its
// ring (the person's look). The privacy screen coming on closes it (js/privacy.js).
import { t, arrowStep } from '../i18n.js'
import { icon } from './icons.js'
import * as zoom from './zoom.js'
import * as settings from '../settings.js'

let viewer = null

export function openViewer({
  photos,
  at = 0,
  label = t('Photos'),
  caption = null,
  actions = [],
  profile = false,
  tint = ''
}) {
  closeViewer()
  if (!photos || photos.length === 0) return
  let index = Math.min(Math.max(0, at), photos.length - 1)
  const img = node('img', 'viewer__img')
  img.alt = ''
  const name = node('span', 'viewer__name')
  const count = node('span', 'viewer__count mono')
  const line = node('p', 'viewer__caption')
  line.id = 'viewer-caption'
  const glow = node('img', 'viewer__glow')
  glow.alt = ''
  glow.draggable = false
  // The standard's buttons. The viewer is dark in both themes, so its stylesheet gives its
  // quiet buttons the dark theme's tokens; the arrows sit over the picture once it is zoomed, so
  // they are the stage's round (as over a video)
  const NAV = 'btn btn--icon btn--round btn--lg btn--stage viewer__nav'
  const prev = button(NAV + ' viewer__nav--prev', t('Previous photo'), icon('chevronLeft'))
  const next = button(NAV + ' viewer__nav--next', t('Next photo'), icon('chevronRight'))
  const picture = node('div', 'viewer__picture')
  picture.append(img)
  const level = button(
    'btn btn--sm btn--pill btn--quiet viewer__zoom mono',
    t('Back to fit'),
    document.createTextNode('100%')
  )
  level.title = t('Back to fit (0)')
  const TOOL = 'btn btn--sm btn--icon btn--round btn--quiet viewer__tool'
  const out = button(TOOL, t('Zoom out'), icon('zoomOut'), t('Zoom out (−)'))
  const into = button(TOOL, t('Zoom in'), icon('zoomIn'), t('Zoom in (+)'))
  const actual = button(
    'btn btn--sm btn--pill btn--quiet viewer__tool viewer__tool--actual mono',
    t('Actual size'),
    document.createTextNode('1:1'),
    t('Actual size (1)')
  )
  const tools = node('div', 'viewer__tools')
  tools.setAttribute('role', 'group')
  tools.setAttribute('aria-label', t('Zoom'))
  tools.dir = 'ltr' // − 100% + reads the same in every language
  tools.append(out, level, into, actual)
  const hint = node('p', 'viewer__hint', t('Scroll or pinch to zoom · drag to move'))
  hint.hidden = true
  hint.setAttribute('role', 'note')
  const stage = node('div', 'viewer__stage')
  stage.append(picture, line)
  const buttons = actions.map((action) => {
    const element = button(
      'btn btn--icon btn--quiet viewer__btn',
      action.label,
      icon(action.icon),
      action.title
    )
    element.addEventListener('click', () => action.onClick(photos[index], element))
    return element
  })
  const close = button(
    'btn btn--icon btn--quiet viewer__btn',
    t('Close'),
    icon('x'),
    t('Close (Esc)')
  )
  const element = node('dialog', profile ? 'viewer viewer--profile' : 'viewer')
  element.setAttribute('aria-label', label)
  element.setAttribute('aria-describedby', line.id)
  if (tint) element.style.setProperty('--viewer-tint', tint)
  img.draggable = false
  const bar = node('div', 'viewer__bar')
  const title = node('span', 'viewer__title')
  title.append(name, count)
  bar.append(title, tools, ...buttons, close)
  if (profile) element.append(glow)
  element.append(bar, stage, prev, next, hint)

  let view = zoom.FIT
  let easing = 0
  const sizes = () => {
    const box = picture.getBoundingClientRect()
    const bleed = parseFloat(window.getComputedStyle(stage).paddingLeft) || 0
    return {
      fit: { w: img.offsetWidth, h: img.offsetHeight },
      natural: img.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null,
      frame: { w: box.width + 2 * bleed, h: box.height },
      centre: { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    }
  }
  const apply = (next, { ease = false } = {}) => {
    if (next.scale !== view.scale) hideHint() // any zoom shows how it is done
    view = next
    const zoomed = zoom.isZoomed(view) // in: it pans, and the arrows move it
    const fitted = zoom.isFit(view)
    clearTimeout(easing)
    img.classList.toggle('is-easing', ease)
    if (ease) easing = setTimeout(() => img.classList.remove('is-easing'), 200)
    img.style.transform = fitted ? '' : zoom.transform(view)
    element.classList.toggle('is-zoomed', zoomed)
    if (!zoomed) element.classList.remove('is-panning')
    const { fit, natural } = sizes()
    const max = zoom.maxScale(fit, natural)
    const text = zoom.percent(view, fit, natural) + '%'
    level.firstChild.nodeValue = text
    level.setAttribute(
      'aria-label',
      fitted
        ? t('Zoom {percent}%, fits the window', { percent: text.slice(0, -1) })
        : t('Zoom {percent}%, back to fit', { percent: text.slice(0, -1) })
    )
    const inTools = tools.contains(document.activeElement)
    level.disabled = fitted
    out.disabled = view.scale <= zoom.MIN + 0.001
    into.disabled = view.scale >= max - 0.001
    actual.disabled = Math.abs(view.scale - zoom.actualScale(fit, natural, max)) < 0.005
    // A button that turns off must not take the keyboard's place with it
    if (inTools && document.activeElement.disabled) close.focus()
  }
  const zoomTo = (scale, point, options) => {
    const { fit, natural, frame, centre } = sizes()
    const at = point ? { x: point.x - centre.x, y: point.y - centre.y } : { x: 0, y: 0 }
    apply(zoom.zoomAt(view, scale, at, fit, frame, zoom.maxScale(fit, natural)), options)
  }

  // The level and the buttons depend on the picture's own size and on the window's, which are
  // known only once it has loaded, and change when the window does
  img.addEventListener('load', () => apply(view))
  const onResize = () => apply(view)
  window.addEventListener('resize', onResize)

  // The hint: once per device, for a few seconds or until the first zoom
  let hintTimer = 0
  function hideHint() {
    clearTimeout(hintTimer)
    hint.hidden = true
  }
  if (!settings.get('viewerHint')) {
    settings.set('viewerHint', true)
    hint.hidden = false
    hintTimer = setTimeout(hideHint, 6000)
  }

  function show() {
    const photo = photos[index]
    apply(zoom.FIT)
    img.src = photo.src || ''
    img.alt = photo.alt || ''
    if (profile) glow.src = photo.src || ''
    name.textContent = photo.name || ''
    name.hidden = !photo.name
    const parts = []
    if (photos.length > 1) {
      parts.push(t('{index} of {total}', { index: index + 1, total: photos.length }))
    }
    if (photo.meta) parts.push(photo.meta)
    count.textContent = parts.join(' · ')
    count.hidden = !count.textContent
    const text = caption ? caption(photo) : ''
    line.replaceChildren(...(text ? [text] : []))
    line.hidden = !text
    prev.hidden = next.hidden = photos.length < 2
  }

  const move = (step) => {
    index = (index + step + photos.length) % photos.length
    show()
  }
  prev.addEventListener('click', () => move(-1))
  next.addEventListener('click', () => move(1))
  close.addEventListener('click', closeViewer)
  level.addEventListener('click', () => apply(zoom.FIT, { ease: true }))
  const step = (dir) => zoomTo(zoom.stepScale(view.scale, dir), null, { ease: true })
  const actualSize = () => {
    const { fit, natural } = sizes()
    zoomTo(zoom.actualScale(fit, natural, zoom.maxScale(fit, natural)), null, { ease: true })
  }
  out.addEventListener('click', () => step(-1))
  into.addEventListener('click', () => step(1))
  actual.addEventListener('click', actualSize)
  element.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault()
      zoomTo(view.scale * zoom.wheelFactor(event), { x: event.clientX, y: event.clientY })
    },
    { passive: false }
  )
  img.addEventListener('dblclick', (event) => {
    const { fit, natural } = sizes()
    const max = zoom.maxScale(fit, natural)
    zoomTo(
      zoom.toggleScale(view, fit, natural, max),
      { x: event.clientX, y: event.clientY },
      { ease: true }
    )
  })
  let drag = null
  img.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !zoom.isZoomed(view)) return
    drag = { x: event.clientX - view.x, y: event.clientY - view.y }
    img.setPointerCapture(event.pointerId)
    element.classList.add('is-panning')
  })
  img.addEventListener('pointermove', (event) => {
    if (!drag) return
    const { fit, frame } = sizes()
    apply(
      zoom.clampPan(
        { scale: view.scale, x: event.clientX - drag.x, y: event.clientY - drag.y },
        fit,
        frame
      )
    )
  })
  const drop = () => {
    drag = null
    element.classList.remove('is-panning')
  }
  img.addEventListener('pointerup', drop)
  img.addEventListener('pointercancel', drop)
  element.addEventListener('click', (event) => {
    if (event.target === img) return
    if (event.target.closest?.('.viewer__btn, .viewer__nav, .viewer__tools')) return
    closeViewer()
  })
  const onKey = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault() // not the dialog under it too
      event.stopPropagation()
      closeViewer()
    } else if (zoom.isZoomed(view) && event.key.startsWith('Arrow') && !event.shiftKey) {
      // Zoomed, the arrows pan; the next photo is one zoom out away
      event.preventDefault()
      const { fit, frame } = sizes()
      apply(zoom.panBy(view, event.key, fit, frame))
    } else if (arrowStep(event.key) && photos.length > 1) {
      move(arrowStep(event.key))
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      const key = event.key
      const dir =
        key === '+' || key === '=' || event.code === 'NumpadAdd'
          ? 1
          : key === '-' || key === '_' || event.code === 'NumpadSubtract'
            ? -1
            : 0
      if (dir) step(dir)
      else if (key === '1') actualSize()
      else if (key === '0') apply(zoom.FIT, { ease: true })
      else return
      event.preventDefault()
    }
  }
  // The window sees a key before any menu or dialog the photo was opened from does
  window.addEventListener('keydown', onKey, true)
  element.addEventListener('cancel', (event) => {
    event.preventDefault()
    closeViewer()
  })
  if (profile) {
    for (const type of ['contextmenu', 'dragstart']) {
      element.addEventListener(type, (event) => event.preventDefault())
    }
  }
  const returnTo = document.activeElement
  document.body.append(element)
  element.showModal()
  viewer = { element, onKey, onResize, returnTo, hideHint }
  show()
  close.focus()
  // The photo shows once it is drawn, so the box never grows from nothing under the glance
  img
    .decode()
    .catch(() => {})
    .then(() => element.classList.add('is-ready'))
}

// `{ refocus: false }` leaves the keyboard's focus where the window puts it: the privacy screen
// closing it mustn't hand the focus back to the avatar or the photo it came from, which
// the focus would show again
export function closeViewer(options) {
  if (!viewer) return
  const { element, onKey, onResize, returnTo, hideHint } = viewer
  viewer = null
  hideHint()
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('resize', onResize)
  element.close()
  element.remove()
  if (options?.refocus !== false && returnTo?.isConnected) returnTo.focus?.()
}

function node(tag, className, text) {
  const element = document.createElement(tag)
  element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function button(className, label, content, title = label) {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = className
  element.setAttribute('aria-label', label)
  element.title = title
  element.append(content)
  return element
}
