// Drawing the canvas: each element as SVG in world units, with literal colours, so
// the same nodes serve the live board and an exported image.
import {
  COMPONENT_BY_KIND,
  FONT_FAMILY,
  INK_ON_SOLID,
  BOARD_BG,
  LINES,
  arrowHead,
  boundsOf,
  colorOf,
  lineEnds,
  penPath,
  wrap
} from './model.js'
import { report } from '../../../safe.js'

const NS = 'http://www.w3.org/2000/svg'

// A table's own entry for a peer's value: never '__proto__' or 'constructor' of the object
function own(table, key) {
  return typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined
}

export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(NS, tag)
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) node.setAttribute(name, String(value))
  }
  for (const child of children) if (child) node.append(child)
  return node
}

// One element as an SVG group. `all` resolves what an arrow is bound to; `extra` says
// what a lane counts ({ lane: { count, limit, over, points } }), who a card's owner is
// (`who(key)` → { name, look }), how its due date reads (`due(date)` → { text, late }) and
// whether a task is done (`task(id)` → true, false or null)
export function drawElement(data, all, extra = {}) {
  const g = svg('g', { class: 'cv-el cv-el--' + data.type })
  const append = g.append.bind(g)
  g.append = (...nodes) => append(...nodes.filter(Boolean)) // a part that isn't there adds nothing
  const stroke = colorOf(data.stroke)
  switch (data.type) {
    case 'rect':
    case 'ellipse':
    case 'diamond':
      g.append(
        shape(data, stroke),
        label(data, data.fill === 'solid' ? INK_ON_SOLID : null) ||
          hint(data, data.fill === 'solid')
      )
      break
    case 'sticky':
      g.append(...sticky(data, extra))
      break
    case 'card':
      g.append(...card(data, extra))
      break
    case 'lane':
      g.append(...lane(data, extra))
      break
    case 'frame':
      g.append(...frame(data, extra))
      break
    case 'stamp':
      g.append(...stamp(data))
      break
    case 'text':
      g.append(freeText(data))
      break
    case 'component':
      g.append(...component(data, stroke))
      break
    case 'arrow':
    case 'line':
      g.append(...line(data, stroke, all))
      break
    case 'pen':
      g.append(
        svg('path', {
          d: penPath(data.points || []),
          fill: 'none',
          stroke,
          'stroke-width': data.width,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        })
      )
      break
  }
  delete g.append
  return g
}

function paint(data, stroke) {
  const fill = data.fill === 'solid' ? stroke : data.fill === 'soft' ? stroke : 'none'
  return {
    stroke,
    fill,
    'fill-opacity': data.fill === 'solid' ? 0.92 : data.fill === 'soft' ? 0.14 : null,
    'stroke-width': data.width,
    'stroke-linejoin': 'round'
  }
}

function shape(data, stroke) {
  const { x, y, w, h } = boundsOf(data)
  if (data.type === 'ellipse') {
    return svg('ellipse', {
      cx: x + w / 2,
      cy: y + h / 2,
      rx: w / 2,
      ry: h / 2,
      ...paint(data, stroke)
    })
  }
  if (data.type === 'diamond') {
    const points = [
      [x + w / 2, y],
      [x + w, y + h / 2],
      [x + w / 2, y + h],
      [x, y + h / 2]
    ]
    return svg('polygon', {
      points: points.map((p) => p.join(',')).join(' '),
      ...paint(data, stroke)
    })
  }
  return svg('rect', { x, y, width: w, height: h, rx: 10, ...paint(data, stroke) })
}

// A shape's label: centred, wrapped to the shape's width
function label(data, color) {
  if (!data.text) return null
  const { x, y, w, h } = boundsOf(data)
  const inset = data.type === 'diamond' ? w / 4 : 14
  return lines(data.text, data.font, Math.max(20, w - inset * 2), {
    x: x + w / 2,
    y: y + h / 2,
    anchor: 'middle',
    middle: true,
    color: color || colorOf('ink'),
    weight: 500
  })
}

// What a shape or a sticky of a template says while it's empty, faded
function hint(data, onSolid) {
  if (data.text || !data.hint) return null
  const { x, y, w, h } = boundsOf(data)
  const node = lines(data.hint, Math.min(data.font || 16, 18), Math.max(20, w - 28), {
    x: x + w / 2,
    y: y + h / 2,
    anchor: 'middle',
    middle: true,
    color: onSolid ? INK_ON_SOLID : colorOf('gray'),
    weight: 500
  })
  node.setAttribute('opacity', onSolid ? 0.45 : 0.8)
  node.classList.add('cv-hint')
  return node
}

