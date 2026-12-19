import { PROBLEM, TIMER, cleanCursor } from './model.js'
import { drawElement, exportSvg } from './draw.js'
import { RETRO, laneOf } from './boards.js'
import { attempt, listOf, report, safely } from '../../../safe.js'
import { t } from '../../../i18n.js'
import { el } from './ui.js'
import { fitAll, openAreas, zoomAround } from './view.js'
import {
  createStamps,
  surfaceOf,
  historyOf,
  moreToolsMenu,
  paintMoreTools,
  paintTimer,
  paletteOf,
  shareMenu,
  shortcutsOf,
  toolbarOf,
  topBarOf,
  zoomCornerOf,
  zoomMenu
} from './chrome.js'
import { paintMarks, paintOthers, paintScreen } from './overlay.js'
import { exportMarkdown, exportPdf, exportPng, exportSvgFile } from './export.js'
import { createChanges } from './changes.js'
import { createLock } from './lock.js'
import { createComments } from './comments.js'
import { createEdits } from './edits.js'
import { createCards } from './cards.js'
import { createEditor } from './editor.js'
import { createStyle } from './style.js'
import { createRetro } from './retro.js'
import { createLibrary } from './library.js'
import { createFollow } from './follow.js'
import { createPointer } from './pointer.js'
import { createKeys } from './keys.js'
import { createModelHelp } from './ai.js'

