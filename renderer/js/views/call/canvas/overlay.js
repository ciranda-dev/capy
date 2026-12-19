// What is drawn over the elements: the marks on them (dots, locks, comments, reactions, notes
// only you see), what the others have selected, and in pixels your selection with its handles,
// the marquee, where an arrow would attach and everyone else's cursor
import { COLORS, LINES, LOOK_COLORS, boundsOf, colorOf, lineEnds } from './model.js'
import { svg } from './draw.js'
import { commentsOf, reactionsOf, tally } from './boards.js'
import { attempt, listOf, numberOf, textOf } from '../../../safe.js'
import { t } from '../../../i18n.js'
import { ICONS } from './ui.js'
import { outline, screenBox, toScreen, union } from './view.js'

const CURSOR_FOR = 4000 // ms someone's still cursor stays on screen
const HANDLE = 7 // px, half a resize handle
const VOTABLE = new Set(['sticky', 'card', 'rect', 'ellipse', 'diamond', 'component', 'text'])

// The marks on each element; voting() says whether dots are on
export function paintMarks(marks, root, list, { me, elements, entries, voting }) {
  marks.replaceChildren()
  const votes = voting() ? tally(entries(), me.key) : null
  const comments = commentsOf(entries())
  const reactions = reactionsOf(entries(), me.key)
  root.dataset.dotsLeft = votes ? String(votes.left) : ''
  for (const { id, data } of list) {
    // one element's marks that can't be drawn are left out, the others' still are
    attempt(() => markOf(marks, id, data, elements.get(id)?.local, votes, comments, reactions))
  }
}

function markOf(marks, id, data, local, votes, comments, reactions) {
  if (!Number.isFinite(data.x)) return
  const box = boundsOf(data)
  if (local) {
    const g = svg('g', { class: 'cv-mark cv-mark--private' })
    const label = t('Only you')
    const width = label.length * 7 + 22
    g.append(
      svg('rect', { x: box.x, y: box.y - 26, width, height: 20, rx: 10, fill: '#2c2742' }),
      svg(
        'text',
        {
          x: box.x + 11,
          y: box.y - 12,
          fill: '#c7a6ff',
          'font-size': 11,
          'font-weight': 700,
          'font-family': 'Figtree, sans-serif'
        },
        document.createTextNode(label)
      )
    )
    marks.append(g)
  }
  if (data.locked) {
    const g = svg('g', { class: 'cv-mark cv-mark--lock' })
    g.append(
      svg('circle', { cx: box.x + box.w, cy: box.y, r: 11, fill: '#2c2742' }),
      svg('path', {
        d: ICONS.lock,
        transform: `translate(${box.x + box.w - 7} ${box.y - 7}) scale(0.58)`,
        fill: 'none',
        stroke: '#ece9f7',
        'stroke-width': 2.2
      })
    )
    marks.append(g)
  }
  const said = comments.get(id)
  if (said?.length && !local) {
    const g = svg('g', { class: 'cv-mark cv-mark--comments', 'data-comments': id })
    const label = String(said.length)
    g.append(
      svg('rect', {
        x: box.x - 10,
        y: box.y + box.h - 14,
        width: 34 + label.length * 7,
        height: 24,
        rx: 12,
        fill: '#2c2742',
        stroke: '#3a3550'
      }),
      svg('path', {
        d: ICONS.comment,
        transform: `translate(${box.x - 4} ${box.y + box.h - 10}) scale(0.66)`,
        fill: 'none',
        stroke: '#ece9f7',
        'stroke-width': 2
      }),
      svg(
        'text',
        {
          x: box.x + 16,
          y: box.y + box.h + 3,
          fill: '#ece9f7',
          'font-size': 12,
          'font-weight': 700,
          'font-family': "'JetBrains Mono', monospace"
        },
        document.createTextNode(label)
      )
    )
    marks.append(g)
  }
  const reacted = reactions.get(id)
  if (reacted?.length && !local) {
    let rx = box.x + box.w - 4
    for (const item of [...reacted].reverse()) {
      const label = item.emoji + ' ' + item.count
      const width = 36 + String(item.count).length * 7
      rx -= width + 4
      const g = svg('g', {
        class: 'cv-mark cv-react' + (item.mine ? ' is-mine' : ''),
        'data-react': id,
        'data-emoji': item.emoji
      })
      g.append(
        svg('rect', {
          class: 'cv-react__pill',
          x: rx,
          y: box.y + box.h - 12,
          width,
          height: 24,
          rx: 12
        }),
        svg(
          'text',
          {
            x: rx + 8,
            y: box.y + box.h + 5,
            'font-size': 12,
            'font-weight': 700,
            fill: '#ece9f7',
            'font-family': 'Figtree, sans-serif'
          },
          document.createTextNode(label)
        )
      )
      marks.append(g)
    }
  }
  if (votes && !local && VOTABLE.has(data.type)) {
    const entry = votes.on.get(id) || { count: 0, mine: 0 }
    const g = svg('g', {
      class: 'cv-vote' + (entry.mine ? ' is-mine' : '') + (entry.count ? '' : ' is-empty'),
      'data-vote': id,
      'data-count': entry.count,
      'data-mine': entry.mine
    })
    const label = entry.count ? String(entry.count) : '+'
    const width = 30 + label.length * 8
    const x = box.x + box.w - width + 6
    const y = box.y - 12
    g.append(
      svg('rect', { class: 'cv-vote__pill', x, y, width, height: 24, rx: 12 }),
      svg('circle', { class: 'cv-vote__dot', cx: x + 12, cy: y + 12, r: 5 }),
      svg(
        'text',
        {
          class: 'cv-vote__count',
          x: x + 22,
          y: y + 16.5,
          'font-size': 12,
          'font-weight': 700,
          'font-family': "'JetBrains Mono', monospace"
        },
        document.createTextNode(label)
      )
    )
    const title = svg('title')
    title.textContent = entry.mine
      ? t('{n} dots, {mine} yours. Click to add one, ⌥-click to take one back', {
          n: entry.count,
          mine: entry.mine
        })
      : t('Click to give it a dot')
    g.append(title)
    marks.append(g)
  }
}