const CARD_BG = '#1d1a2b'
const CARD_LINE = '#36304d'
const MUTED = '#8e88a8'
const MONO = "'JetBrains Mono', ui-monospace, Menlo, monospace"

// A card: its labels, its title, and a row with its owner, due date, checklist, task
// and story points
function card(data, extra) {
  const { x, y, w, h } = boundsOf(data)
  const nodes = [
    svg('rect', {
      x: x + 2,
      y: y + 4,
      width: w,
      height: h,
      rx: 10,
      fill: '#000',
      'fill-opacity': 0.3
    }),
    svg('rect', {
      x,
      y,
      width: w,
      height: h,
      rx: 10,
      fill: CARD_BG,
      stroke: CARD_LINE,
      'stroke-width': 1.2
    })
  ]
  if (data.stroke && data.stroke !== 'ink') {
    nodes.push(
      svg('rect', { x, y: y + 8, width: 4, height: h - 16, rx: 2, fill: colorOf(data.stroke) })
    )
  }
  let top = y + 14
  const labels = Array.isArray(data.labels) ? data.labels.slice(0, 6) : []
  labels.forEach((name, i) => {
    nodes.push(
      svg('rect', {
        class: 'cv-card__label',
        'data-label': name,
        x: x + 14 + i * 36,
        y: top,
        width: 30,
        height: 6,
        rx: 3,
        fill: colorOf(own(LABEL_TONES, name) || 'gray')
      })
    )
  })
  if (labels.length) top += 14
  const title = data.text
    ? lines(data.text, 14, w - 28, {
        x: x + 14,
        y: top,
        anchor: 'start',
        color: colorOf('ink'),
        weight: 600
      })
    : lines(extra.untitled || '…', 14, w - 28, {
        x: x + 14,
        y: top,
        anchor: 'start',
        color: MUTED,
        weight: 500
      })
  nodes.push(title)
  const row = y + h - 24
  let left = x + 14
  if (data.owner && extra.who) {
    const person = extra.who(data.owner) || {}
    const name = typeof person.name === 'string' && person.name ? person.name : '?'
    nodes.push(
      svg('circle', {
        cx: left + 9,
        cy: row + 8,
        r: 9,
        fill: colorOf(LOOKS[(person.look ?? 0) % LOOKS.length])
      }),
      text(name.slice(0, 1).toUpperCase(), left + 9, row + 2, {
        size: 10,
        weight: 700,
        color: INK_ON_SOLID,
        anchor: 'middle'
      })
    )
    left += 26
  }
  if (data.due && extra.due) {
    const due = extra.due(data.due)
    nodes.push(
      text(due.text, left, row + 1, {
        size: 12,
        weight: 600,
        color: due.late ? colorOf('red') : MUTED
      })
    )
    left += due.text.length * 7 + 14
  }
  const checklist = Array.isArray(data.checklist) ? data.checklist : []
  if (checklist.length) {
    const done = checklist.filter((item) => item.done).length
    const all = done === checklist.length
    nodes.push(
      text('☑ ' + done + '/' + checklist.length, left, row + 1, {
        size: 12,
        weight: 600,
        color: all ? colorOf('mint') : MUTED,
        font: MONO
      })
    )
    left += 50
  }
  if (data.task) {
    const done = extra.task ? extra.task(data.task) : null
    nodes.push(
      text(done ? '✓ ' + (extra.taskWord || 'Task') : extra.taskWord || 'Task', left, row + 1, {
        size: 12,
        weight: 600,
        color: done ? colorOf('mint') : colorOf('lilac')
      })
    )
  }
  if (Number.isSafeInteger(data.points)) {
    const label = String(data.points)
    const pw = 14 + label.length * 8
    nodes.push(
      svg('rect', {
        x: x + w - 12 - pw,
        y: row - 2,
        width: pw,
        height: 20,
        rx: 10,
        fill: colorOf('sky'),
        'fill-opacity': 0.18
      }),
      text(label, x + w - 12 - pw / 2, row + 1, {
        size: 12,
        weight: 700,
        color: colorOf('sky'),
        anchor: 'middle',
        font: MONO
      })
    )
  }
  return nodes
}

