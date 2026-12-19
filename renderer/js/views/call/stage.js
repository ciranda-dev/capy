// The stage's layout: the grid, the pinned tile with its strip, the canvas, and their pages
import * as bus from '../../bus.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { createPages, perPage, perStrip } from './pages.js'
import { breakoutOf } from './breakout.js'
import { foldedGuests } from './shelf.js'
import { layoutOf, stripUnder } from './stage-view.js'
import { t } from '../../i18n.js'
import { root, scheduleRender, el, roomId, render } from '../call.js'
import { videoPlayer } from './camera.js'
import { canvasOpen, canvas } from './canvas-notes.js'
import { pinned, shelf } from './guests.js'
import { lobby } from './join.js'
import { waiting, members, rangOut, rooms, calls } from './people.js'
import { startTiles, tile, drawnCameras } from './tiles.js'
import { stageView, keepView, endFullScreen, applyZoom } from './zoom-tools.js'

export let layout = { main: null, beside: null, strip: [], expanded: false, under: false } // as last drawn
const shapes = new Map() // a shared screen's tile id → { w, h } of its last frame
// once a big call's stage pages, the window takes only the cameras of the tiles it shows
export const stagePages = createPages() // the grid's
export const stripPages = createPages() // the strip's, beside a pinned tile or the canvas
let stageSize = 0 // tiles a page held (of the grid, or of the strip), as last drawn
let stageKind = 'grid' // which of the two
let paged = false // the stage had more tiles than a page holds, as last drawn
let takenCameras = null // whose camera it takes, as last said (null: everyone's)
let viewSaid = null // what it last said it takes

const TILE_RATIO = 1.6
const TILE_GAP = 20
let stageBox = null // the grid's content box, { width, height }, as last measured
let stageColumns = 0
const stageWatch = new window.ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect
  if (!width || !height) return
  stageBox = { width, height }
  // the strip under a shared screen or beside it, as this stage size gives it more room
  if (layout.main && layout.main !== 'canvas' && wantUnder() !== layout.under) {
    scheduleRender()
    return
  }
  const count = entry.target.querySelectorAll('.call__rows > .call__tile').length
  if (count > 1 && columnsFor(count, stageBox) !== stageColumns) scheduleRender()
  // a page holds more or fewer tiles now, and the stage has more than one holds
  else if (paged && fitsNow() !== stageSize) scheduleRender()
})
// as call-stage.css sizes the strip's tiles
const STRIP = { width: 220, height: 168 }
const STRIP_NARROW = { width: 160, height: 132 }

// What went takes its own choices and shape with it
export function layoutStage(list) {
  const ids = list.map((item) => item.id)
  for (const id of shapes.keys()) if (!ids.includes(id)) shapes.delete(id)
  const wasFull = stageView.expanded
  const wasUnder = layout.under
  keepView(ids, canvasOpen && !!canvas)
  layout = layoutOf(stageView, {
    ids,
    shared: list.filter((item) => item.kind !== 'person').map((item) => item.id),
    pinned,
    canvas: canvasOpen && !!canvas
  })
  layout.under = wantUnder(wasUnder)
  // the thing that was full screen went (it stopped, or you minimized it): full screen ends
  if (wasFull && !layout.expanded) endFullScreen()
  root.classList.toggle('is-expanded', layout.expanded)
}

export function drawStage(list) {
  startTiles()
  paged = false
  if (layout.main === 'canvas') return canvasStage(list)
  return layout.main ? pinnedStage(list) : gridStage(list)
}

// The stage's tiles in balanced rows, each 16:10 and the largest that fits: never one tile alone on
// the last row when another layout is about as big (3 → 3, 4 → 2×2, 5 → 3 + 2), at most four
function columnsFor(n, box = null, max = 4) {
  if (n <= 1) return 1
  const layouts = []
  for (let c = 1; c <= Math.min(n, max); c++) {
    const rows = Math.ceil(n / c)
    const last = n - (rows - 1) * c // tiles on the last row
    const size = box
      ? Math.min(
          (box.width - (c - 1) * TILE_GAP) / c,
          ((box.height - (rows - 1) * TILE_GAP) / rows) * TILE_RATIO
        )
      : -(c * rows - n) - (rows > c ? rows - c : (c - rows) / 10) // fewest empty, then wide
    // a lone tile on the last row, or three or more stacked one per row (lone tiles, each)
    const alone = (c > 1 && rows > 1 && last === 1) || (c === 1 && n > 2)
    layouts.push({ c, size, empty: c * rows - n, alone })
  }
  const top = Math.max(...layouts.map((layout) => layout.size))
  // a layout without a lone tile, if its tiles are no more than 25% smaller than the biggest
  const fair = layouts.filter((layout) => !layout.alone && (box ? layout.size >= top * 0.75 : true))
  const pool = fair.length ? fair : layouts
  // the biggest tile; within 8% of it, the fewer empty cells and then the wider row
  const biggest = Math.max(...pool.map((layout) => layout.size))
  const near = box ? biggest * 0.08 : 0
  let best = null
  for (const layout of pool) {
    if (layout.size < biggest - near) continue
    if (!best || layout.empty < best.empty || layout.empty === best.empty) best = layout
  }
  return best.c
}