// What the others have selected, outlined in their colour
export function paintOthers(othersSel, all, { remote, view, who }) {
  othersSel.replaceChildren()
  const now = Date.now()
  for (const [key, cursor] of remote) {
    if (!cursor || now - cursor.seenAt > CURSOR_FOR * 4) continue
    const color = attempt(() => personColor(who, key), COLORS.lilac)
    for (const id of listOf(cursor.sel)) {
      const data = all.get(id)
      if (!data) continue
      const box = attempt(() => outline(data, all), null)
      if (!box) continue
      othersSel.append(
        svg('rect', {
          x: box.x - 6,
          y: box.y - 6,
          width: box.w + 12,
          height: box.h + 12,
          rx: 8,
          fill: 'none',
          stroke: color,
          'stroke-width': 2 / view.zoom,
          'stroke-dasharray': `${6 / view.zoom} ${4 / view.zoom}`
        })
      )
    }
  }
}

// remote: identity key -> { x, y, sel, seenAt }; drag: yours, while there is one
export function paintScreen(
  screen,
  all,
  { selection, readOnly, candidate, drag, remote, view, who }
) {
  screen.replaceChildren()
  const selected = [...selection].filter((id) => all.has(id))
  if (selected.length > 0 && !readOnly) {
    if (selected.length === 1) {
      const data = all.get(selected[0])
      if (LINES.has(data.type)) {
        for (const point of lineEnds(data, all)) screen.append(handle(toScreen(view, point), 'end'))
      } else {
        const box = screenBox(view, outline(data, all))
        screen.append(frameRect(box))
        if (data.type !== 'pen') {
          for (const [name, point] of handlePoints(box)) screen.append(handle(point, name))
        }
      }
    } else {
      let area = null
      for (const id of selected) {
        const own = outline(all.get(id), all)
        area = area ? union(area, own) : own
      }
      screen.append(frameRect(screenBox(view, area), true))
      for (const id of selected) {
        screen.append(frameRect(screenBox(view, outline(all.get(id), all)), false, 0.45))
      }
    }
  }
  if (candidate && all.get(candidate)) {
    const box = screenBox(view, outline(all.get(candidate), all))
    screen.append(
      svg('rect', {
        x: box.x - 4,
        y: box.y - 4,
        width: box.w + 8,
        height: box.h + 8,
        rx: 12,
        fill: 'none',
        stroke: COLORS.lilac,
        'stroke-width': 2,
        opacity: 0.8
      })
    )
  }
  if (drag?.kind === 'marquee') {
    const [ax, ay] = toScreen(drag.start)
    const [bx, by] = toScreen(drag.now)
    screen.append(
      svg('rect', {
        class: 'cv__marquee',
        x: Math.min(ax, bx),
        y: Math.min(ay, by),
        width: Math.abs(bx - ax),
        height: Math.abs(by - ay)
      })
    )
  }
  const now = Date.now()
  for (const [key, cursor] of remote) {
    if (!cursor || cursor.x === undefined || now - cursor.seenAt > CURSOR_FOR) continue
    const [x, y] = toScreen(view, [cursor.x, cursor.y])
    const color = attempt(() => personColor(who, key), COLORS.lilac)
    const name =
      textOf(
        attempt(() => who(key)?.name, ''),
        120
      ) || t('Someone')
    const g = svg('g', { class: 'cv__cursor', transform: `translate(${x} ${y})` })
    g.append(
      svg('path', {
        d: 'M0 0L0 16L4.5 12.2L7.4 18.5L10 17.3L7.2 11.2L13 11.2Z',
        fill: color,
        stroke: '#0a0912',
        'stroke-width': 1.2,
        'stroke-linejoin': 'round'
      })
    )
    const width = name.length * 7 + 16
    g.append(
      svg('rect', { x: 12, y: 18, width, height: 22, rx: 11, fill: color }),
      svg(
        'text',
        {
          x: 12 + width / 2,
          y: 33,
          fill: '#1a1030',
          'font-size': 12,
          'font-weight': 600,
          'font-family': 'Figtree, sans-serif',
          'text-anchor': 'middle'
        },
        document.createTextNode(name)
      )
    )
    g.dataset.key = key
    screen.append(g)
  }
}