const LOOKS = ['lilac', 'mint', 'honey', 'sky', 'rose']
const LABEL_TONES = {
  bug: 'red',
  feature: 'lilac',
  design: 'rose',
  research: 'sky',
  urgent: 'honey',
  chore: 'gray'
}

// A lane of a Kanban or a Scrum board: its title, its count against its limit (red past it),
// its points, and a row to add a card
function lane(data, extra) {
  const { x, y, w, h } = boundsOf(data)
  const state = extra.lane || { count: 0, limit: 0, over: false, points: 0 }
  const nodes = [
    svg('rect', {
      x,
      y,
      width: w,
      height: h,
      rx: 16,
      fill: state.over ? colorOf('red') : colorOf('ink'),
      'fill-opacity': state.over ? 0.07 : 0.035,
      stroke: state.over ? colorOf('red') : '#2c2742',
      'stroke-width': state.over ? 2 : 1.5
    }),
    text(data.text || '', x + 16, y + 18, {
      size: 15,
      weight: 700,
      color: data.done ? colorOf('mint') : colorOf('ink'),
      max: w - 120
    })
  ]
  const count = state.limit ? state.count + '/' + state.limit : String(state.count)
  const cw = 16 + count.length * 8
  nodes.push(
    svg('rect', {
      class: 'cv-lane__count' + (state.over ? ' is-over' : ''),
      x: x + w - 14 - cw,
      y: y + 14,
      width: cw,
      height: 22,
      rx: 11,
      fill: state.over ? colorOf('red') : '#2c2742'
    }),
    text(count, x + w - 14 - cw / 2, y + 18, {
      size: 12,
      weight: 700,
      color: state.over ? INK_ON_SOLID : colorOf('ink'),
      anchor: 'middle',
      font: MONO
    })
  )
  if (data.points) {
    nodes.push(
      text((extra.pointsWord || '{n} pts').replace('{n}', state.points), x + w - 22 - cw, y + 19, {
        size: 12,
        weight: 600,
        color: colorOf('sky'),
        anchor: 'end',
        font: MONO
      })
    )
  }
  if (!extra.readOnly) {
    const foot = svg('g', { class: 'cv-lane__add', 'data-act': 'add-card' })
    foot.append(
      svg('rect', {
        x: x + 12,
        y: y + h - 40,
        width: w - 24,
        height: 30,
        rx: 9,
        fill: colorOf('ink'),
        'fill-opacity': 0.001,
        stroke: '#2c2742',
        'stroke-dasharray': '4 4'
      }),
      text(extra.addWord || '+', x + w / 2, y + h - 33, {
        size: 13,
        weight: 600,
        color: MUTED,
        anchor: 'middle'
      })
    )
    nodes.push(foot)
  }
  return nodes
}

// A frame: a titled area that holds what is in it; a retro's columns are frames
function frame(data, extra = {}) {
  const { x, y, w, h } = boundsOf(data)
  const color = colorOf(data.stroke)
  const nodes = [
    svg('rect', {
      x,
      y,
      width: w,
      height: h,
      rx: 18,
      fill: color,
      'fill-opacity': 0.05,
      stroke: color,
      'stroke-opacity': 0.55,
      'stroke-width': data.width || 1.5
    }),
    text(data.text || '', x + 18, y + 16, {
      size: data.column ? 24 : 18,
      weight: 700,
      color,
      max: w - (data.column ? 150 : 36)
    })
  ]
  if (data.column) {
    // a retro's column: a header band of its colour, so the three read apart at a glance
    nodes.splice(
      1,
      0,
      svg('rect', { x, y, width: w, height: 76, rx: 18, fill: color, 'fill-opacity': 0.12 }),
      svg('rect', { x, y: y + 58, width: w, height: 18, fill: color, 'fill-opacity': 0.12 })
    )
  }
  if (data.hint) {
    nodes.push(
      text(data.hint, x + 18, y + (data.column ? 48 : 42), {
        size: data.column ? 15 : 13,
        weight: 500,
        color: MUTED,
        max: w - 150
      })
    )
  }
  if (data.column && !extra.readOnly) {
    const add = svg('g', { class: 'cv-frame__add', 'data-act': 'add-note' })
    add.append(
      svg('rect', {
        x: x + w - 112,
        y: y + 14,
        width: 96,
        height: 30,
        rx: 15,
        fill: color,
        'fill-opacity': 0.16
      }),
      text(extra.noteWord || '+', x + w - 64, y + 21, {
        size: 13,
        weight: 700,
        color,
        anchor: 'middle'
      })
    )
    nodes.push(add)
  }
  return nodes
}

