// The board's bars and panels around the drawing: the tools, the stamps, undo and redo, the system
// design pieces, the top bar, the zoom, the shortcuts, the timer, and the menus they open
import { COMPONENTS, GROUPS, TIMER, colorOf, newId } from './model.js'
import { svg } from './draw.js'
import { DOTS, STAMPS } from './boards.js'
import { safely } from '../../../safe.js'
import { t } from '../../../i18n.js'
import { showMenu } from '../../chat/popups.js'
import { ICONS, MAIN_TOOLS, TOOLS, el, iconButton, iconSvg } from './ui.js'

// The board's SVG: the grid, the elements with the marks and the others' selections over them,
// and a layer in pixels for handles, the marquee and cursors
export function surfaceOf() {
  const board = svg('svg', { class: 'cv__svg' })
  const grid = svg('pattern', {
    id: 'cv-grid-' + newId(),
    width: 24,
    height: 24,
    patternUnits: 'userSpaceOnUse'
  })
  grid.append(svg('circle', { cx: 1, cy: 1, r: 1, fill: '#2a2640' }))
  const defs = svg('defs', {}, grid)
  const background = svg('rect', {
    class: 'cv__bg',
    x: 0,
    y: 0,
    width: '100%',
    height: '100%',
    fill: `url(#${grid.id})`
  })
  const world = svg('g', { class: 'cv__world' })
  const layer = svg('g', { class: 'cv__elements' })
  const othersSel = svg('g', { class: 'cv__others' })
  const marks = svg('g', { class: 'cv__marks' }) // dot votes, locks, "only you"
  world.append(layer, marks, othersSel)
  const screen = svg('g', { class: 'cv__screen' }) // handles, marquee, cursors, in pixels
  board.append(defs, background, world, screen)
  return { board, grid, world, layer, othersSel, marks, screen }
}

// The bar's everyday tools; the others are in More tools, whose slot shows the tool in use when it
// is one of them, lit, and keeps its size
export function toolbarOf({ readOnly, setTool, openMore }) {
  const toolbar = el('div', 'cv__toolbar')
  const toolButtons = new Map()
  // More tools: the other tools, then the pieces, the dot vote and the model's help. The
  // slot shows the tool in use when it is one of them, lit, and keeps its size
  const moreTools = el('button', 'btn btn--sm btn--icon btn--quiet cv__btn cv__btn--more-tools')
  moreTools.type = 'button'
  moreTools.setAttribute('aria-haspopup', 'menu')
  const moreIcon = el('span', 'cv__slot')
  moreTools.append(moreIcon, iconSvg(ICONS.chevron))
  moreTools.addEventListener('click', () => openMore())
  if (!readOnly) {
    for (const [id, label, key] of TOOLS) {
      if (!MAIN_TOOLS.has(id)) continue
      const button = iconButton(id, label + ' (' + key + ')', ICONS[id])
      button.addEventListener('click', () => setTool(id))
      toolButtons.set(id, button)
      toolbar.append(button)
    }
    toolbar.append(moreTools)
  }
  return { toolbar, toolButtons, moreTools, moreIcon }
}

// The stamp the stamp tool puts down, picked over the toolbar; tool() is the one in use
export function createStamps(root, tool) {
  let stampKind = 'yes'
  const stampBar = el('div', 'cv-stamps')
  stampBar.setAttribute('role', 'radiogroup')
  stampBar.setAttribute('aria-label', t('Stamp'))
  const STAMP_NAMES = {
    yes: [t('Yes'), '✓'],
    no: [t('No'), '✗'],
    star: [t('Star'), '★'],
    question: [t('Question'), '?'],
    important: [t('Important'), '!'],
    plus: [t('Plus one'), '+1']
  }
  for (const kind of STAMPS) {
    const button = el('button', 'cv-stamps__one cv-stamps__one--' + kind, STAMP_NAMES[kind][1])
    button.type = 'button'
    button.dataset.stamp = kind
    button.setAttribute('role', 'radio')
    button.title = STAMP_NAMES[kind][0]
    button.addEventListener('click', () => {
      stampKind = kind
      paintStamps()
      root.focus()
    })
    stampBar.append(button)
  }

  function paintStamps() {
    stampBar.hidden = tool() !== 'stamp'
    for (const button of stampBar.children) {
      const on = button.dataset.stamp === stampKind
      button.classList.toggle('is-on', on)
      button.setAttribute('aria-checked', String(on))
    }
  }

  return { bar: stampBar, kind: () => stampKind, paint: paintStamps }
}