function gridStage(all) {
  const grid = el('div', 'call__grid')
  stageSize = perPage(stageBox)
  stageKind = 'grid'
  const list = pageOf(stagePages, all, stageSize)
  const columns = columnsFor(list.length, stageBox)
  stageColumns = columns
  grid.style.setProperty('--call-columns', String(columns))
  grid.style.setProperty('--call-rows', String(Math.max(1, Math.ceil(list.length / columns))))
  stageWatch.disconnect()
  stageWatch.observe(grid)
  // the rows: as wide as their columns of tiles, so a row holds that many and no more
  const rows = el('div', 'call__rows')
  for (const item of list) rows.append(tile(item, 'grid'))
  grid.append(rows)
  if (list.pages > 1) grid.append(pager(stagePages, list))
  if (list.length === 1) {
    grid.classList.add('call__grid--alone')
    grid.append(aloneNote())
  }
  return grid
}

// A leave and a dropped connection look the same here
function aloneNote() {
  const note = el('div', 'call__alone')
  if (breakoutOf(roomId)) {
    note.append(
      el('p', 'call__alone-title', t('Nobody else is in your group')),
      el('p', '', t('Move to another group, or wait: the timer brings everyone back.'))
    )
    return note
  }
  if (!waiting) {
    note.append(
      el('p', '', t('Nobody else is in the call now. Copy the invite to bring people in.'))
    )
    return note
  }
  const online = (members.get(roomId) || []).filter((person) => person.online && !person.me)
  if (rangOut) {
    note.append(
      el('p', 'call__alone-title', t('Nobody picked up yet')),
      el('p', '', t('You can stay. The room shows the call with a Join button until you hang up.'))
    )
    return note
  }
  note.append(
    el(
      'p',
      'call__alone-title',
      rooms.get(roomId)?.name
        ? t('Calling {room}…', { room: rooms.get(roomId).name })
        : t('Calling the room…')
    )
  )
  // whoever is connected and online sees the call; whether it rings there is theirs
  if (online.length === 0) {
    note.append(
      el(
        'p',
        '',
        t('Nobody is connected to you right now. Whoever opens Capy while the call is on sees it.')
      )
    )
    return note
  }
  const ringing = el('p', 'call__ringing')
  const faces = el('span', 'call__ringing-faces')
  for (const person of online.slice(0, 4)) {
    faces.append(
      avatar({ key: person.key, name: person.name || person.tag, look: person.look ?? 0, size: 24 })
    )
  }
  const names = online.map((person) => person.name || t('Unnamed'))
  ringing.append(
    faces,
    document.createTextNode(
      names.length <= 3
        ? t('{names} can see the call', { names: names.join(', ') })
        : t('{names} and {count} more can see the call', {
            names: names.slice(0, 2).join(', '),
            count: names.length - 2
          })
    )
  )
  note.append(ringing)
  return note
}

// A shared screen or PDF can go beside the canvas, the two halves of the main place
function canvasStage(list) {
  const stage = el(
    'div',
    'call__pinned call__canvas-stage' + (layout.beside ? ' call__pinned--beside' : '')
  )
  const main = el('div', 'call__main call__canvas-main')
  main.append(canvas.element)
  const strip = el('div', 'call__strip')
  strip.setAttribute('aria-label', t('People in the call'))
  const beside = list.find((item) => item.id === layout.beside)
  if (beside) main.append(tile(beside, 'main'))
  const rest = list.filter((item) => item !== beside)
  if (!layout.expanded) stripOf(strip, rest)
  stage.append(main)
  if (strip.childElementCount > 0) stage.append(strip)
  watchStage(stage)
  return stage
}

// The pinned tile fills the main place, everyone else in the strip
function pinnedStage(list) {
  const stage = el(
    'div',
    'call__pinned' +
      (layout.beside ? ' call__pinned--beside' : '') +
      (layout.expanded ? ' call__pinned--expanded' : '') +
      (layout.under ? ' call__pinned--under' : '')
  )
  const main = el('div', 'call__main')
  const strip = el('div', 'call__strip')
  strip.setAttribute('aria-label', t('Others in the call'))
  let beside = null
  for (const item of list) {
    if (item.id === layout.main) main.prepend(tile(item, 'main'))
    else if (item.id === layout.beside) beside = tile(item, 'main')
  }
  if (beside) main.append(beside)
  const rest = list.filter((item) => item.id !== layout.main && item.id !== layout.beside)
  if (!layout.expanded) stripOf(strip, rest)
  stage.append(main)
  if (strip.childElementCount > 0) stage.append(strip)
  watchStage(stage)
  return stage
}