// A stamp: a round mark with its sign
const STAMP_LOOK = {
  yes: ['✓', 'mint'],
  no: ['✗', 'red'],
  star: ['★', 'honey'],
  question: ['?', 'sky'],
  important: ['!', 'rose'],
  plus: ['+1', 'lilac']
}

function stamp(data) {
  const { x, y, w, h } = boundsOf(data)
  const [sign, tone] = own(STAMP_LOOK, data.kind) || STAMP_LOOK.yes
  const r = Math.min(w, h) / 2
  return [
    svg('circle', { cx: x + w / 2, cy: y + h / 2 + 3, r, fill: '#000', 'fill-opacity': 0.3 }),
    svg('circle', { cx: x + w / 2, cy: y + h / 2, r, fill: colorOf(tone) }),
    svg('circle', {
      cx: x + w / 2,
      cy: y + h / 2,
      r: r - 4,
      fill: 'none',
      stroke: INK_ON_SOLID,
      'stroke-opacity': 0.35,
      'stroke-width': 1.5
    }),
    text(sign, x + w / 2, y + h / 2 - r * 0.42, {
      size: Math.round(r * (sign.length > 1 ? 0.75 : 0.95)),
      weight: 800,
      color: INK_ON_SOLID,
      anchor: 'middle'
    })
  ]
}

// One line of text, its top at y
function text(value, x, y, { size, weight, color, anchor = 'start', font = FONT_FAMILY, max = 0 }) {
  let shown = String(value)
  if (max > 0) {
    const fits = Math.floor(max / (size * 0.56))
    if (shown.length > fits) shown = shown.slice(0, Math.max(1, fits - 1)) + '…'
  }
  return svg(
    'text',
    {
      x,
      y,
      fill: color,
      'font-family': font,
      'font-size': size,
      'font-weight': weight,
      'text-anchor': anchor,
      'dominant-baseline': 'hanging'
    },
    document.createTextNode(shown)
  )
}

function sticky(data, extra = {}) {
  const { x, y, w, h } = boundsOf(data)
  const color = colorOf(data.stroke)
  const task = data.task && extra.task ? extra.task(data.task) : null
  return [
    svg('rect', {
      x: x + 3,
      y: y + 5,
      width: w,
      height: h,
      rx: 6,
      fill: '#000',
      'fill-opacity': 0.35
    }),
    svg('rect', { x, y, width: w, height: h, rx: 6, fill: color }),
    data.text
      ? lines(data.text, data.font, w - 28, {
          x: x + 14,
          y: y + 14,
          anchor: 'start',
          color: INK_ON_SOLID,
          weight: 500
        })
      : hint(data, true),
    data.task
      ? text((task ? '✓ ' : '') + (extra.taskWord || 'Task'), x + w - 12, y + h - 24, {
          size: 12,
          weight: 700,
          color: INK_ON_SOLID,
          anchor: 'end'
        })
      : null
  ]
}

function freeText(data) {
  const { x, y } = boundsOf(data)
  return lines(data.text || '', data.font, Infinity, {
    x: x + 4,
    y: y + 4,
    anchor: 'start',
    color: colorOf(data.stroke),
    weight: 500
  })
}

// A system design piece: a card with its icon on a tinted tile and its name
function component(data, stroke) {
  const { x, y, w, h } = boundsOf(data)
  const item = COMPONENT_BY_KIND.get(data.kind)
  const tile = Math.min(40, h - 16)
  const tileY = y + (h - tile) / 2
  const nodes = [
    svg('rect', {
      x,
      y,
      width: w,
      height: h,
      rx: 14,
      fill: stroke,
      'fill-opacity': data.fill === 'none' ? 0 : data.fill === 'solid' ? 0.3 : 0.1,
      stroke,
      'stroke-width': data.width
    }),
    svg('rect', {
      x: x + 12,
      y: tileY,
      width: tile,
      height: tile,
      rx: 10,
      fill: stroke,
      'fill-opacity': 0.2
    })
  ]
  if (item) {
    const scale = tile / 40
    nodes.push(
      svg('path', {
        d: item.icon,
        transform: `translate(${x + 12 + 8 * scale} ${tileY + 8 * scale}) scale(${scale})`,
        fill: 'none',
        stroke,
        'stroke-width': 1.8,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round'
      })
    )
  }
  if (data.text) {
    nodes.push(
      lines(data.text, data.font, Math.max(20, w - tile - 36), {
        x: x + tile + 24,
        y: y + h / 2,
        anchor: 'start',
        middle: true,
        color: colorOf('ink'),
        weight: 600
      })
    )
  }
  return nodes
}