export function historyOf(readOnly, undo, redo) {
  const history = el('div', 'cv__history')
  if (!readOnly) {
    const undoButton = iconButton('undo', t('Undo (⌘Z)'), ICONS.undo)
    undoButton.addEventListener('click', undo)
    const redoButton = iconButton('redo', t('Redo (⇧⌘Z)'), ICONS.redo)
    redoButton.addEventListener('click', redo)
    // they point back and forward in time: the other way in an Arabic window
    for (const button of [undoButton, redoButton]) button.firstChild.classList.add('icon--dir')
    history.append(undoButton, redoButton)
  }
  return history
}

export function paletteOf(readOnly, addComponent) {
  const palette = el('div', 'cv__palette')
  if (!readOnly) {
    palette.append(el('p', 'cv__palette-title', t('System design')))
    for (const group of GROUPS) {
      const items = COMPONENTS.filter((item) => item.group === group.id)
      palette.append(el('p', 'cv__palette-group', group.label))
      const list = el('div', 'cv__palette-list')
      for (const item of items) {
        const button = el('button', 'cv__piece')
        button.type = 'button'
        button.draggable = true
        button.dataset.kind = item.kind
        button.title = t('Add {piece} (or drag it onto the board)', { piece: item.label })
        button.style.setProperty('--piece', colorOf(group.color))
        button.append(iconSvg(item.icon), el('span', '', item.label))
        button.addEventListener('click', () => addComponent(item.kind))
        button.addEventListener('dragstart', (event) => {
          event.dataTransfer.setData('application/x-capy-piece', item.kind)
          event.dataTransfer.effectAllowed = 'copy'
        })
        list.append(button)
      }
      palette.append(list)
    }
  }
  return palette
}

// The problem and the pieces down the left; Templates, the timer and Share the board on the right,
// where they are always in view
export function topBarOf({ readOnly, palette, onTemplates, onShare, onHelp, onMinimize }) {
  const problem = el('div', 'cv__problem')
  const timer = el('div', 'cv__timer')
  const left = el('div', 'cv__left')
  left.append(problem)
  if (!readOnly) left.append(palette)
  const right = el('div', 'cv__right')
  // Templates, by name at the top, where it is always in view: the picker, to add one or start
  // over. Then the timer, and Share the board: Follow me and Present, the exports
  // and the room's library, one menu, lit while everyone follows you or you present
  const templatesButton = el('button', 'btn cv__export cv__templates')
  templatesButton.type = 'button'
  templatesButton.append(iconSvg(ICONS.templates), el('span', '', t('Templates')))
  templatesButton.addEventListener('click', () => onTemplates())
  if (!readOnly) right.append(templatesButton)
  const shareButton = el('button', 'btn cv__export cv__share')
  shareButton.type = 'button'
  shareButton.setAttribute('aria-haspopup', 'menu')
  shareButton.append(
    iconSvg(readOnly ? ICONS.download : ICONS.present),
    el('span', '', readOnly ? t('Export') : t('Share the board')),
    iconSvg(ICONS.chevron)
  )
  shareButton.addEventListener('click', () => onShare())
  right.append(timer, shareButton)
  if (!readOnly) {
    const helpButton = el('button', 'btn btn--icon cv__help-btn', '?')
    helpButton.type = 'button'
    helpButton.title = t('Keyboard shortcuts (?)')
    helpButton.setAttribute('aria-label', t('Keyboard shortcuts'))
    helpButton.addEventListener('click', () => onHelp())
    right.append(helpButton)
  }
  // While someone else leads the board (Follow me, Present) it folds into the call's header
  // as a guest's tile does, from the top end corner; Esc stops following first, then folds it
  const minimizeButton = el('button', 'btn btn--icon cv__help-btn cv__minimize')
  minimizeButton.type = 'button'
  minimizeButton.hidden = true
  minimizeButton.setAttribute('aria-label', t('Minimize to the header'))
  minimizeButton.title = t('Minimize to the header') + ' · Esc'
  minimizeButton.append(iconSvg(ICONS.minimize))
  minimizeButton.addEventListener(
    'click',
    safely(() => onMinimize?.())
  )
  if (onMinimize) right.append(minimizeButton)
  const top = el('div', 'cv__top')
  top.append(left, el('span', 'cv__spacer'), right)
  return { top, problem, timer, right, shareButton, minimizeButton }
}