function stripOf(strip, items) {
  // a row under the main tile holds as many as fit across the stage
  stageKind = layout.under ? 'row' : 'strip'
  stageSize = layout.under
    ? perStrip(stageBox?.width, stripSize().width)
    : perStrip(stageBox?.height)
  const list = pageOf(stripPages, items, stageSize)
  for (const item of list) strip.append(tile(item, 'strip'))
  if (list.pages > 1) strip.append(pager(stripPages, list))
}

function fitsNow() {
  if (stageKind === 'row') return perStrip(stageBox?.width, stripSize().width)
  return stageKind === 'strip' ? perStrip(stageBox?.height) : perPage(stageBox)
}

function watchStage(stage) {
  stageWatch.disconnect()
  stageWatch.observe(stage)
}

// Yours on every page; the list also says the page and how many there are
function pageOf(pages, items, size) {
  const fixed = items.filter((item) => item.kind === 'person' && item.person.me)
  const rest = items.filter((item) => !fixed.includes(item))
  const byId = new Map(items.map((item) => [item.id, item]))
  const speaking = new Set(
    rest.filter((item) => item.kind === 'person' && item.person.speaking).map((item) => item.id)
  )
  const arranged = pages.arrange({
    ids: rest.map((item) => item.id),
    fixed: fixed.map((item) => item.id),
    size,
    speaking,
    now: Date.now()
  })
  if (arranged.pages > 1) paged = true
  const list = arranged.ids.map((id) => byId.get(id))
  list.page = arranged.page
  list.pages = arranged.pages
  return list
}

function pager(pages, { page, pages: count }) {
  const bar = el('div', 'call__pager')
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', t('Pages of the call'))
  const button = (step, glyph, label, disabled) => {
    const go = el('button', 'btn btn--sm btn--icon btn--round call__page-turn')
    go.type = 'button'
    go.disabled = disabled
    go.setAttribute('aria-label', label)
    go.title = label
    go.append(icon(glyph))
    go.addEventListener('click', () => {
      pages.turn(step)
      render()
    })
    return go
  }
  const where = el('span', 'call__page mono')
  where.setAttribute('aria-label', t('Page {page} of {pages}', { page: page + 1, pages: count }))
  where.append(
    el('span', 'call__page-now', String(page + 1)),
    document.createTextNode(' / ' + count)
  )
  bar.append(
    button(-1, 'chevronLeft', t('Previous page'), page === 0),
    where,
    button(1, 'chevronRight', t('Next page'), page >= count - 1)
  )
  return bar
}

// While the stage pages, only the cameras of the tiles it drew; never the screens you folded. A
// camera no longer taken has its decoder closed, and starts at a keyframe when it comes again
export function syncView() {
  if (!roomId) return
  const folded = foldedGuests(shelf)
    .map((guest) => guest.id)
    .filter((id) => id.startsWith('screen:'))
    .map((id) => id.slice('screen:'.length))
  const camera = paged ? [...drawnCameras].sort() : null
  const screen = folded.length
    ? (calls.get(roomId) || []).map((person) => person.key).filter((key) => !folded.includes(key))
    : null
  const said = JSON.stringify({ camera, screen })
  if (said === viewSaid) return
  viewSaid = said
  bus.send('call-view', { roomId, camera, screen })
  if (camera !== null) {
    const before = takenCameras ?? (calls.get(roomId) || []).map((person) => person.key)
    for (const key of before) if (!camera.includes(key)) videoPlayer?.forget(key)
  }
  takenCameras = camera === null ? null : new Set(camera)
}

export function resetView() {
  shapes.clear()
  stagePages.reset()
  stripPages.reset()
  stageSize = 0
  paged = false
  drawnCameras.clear()
  takenCameras = null
  viewSaid = null
}

// On the main place the tile follows its picture's shape; moving the strip under it is a redraw
export function noteShape(id, w, h) {
  if (!(w > 0 && h > 0)) return
  const was = shapes.get(id)
  if (was && was.w === w && was.h === h) return
  shapes.set(id, { w, h })
  if (!roomId || lobby) return
  if (id !== layout.main && id !== layout.beside) return
  if (id === layout.main && wantUnder() !== layout.under) {
    scheduleRender()
    return
  }
  const card = root.querySelector(`.call__tile--main[data-tile="${window.CSS.escape(id)}"]`)
  if (!card) return
  setShape(card, id)
  applyZoom(id) // the box changed: the fit with it, and a zoom's pan stays inside
}

export function setShape(card, id) {
  const shape = shapes.get(id)
  if (!shape) return
  card.style.setProperty('--share-w', String(shape.w))
  card.style.setProperty('--share-h', String(shape.h))
  card.classList.add('has-shape')
}

// `under` is the arrangement in use, for stripUnder's hysteresis
function wantUnder(under = layout.under) {
  if (!layout.main || layout.main === 'canvas' || layout.beside || layout.expanded) return false
  return stripUnder({ shape: shapes.get(layout.main), box: stageBox, strip: stripSize(), under })
}

function stripSize() {
  return window.matchMedia('(max-width: 900px)').matches ? STRIP_NARROW : STRIP
}