function line(data, stroke, all) {
  const [start, end] = lineEnds(data, all)
  const nodes = [
    svg('path', {
      d: `M${start[0]} ${start[1]} L${end[0]} ${end[1]}`,
      fill: 'none',
      stroke,
      'stroke-width': data.width,
      'stroke-linecap': 'round'
    })
  ]
  if (data.type === 'arrow') {
    nodes.push(
      svg('polygon', {
        points: arrowHead(start, end, data.width)
          .map((p) => p.join(','))
          .join(' '),
        fill: stroke,
        stroke,
        'stroke-width': 1,
        'stroke-linejoin': 'round'
      })
    )
  }
  if (data.text) {
    const mx = (start[0] + end[0]) / 2
    const my = (start[1] + end[1]) / 2
    const text = lines(data.text, data.font, 220, {
      x: mx,
      y: my,
      anchor: 'middle',
      middle: true,
      color: colorOf('ink'),
      weight: 500
    })
    const rows = wrap(data.text, data.font, 220)
    const width = Math.min(232, Math.max(...rows.map((row) => row.length)) * data.font * 0.6 + 16)
    const height = rows.length * data.font * 1.3 + 8
    nodes.push(
      svg('rect', {
        x: mx - width / 2,
        y: my - height / 2,
        width,
        height,
        rx: 6,
        fill: BOARD_BG,
        'fill-opacity': 0.92
      }),
      text
    )
  }
  return nodes
}

// Text in lines: middle centres the block on y, otherwise y is its top
function lines(text, font, maxWidth, { x, y, anchor, middle = false, color, weight }) {
  const rows = maxWidth === Infinity ? String(text).split('\n') : wrap(text, font, maxWidth, weight)
  const lineHeight = font * 1.3
  const top = middle ? y - (rows.length * lineHeight) / 2 : y
  const node = svg('text', {
    x,
    y: top,
    fill: color,
    'font-family': FONT_FAMILY,
    'font-size': font,
    'font-weight': weight,
    'text-anchor': anchor,
    'dominant-baseline': 'hanging'
  })
  rows.forEach((row, i) => {
    node.append(
      svg(
        'tspan',
        { x, y: top + i * lineHeight + (lineHeight - font) / 2 },
        document.createTextNode(row || ' ')
      )
    )
  })
  return node
}

// The whole board as a standalone SVG document: its elements on the board's background,
// with the interview's problem above them when there is one; extraOf(id, data) gives each
// element what drawElement needs besides its data
export function exportSvg(ordered, all, { problem = '', extraOf = () => ({}) } = {}) {
  const padding = 48
  let box = null
  for (const { data } of ordered) {
    const own = LINES.has(data.type) ? endsBox(lineEnds(data, all)) : boundsOf(data)
    box = box ? union(box, own) : own
  }
  box = box || { x: 0, y: 0, w: 640, h: 360 }
  const header = problem ? wrap(problem, 20, Math.max(320, box.w), 600) : []
  const headerHeight = header.length ? header.length * 26 + 40 : 0
  const width = Math.ceil(box.w + padding * 2)
  const height = Math.ceil(box.h + padding * 2 + headerHeight)
  const root = svg('svg', {
    xmlns: NS,
    width,
    height,
    viewBox: `${box.x - padding} ${box.y - padding - headerHeight} ${width} ${height}`
  })
  root.append(
    svg('rect', {
      x: box.x - padding,
      y: box.y - padding - headerHeight,
      width,
      height,
      fill: BOARD_BG
    })
  )
  if (header.length) {
    root.append(
      lines(header.join('\n'), 20, Infinity, {
        x: box.x,
        y: box.y - headerHeight - padding / 2 + 20,
        anchor: 'start',
        color: colorOf('ink'),
        weight: 600
      })
    )
  }
  for (const { id, data } of ordered) {
    // an element that can't be drawn is left out of the image, the rest of the board is in it
    try {
      root.append(drawElement(data, all, { ...extraOf(id, data), readOnly: true }))
    } catch (err) {
      report(err)
    }
  }
  return { markup: new window.XMLSerializer().serializeToString(root), width, height }
}

function endsBox(points) {
  return boundsOf({ type: 'pen', points })
}

function union(a, b) {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y
  }
}