// The zoom's readout, a menu
export function zoomCornerOf(openMenu) {
  const corner = el('div', 'cv__corner')
  const zoomButton = el('button', 'btn btn--sm btn--quiet cv__btn cv__zoom')
  zoomButton.type = 'button'
  zoomButton.setAttribute('aria-haspopup', 'menu')
  const zoomLabel = el('span', 'cv__zoom-label')
  const zoomLock = el('span', 'cv__zoom-lock')
  zoomLock.append(iconSvg(ICONS.lock))
  zoomButton.append(zoomLock, zoomLabel, iconSvg(ICONS.chevron))
  zoomButton.addEventListener('click', () => openMenu())
  corner.append(zoomButton)
  return { corner, zoomButton, zoomLabel }
}

export function shortcutsOf() {
  const help = el('div', 'cv__shortcuts')
  help.hidden = true
  help.append(el('p', 'cv__shortcuts-title', t('Shortcuts')))
  for (const [keys, what] of [
    ['V H R O D A L T N C F P S K E', t('Tools')],
    [t('Space + drag'), t('Pan')],
    [t('⌘ + scroll, pinch'), t('Zoom')],
    [t('Double-click'), t('Edit text')],
    [t('⌥ + drag, ⌘D'), t('Duplicate')],
    ['⌘C  ⌘V', t('Copy, paste')],
    ['⌘Z  ⇧⌘Z', t('Undo, redo')],
    ['[  ]', t('Send back, bring forward')],
    ['⌘G  ⇧⌘G', t('Group, ungroup')],
    ['⇧⌘L', t('Lock, unlock')],
    ['←  →', t('Next frame while presenting')],
    ['⌫', t('Delete')],
    ['⇧1', t('Zoom to fit')],
    ['Esc', t('Deselect, then close the canvas')]
  ]) {
    const row = el('div', 'cv__shortcut')
    row.append(el('kbd', 'kbd', keys), el('span', '', what))
    help.append(row)
  }
  return help
}

// More tools: the other tools, then the pieces, the dot vote and the model's help
export function moreToolsMenu(
  button,
  { tool, paletteOpen, voting, ai, onTool, onPieces, onDots, onThemes, onMindmap }
) {
  const items = TOOLS.filter(([id]) => !MAIN_TOOLS.has(id)).map(([id, label, key]) => ({
    label,
    hint: key,
    on: id === tool,
    className: 'cv-more__' + id,
    run: () => onTool(id)
  }))
  items.push({ separator: true })
  items.push({
    label: t('System design pieces'),
    checked: paletteOpen,
    className: 'cv-more__pieces',
    run: onPieces
  })
  items.push({
    label: t('Dot vote: {n} dots each', { n: DOTS }),
    checked: voting,
    className: 'cv-more__vote',
    run: onDots
  })
  if (ai) {
    items.push({ heading: t('With the model on this computer') })
    items.push({
      label: t('Group the sticky notes by theme'),
      className: 'cv-more__themes',
      run: onThemes
    })
    items.push({
      label: t('Mind map of this call’s transcript'),
      className: 'cv-more__mindmap',
      run: onMindmap
    })
  }
  showMenu(button, items, { above: true })
}

// The More tools slot: the tool in use when it is one of More's, else More's own dots
export function paintMoreTools(moreTools, moreIcon, tool) {
  const inMore = !MAIN_TOOLS.has(tool) && TOOLS.find(([id]) => id === tool)
  moreIcon.replaceChildren(iconSvg(inMore ? ICONS[inMore[0]] : ICONS.dots))
  moreTools.classList.toggle('is-on', !!inMore)
  const label = inMore
    ? t('More tools: {tool}', { tool: inMore[1] + ' (' + inMore[2] + ')' })
    : t('More tools')
  moreTools.setAttribute('aria-label', label)
  moreTools.title = label
}