export function createBoard({
  me,
  readOnly = false,
  who = () => ({}),
  onOps = () => {},
  onSettle = () => {},
  onLock = () => {},
  onCursor = () => {},
  onClose = () => {},
  boardId = '',
  people = () => [],
  members = () => [],
  onTask = () => {},
  onLeader = () => {},
  onMinimize = null,
  onSaveBoard = null,
  onRemoveBoard = () => {},
  onOpenBoard = () => {},
  ai = null,
  drafts = ''
}) {
  const tasks = new Map()
  const nodes = new Map()
  const remote = new Map()
  const selection = new Set()
  const view = { x: 0, y: 0, zoom: 1 }
  let snap = readSnap()
  let tool = 'select'
  let frame = 0
  let fitted = false
  let contentFitted = false
  let destroyed = false
  let paletteOpen = !readOnly
  let paletteChosen = false

  const store = createChanges({
    me,
    drafts,
    onOps,
    onSettle,
    selection,
    lockedOut: () => lockedOut(),
    busy: (id) => !!pointer.dragging()?.ids?.includes(id) || editor.editing() === id,
    schedule
  })
  const { elements, live, ordered, drawn, topZ, entries, change, settle, record, batch } = store
  const { meta, boardLocked, lockedOut, toggleLock, lockNote, setMeta, frozen, setLock } =
    createLock({
      me,
      who,
      readOnly,
      live,
      change,
      settle,
      selection,
      flash,
      onLock
    })

  const root = el('div', 'cv' + (readOnly ? ' cv--read' : ''))
  root.tabIndex = 0
  const { board, grid, world, layer, othersSel, marks, screen } = surfaceOf()
  root.append(board)

  const { toolbar, toolButtons, moreTools, moreIcon } = toolbarOf({ readOnly, setTool, openMore })
  const stamps = createStamps(root, () => tool)
  if (!readOnly) root.append(stamps.bar)
  const comments = createComments({ me, who, root, live, entries, boardLocked, change, settle })
  if (!readOnly) root.append(comments.box)
  const history = historyOf(readOnly, store.undo, store.redo)
  const palette = paletteOf(readOnly, (kind) => edits.addComponent(kind))
  const style = el('div', 'cv__style')
  if (!readOnly) root.append(style)
  const { top, problem, timer, right, shareButton, minimizeButton } = topBarOf({
    readOnly,
    palette,
    onTemplates: () => library.toggle(),
    onShare: openShare,
    onHelp: toggleHelp,
    onMinimize
  })
  root.append(top)
  if (!readOnly) root.append(toolbar, history)
  const { corner, zoomButton, zoomLabel } = zoomCornerOf(openZoom)
  root.append(corner)

  const follow = createFollow({
    me,
    who,
    root,
    screen,
    shareButton,
    minimizeButton,
    view,
    rect,
    selection,
    tool: () => tool,
    ordered,
    schedule,
    flash,
    fit,
    stayPut,
    onCursor,
    onLeader
  })
  root.append(follow.bar)

  const note = el('div', 'cv__flash')
  note.setAttribute('role', 'status')
  root.append(note)
  let noteTimer = null
  function flash(text) {
    note.textContent = text
    note.classList.add('is-on')
    clearTimeout(noteTimer)
    noteTimer = setTimeout(() => note.classList.remove('is-on'), 2600)
  }

  const retro = createRetro({
    me,
    who,
    people,
    readOnly,
    root,
    elements,
    live,
    entries,
    ordered,
    change,
    settle,
    batch,
    lockedOut,
    publish: store.publish,
    repaint
  })
  root.append(retro.bar)

  const library = createLibrary({
    me,
    who,
    readOnly,
    root,
    elements,
    live,
    ordered,
    meta,
    batch,
    selection,
    extraOf: (id, data, list) => cards.extraOf(id, data, list),
    flash,
    paint,
    onSaveBoard,
    onOpenBoard,
    onRemoveBoard,
    onTemplate: (id) => {
      if (id === 'design') {
        paletteOpen = true
        editor.openProblem()
      } else if (!paletteChosen) {
        paletteOpen = false
      }
      placed()
    },
    onPlaced: placed
  })
  if (!readOnly) root.append(library.picker)
  const help = shortcutsOf()
  root.append(help)
  if (!readOnly) root.append(library.saveBox)

  const edits = createEdits({
    me,
    root,
    style,
    selection,
    elements,
    live,
    ordered,
    drawn,
    topZ,
    entries,
    change,
    settle,
    batch,
    schedule,
    flash,
    rect,
    toWorld,
    freeAreas,
    toolTo
  })
  const cards = createCards({
    me,
    who,
    boardLocked,
    boardId,
    readOnly,
    tasks,
    onTask,
    flash,
    selection,
    live,
    ordered,
    entries,
    topZ,
    change,
    settle,
    record,
    batch,
    frozen,
    retroHidden: () => retro.hidden(),
    startEditing: (id) => editor.start(id),
    toolTo
  })
  const editor = createEditor({
    root,
    problem,
    readOnly,
    view,
    selection,
    live,
    drawn,
    meta,
    change,
    settle,
    record,
    frozen,
    lockedOut,
    schedule,
    updateCard: cards.updateCard
  })
  const stylePanel = createStyle({
    style,
    me,
    who,
    members,
    tasks,
    selection,
    boardLocked,
    store,
    editor,
    edits,
    cards,
    comments
  })
  const modelHelp = createModelHelp({
    ai,
    root,
    elements,
    selection,
    live,
    ordered,
    batch,
    flash,
    showAll
  })

  const ticker = setInterval(() => {
    attempt(retro.tick)
    attempt(follow.tick)
    attempt(() => {
      if (live(TIMER)?.running) paintClock()
    })
    if (remote.size > 0) schedule()
  }, 250)

  const pointer = createPointer({
    board,
    root,
    help,
    readOnly,
    view,
    selection,
    rect,
    toWorld,
    zoomAt,
    schedule,
    currentTool: () => tool,
    toolTo,
    snap: () => snap,
    panning: () => keys.panning(),
    stampKind: stamps.kind,
    boardLocked,
    stayPut,
    onCursor,
    store,
    editor,
    edits,
    cards,
    comments,
    retro,
    follow
  })
  const keys = createKeys({
    root,
    board,
    help,
    readOnly,
    selection,
    schedule,
    currentTool: () => tool,
    toolTo,
    setTool,
    boardLocked,
    zoomTo,
    zoomBy,
    fit,
    toggleHelp,
    onClose,
    store,
    editor,
    edits,
    library,
    follow
  })

  function setTool(next) {
    editor.stop()
    tool = next
    if (tool !== 'select') selection.clear()
    schedule()
    root.focus()
  }

  function toolTo(next) {
    tool = next
  }

  function toggleHelp() {
    help.hidden = !help.hidden
  }

  function stayPut() {
    contentFitted = true
  }

  function showAll() {
    contentFitted = true
    fit()
  }

  function placed() {
    showAll()
    root.focus()
  }

  function repaint() {
    for (const entry of nodes.values()) entry.key = ''
    schedule()
  }

  function openMore() {
    moreToolsMenu(moreTools, {
      tool,
      paletteOpen,
      voting: voting(),
      ai,
      onTool: (id) => setTool(id),
      onPieces: () => {
        paletteOpen = !paletteOpen
        paletteChosen = true
        paint()
      },
      onDots: () => {
        if (live(RETRO)?.revealed) return flash(t('The retro’s dots are on while its notes show'))
        setMeta({ dots: !meta()?.dots })
      },
      onThemes: () => modelHelp.withModel(() => modelHelp.groupByTheme()),
      onMindmap: () => modelHelp.withModel(() => modelHelp.mindmapOfCall())
    })
  }

  function openShare() {
    help.hidden = true
    shareMenu(shareButton, {
      readOnly,
      leading: follow.leading(),
      presenting: follow.presenting(),
      hasLanes: () => ordered().some(({ data }) => data.type === 'lane'),
      canSave: () => !readOnly && !!onSaveBoard && ordered().length > 0,
      onFollow: () => follow.setLeading(!follow.leading()),
      onPresent: () => (follow.presenting() ? follow.stopPresenting() : follow.present()),
      onPng: () => exportPng(snapshot()),
      onSvg: () => exportSvgFile(snapshot()),
      onPdf: () => exportPdf(snapshot()),
      onMarkdown: () => markdownFile(),
      onSave: () => library.askName()
    })
  }

  function openZoom() {
    zoomMenu(zoomButton, {
      readOnly,
      snap,
      locked: boardLocked,
      lockedOut,
      lockNote,
      look: follow.looked,
      zoomBy,
      zoomTo,
      fit,
      onSnap: () => {
        snap = !snap
        writeSnap(snap)
        paint()
      },
      onLock: () => toggleLock()
    })
  }

  function voting() {
    return !!meta()?.dots || !!live(RETRO)?.revealed
  }

  function rect() {
    return board.getBoundingClientRect()
  }

  function toWorld(clientX, clientY) {
    const box = rect()
    return [(clientX - box.left - view.x) / view.zoom, (clientY - box.top - view.y) / view.zoom]
  }

  function zoomAt(zoom, point) {
    zoomAround(view, zoom, point)
    schedule()
  }

  function zoomBy(factor) {
    const box = rect()
    zoomAt(view.zoom * factor, [box.width / 2, box.height / 2])
  }

  function zoomTo(zoom) {
    const box = rect()
    zoomAt(zoom, [box.width / 2, box.height / 2])
  }

  function fit() {
    const all = drawn()
    const list = ordered()
    const box = rect()
    fitAll(view, list, all, box, () => freeAreas(box))
    schedule()
  }

  function roomForPieces() {
    if (readOnly || paletteChosen) return
    const template = meta()?.template
    paletteOpen =
      (!template || template === 'design') && (rect().width >= 1000 || ordered().length === 0)
  }

  function freeAreas(box) {
    palette.hidden = readOnly || !paletteOpen
    return openAreas(box, {
      problem,
      palette,
      right,
      toolbar,
      retroBar: retro.bar,
      corner,
      readOnly
    })
  }

  function schedule() {
    if (frame || destroyed) return
    frame = requestAnimationFrame(() => {
      frame = 0
      attempt(paint)
    })
  }

  function paint() {
    if (![view.x, view.y, view.zoom].every(Number.isFinite) || view.zoom <= 0) {
      Object.assign(view, { x: 0, y: 0, zoom: 1 })
    }
    const all = drawn()
    const transform = `translate(${view.x} ${view.y}) scale(${view.zoom})`
    world.setAttribute('transform', transform)
    grid.setAttribute('patternTransform', transform)

    const seen = new Set()
    const list = ordered()
    for (const { id, data } of list) {
      seen.add(id)
      try {
        const key = cards.keyOf(id, data, all, list)
        let entry = nodes.get(id)
        if (!entry || entry.key !== key) {
          const node = drawElement(data, all, cards.extraOf(id, data, list))
          node.dataset.id = id
          node.classList.toggle('is-private', !!elements.get(id)?.local)
          if (entry) entry.node.replaceWith(node)
          entry = { node, key }
          nodes.set(id, entry)
        }
        layer.append(entry.node)
        if (data.type === 'card') entry.node.dataset.lane = laneOf(data, list)?.data.text || ''
        if (data.task) entry.node.dataset.task = data.task
        entry.node.classList.toggle('is-editing', editor.editing() === id)
      } catch (err) {
        report(err)
      }
    }
    for (const [id, entry] of nodes) {
      if (seen.has(id)) continue
      entry.node.remove()
      nodes.delete(id)
    }

    attempt(() => paintMarks(marks, root, list, { me, elements, entries, voting }))
    attempt(() => paintOthers(othersSel, all, { remote, view, who }))
    attempt(() =>
      paintScreen(screen, all, {
        selection,
        readOnly,
        candidate: pointer.candidate(),
        drag: pointer.dragging(),
        remote,
        view,
        who
      })
    )
    attempt(follow.paintTrails)
    attempt(editor.paintProblem)
    attempt(paintClock)
    attempt(retro.paint)
    attempt(library.paint)
    if (!readOnly) {
      attempt(stamps.paint)
      attempt(comments.paint)
    }
    if (!readOnly) {
      attempt(stylePanel.paint)
      for (const [id, button] of toolButtons) {
        button.setAttribute('aria-pressed', String(id === tool))
      }
      palette.hidden = !paletteOpen
    }
    zoomLabel.textContent = Math.round(view.zoom * 100) + '%'
    zoomButton.setAttribute('aria-label', t('Zoom: {percent}', { percent: zoomLabel.textContent }))
    root.dataset.tool = keys.panning() ? 'hand' : tool
    root.dataset.count = String(all.size)
    root.dataset.template = meta()?.template || ''
    root.classList.toggle('is-locked', boardLocked())
    zoomButton.classList.toggle('is-locked', boardLocked())
    if (!readOnly) attempt(() => paintMoreTools(moreTools, moreIcon, tool))
  }

  function paintClock() {
    paintTimer(timer, { live, elements, me, readOnly, lockedOut, batch })
  }

  function snapshot() {
    const list = ordered()
    return exportSvg(list, drawn(), {
      problem: live(PROBLEM)?.text || '',
      extraOf: (id, data) => cards.extraOf(id, data, list)
    })
  }

  function markdownFile() {
    return exportMarkdown(
      ordered(),
      (key) => (key === me.key ? me.name : who(key)?.name) || '#' + key.slice(0, 4),
      t
    )
  }

  function firstFit() {
    if (contentFitted || rect().width === 0 || ordered().length === 0) return
    fitted = true
    contentFitted = true
    roomForPieces()
    fit()
  }

  const resize = new window.ResizeObserver(
    safely(() => {
      if (!fitted && rect().width > 0) {
        fitted = true
        roomForPieces()
        fit()
      }
      schedule()
    })
  )
  resize.observe(root)
  store.loadDrafts()

  return {
    element: root,
    load(list) {
      let changed = false
      for (const item of listOf(list)) {
        if (!item || typeof item !== 'object') continue
        changed =
          attempt(() => store.merge(item.id, item.data, item.at, item.by, item.deleted), false) ||
          changed
      }
      if (changed) {
        attempt(firstFit)
        schedule()
      }
    },
    applyRemote(from, ops) {
      let changed = false
      for (const op of listOf(ops).slice(0, 1000)) {
        if (!op || typeof op !== 'object') continue
        changed =
          attempt(() => store.merge(op.id, op.data, op.at, from, op.deleted), false) || changed
      }
      if (changed) {
        attempt(firstFit)
        schedule()
      }
      return changed
    },
    cursor: safely((from, cursor) => {
      if (cursor === null) {
        remote.delete(from)
      } else {
        cursor = cleanCursor(cursor)
        if (!cursor) return
        remote.set(from, { ...cursor, seenAt: performance.now() })
      }
      follow.heard(from, cursor)
      attempt(follow.syncLeader)
      schedule()
    }),
    leader: follow.leader,
    focus() {
      root.focus({ preventScroll: true })
    },
    fit,
    exportPng: () => exportPng(snapshot()),
    exportSvgFile: () => exportSvgFile(snapshot()),
    exportPdf: () => exportPdf(snapshot()),
    exportMarkdown: markdownFile,
    count() {
      return ordered().length
    },
    setLibrary: safely((list) => {
      library.setLibrary(list)
      schedule()
    }),
    useSaved: safely(library.useSaved),
    setLock: safely((lock) => {
      if (!setLock(lock)) return
      if (lockedOut()) selection.clear()
      schedule()
    }),
    setTasks: safely((list) => {
      tasks.clear()
      for (const task of listOf(list)) {
        attempt(() => {
          if (task?.id) tasks.set(task.id, task)
        })
      }
      attempt(cards.syncWithTasks)
      style.dataset.key = ''
      schedule()
    }),
    destroy() {
      destroyed = true
      clearInterval(ticker)
      store.close()
      resize.disconnect()
      cancelAnimationFrame(frame)
      root.remove()
    }
  }
}

function readSnap() {
  try {
    return window.localStorage.getItem('capy:canvas-snap') === '1'
  } catch {
    return false
  }
}

function writeSnap(on) {
  try {
    window.localStorage.setItem('capy:canvas-snap', on ? '1' : '0')
  } catch {}
}