function frameRect(box, dashed = false, opacity = 1) {
  return svg('rect', {
    x: box.x - 4,
    y: box.y - 4,
    width: box.w + 8,
    height: box.h + 8,
    rx: 6,
    fill: 'none',
    stroke: COLORS.lilac,
    'stroke-width': 1.5,
    'stroke-dasharray': dashed ? '5 4' : null,
    opacity
  })
}

function handlePoints(box) {
  const { x, y, w, h } = { x: box.x - 4, y: box.y - 4, w: box.w + 8, h: box.h + 8 }
  return [
    ['nw', [x, y]],
    ['n', [x + w / 2, y]],
    ['ne', [x + w, y]],
    ['e', [x + w, y + h / 2]],
    ['se', [x + w, y + h]],
    ['s', [x + w / 2, y + h]],
    ['sw', [x, y + h]],
    ['w', [x, y + h / 2]]
  ]
}

function handle([x, y], name) {
  return svg('rect', {
    class: 'cv__handle',
    'data-handle': name,
    x: x - HANDLE / 1.4,
    y: y - HANDLE / 1.4,
    width: HANDLE * 1.43,
    height: HANDLE * 1.43,
    rx: 3
  })
}

function personColor(who, key) {
  const look = numberOf(who(key)?.look, 0)
  return colorOf(LOOK_COLORS[look % LOOK_COLORS.length])
}