// Share the board: Follow me and Present for an editor, then the exports (Markdown only for a
// board with lanes) and the room's library
export function shareMenu(
  button,
  {
    readOnly,
    leading,
    presenting,
    hasLanes,
    canSave,
    onFollow,
    onPresent,
    onPng,
    onSvg,
    onPdf,
    onMarkdown,
    onSave
  }
) {
  const items = []
  if (!readOnly) {
    items.push({
      label: t('Follow me'),
      checked: leading,
      className: 'cv-share__follow',
      ariaLabel: t('Follow me: others’ views follow yours unless they look away'),
      run: onFollow
    })
    items.push({
      label: t('Present'),
      checked: presenting,
      className: 'cv-share__present',
      ariaLabel: t('Present the board’s frames one by one'),
      run: onPresent
    })
    items.push({ heading: t('Export') })
  }
  items.push({ label: t('Image (PNG)'), className: 'cv-share__png', run: onPng })
  items.push({ label: t('Vector (SVG)'), className: 'cv-share__svg', run: onSvg })
  items.push({ label: t('Document (PDF)'), className: 'cv-share__pdf', run: onPdf })
  if (hasLanes()) {
    items.push({
      label: t('Kanban as Markdown'),
      className: 'cv-share__markdown',
      run: onMarkdown
    })
  }
  if (canSave()) {
    items.push({ separator: true })
    items.push({
      label: t('Save to the room’s library…'),
      className: 'cv-share__library',
      run: onSave
    })
  }
  showMenu(button, items, { align: 'end' })
}

// Zooming in and out, fitting, 100%, and for an editor snapping to the grid (yours, this device)
// and the board's lock (for everyone); look() says you moved the view yourself
export function zoomMenu(
  button,
  { readOnly, snap, locked, lockedOut, lockNote, look, zoomBy, zoomTo, fit, onSnap, onLock }
) {
  const items = [
    { label: t('Zoom in'), hint: '⌘+', run: () => (look(), zoomBy(1.2)) },
    { label: t('Zoom out'), hint: '⌘−', run: () => (look(), zoomBy(1 / 1.2)) },
    { label: t('Zoom to fit'), hint: '⇧1', run: () => (look(), fit()) },
    { label: t('Back to 100%'), run: () => (look(), zoomTo(1)) }
  ]
  if (!readOnly) {
    items.push({ separator: true })
    items.push({
      label: t('Snap to the grid'),
      checked: snap,
      className: 'cv-zoom__snap',
      run: onSnap
    })
    items.push({
      label: t('Lock the board for everyone'),
      checked: locked(),
      className: 'cv-zoom__lock',
      disabled: lockedOut() ? lockNote() : null,
      run: onLock
    })
    if (locked()) items.push({ note: lockNote() })
  }
  showMenu(button, items, { above: true, align: 'end' })
}

// The interview's timer, kept with the board like its elements: it runs on this device's clock,
// from when its change was made here or reached it
export function paintTimer(timer, { live, elements, me, readOnly, lockedOut, batch }) {
  const data = live(TIMER)
  if (readOnly && !data) {
    timer.hidden = true
    return
  }
  timer.hidden = false
  const ms = timerValue(data)
  const running = !!data?.running
  const text = clockOf(ms)
  const key = JSON.stringify([text, running, lockedOut()])
  if (timer.dataset.key === key) return
  timer.dataset.key = key
  timer.replaceChildren()
  timer.classList.toggle('is-running', running)
  timer.append(el('span', 'cv__timer-label', t('Timer')), el('span', 'cv__timer-time mono', text))
  if (readOnly || lockedOut()) return
  const play = iconButton(
    'timer-play',
    running ? t('Pause') : t('Start'),
    running ? ICONS.pause : ICONS.play
  )
  play.addEventListener('click', () => {
    const elapsedMs = timerValue(live(TIMER))
    batch((set) => set(TIMER, { type: 'timer', running: !running, elapsedMs }))
  })
  const reset = iconButton('timer-reset', t('Reset'), ICONS.reset)
  reset.addEventListener('click', () => {
    batch((set) => set(TIMER, { type: 'timer', running: false, elapsedMs: 0 }))
  })
  timer.append(play, reset)

  function timerValue(data) {
    if (!data) return 0
    const base = data.elapsedMs || 0
    if (!data.running) return base
    const element = elements.get(TIMER)
    const since = element?.by === me.key ? element.at : (element?.localAt ?? Date.now())
    return base + Math.max(0, Date.now() - since)
  }
}

export function clockOf(ms) {
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  return String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
}
