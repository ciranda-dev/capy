import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { svg } from './canvas/draw.js'
import { ICONS, iconSvg } from './canvas/ui.js'
import { COLORS, LOOK_COLORS, newId, penPath } from './canvas/model.js'
import { SEND_EVERY, TRAIL_FOR, inkPieces, nearPoint } from './ink-model.js'

const WIDTH = 4

export function inkColor(look) {
  const n = Number.isInteger(look) && look >= 0 ? look : 0
  return COLORS[LOOK_COLORS[n % LOOK_COLORS.length]]
}

export function inkTools({ tool, keep, sharer, onTool, onKeep, onClear }) {
  const button = (name, label, glyph, pressed, run) => {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'btn btn--sm btn--icon btn--stage ink-tool ink-tool--' + name
    item.title = label
    item.setAttribute('aria-label', label)
    if (pressed !== null) item.setAttribute('aria-pressed', String(pressed))
    item.append(glyph)
    item.addEventListener('click', run)
    return item
  }
  return [
    button('laser', t('Laser pointer'), iconSvg(ICONS.laser), tool === 'laser', () =>
      onTool(tool === 'laser' ? null : 'laser')
    ),
    button('pen', t('Pen'), iconSvg(ICONS.pen), tool === 'pen', () =>
      onTool(tool === 'pen' ? null : 'pen')
    ),
    button('keep', t('Keep drawings'), icon('pin'), keep, onKeep),
    button(
      'clear',
      sharer ? t('Clear all drawings') : t('Clear my drawings'),
      icon('trash'),
      null,
      onClear
    )
  ]
}

export function paintInk(layer, view, { colorOf, size }, now = performance.now()) {
  const [w, h] = size
  layer.setAttribute('viewBox', `0 0 ${w} ${h}`)
  layer.replaceChildren()
  const box = layer.getBoundingClientRect()
  const unit = Math.max(w / (box.width || w), h / (box.height || h))
  const at = ([x, y]) => [x * w, y * h]
  for (const line of view.lines) {
    layer.append(
      svg('path', {
        d: penPath(line.points.map(at)),
        fill: 'none',
        stroke: colorOf(line.from),
        'stroke-width': WIDTH * unit,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        opacity: line.opacity
      })
    )
  }
  for (const { from, trail } of view.lasers) {
    const color = colorOf(from)
    for (let i = 1; i < trail.length; i++) {
      const [ax, ay] = at(trail[i - 1].point)
      const [bx, by] = at(trail[i].point)
      const life = 1 - (now - trail[i].at) / TRAIL_FOR
      layer.append(
        svg('line', {
          x1: ax,
          y1: ay,
          x2: bx,
          y2: by,
          stroke: color,
          'stroke-width': (2 + 4 * life) * unit,
          'stroke-linecap': 'round',
          opacity: life
        })
      )
    }
    const [hx, hy] = at(trail[trail.length - 1].point)
    layer.append(
      svg('circle', {
        cx: hx,
        cy: hy,
        r: 6 * unit,
        fill: color,
        stroke: '#fff',
        'stroke-width': 2 * unit
      })
    )
  }
}

export function inkPoint(layer, [w, h], event) {
  const matrix = layer.getScreenCTM()
  if (!matrix || !w || !h) return null
  const p = new window.DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return nearPoint(p.x / w, p.y / h)
}

export function drawOn(layer, { size, tool, keep, screen, onInk }) {
  let line = null
  let laserAt = -Infinity

  function flush(end = false) {
    const pieces = inkPieces(line.pending.splice(0))
    pieces.forEach((points, i) => {
      const last = end && i === pieces.length - 1
      onInk({ screen: screen(), kind: 'line', id: line.id, points, end: last, pinned: line.pinned })
    })
  }

  function finish() {
    if (!line) return
    clearInterval(line.timer)
    flush(true)
    line = null
  }

  function laser(point, now) {
    if (!now && performance.now() - laserAt < SEND_EVERY) return
    laserAt = performance.now()
    onInk({ screen: screen(), kind: 'laser', point })
  }

  layer.addEventListener('pointerdown', (event) => {
    const using = tool()
    if (!using || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const point = inkPoint(layer, size(), event)
    if (!point) return
    try {
      layer.setPointerCapture(event.pointerId)
    } catch {}
    if (using === 'laser') return laser(point, true)
    finish()
    line = { id: newId(), pending: [point], last: point, pinned: keep() }
    line.timer = setInterval(() => line?.pending.length && flush(), SEND_EVERY)
    flush()
  })
  layer.addEventListener('pointermove', (event) => {
    const using = tool()
    if (!using) return
    const point = inkPoint(layer, size(), event)
    if (!point) return
    if (using === 'laser') return laser(point, false)
    if (!line || Math.hypot(point[0] - line.last[0], point[1] - line.last[1]) < 0.001) return
    line.last = point
    line.pending.push(point)
  })
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    layer.addEventListener(name, finish)
  }
  for (const name of ['dblclick', 'wheel']) {
    layer.addEventListener(name, (event) => tool() && event.stopPropagation())
  }
  return { stop: finish }
}
