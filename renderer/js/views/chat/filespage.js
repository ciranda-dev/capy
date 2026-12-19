// A room's Files as a page, for work on many files at once: "Open as a page" in the panel's head swaps the
// messages and the panel for it. Folders on one side, the open folder's folders and files in a table on the other,
// with checkboxes (a click on a row ticks it, Shift a range, Cmd/Ctrl+A all) and a selection bar at the bottom.
// The same state, rows and actions as the panel (filesstate.js): nothing exists only here.
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { ring } from '../../ui/ring.js'
import { h, iconButton, personAvatar } from './dom.js'
import { showMenu } from './popups.js'
import { shortWhen } from './format.js'
import * as files from './filesstate.js'
import { attempt, each, listOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'
import * as fileRows from './filesrows.js'
import * as fileDialogs from './filesdialogs.js'
import * as fileActions from './filesactions.js'

let ui = null
let room = null
let folder = '' // the folder the table shows ('' for the top)
let query = ''
let selected = new Set()
let anchor = null // the row a Shift range starts from
let late = false // the worker has not answered with this room's Files in time
let lateTimer = null

// callbacks: { back() }, back to the room (the panel stays open)
export function mountFilesPage(element, { back }) {
  files.mountFilesState()
  const backButton = h(
    'button',
    { type: 'button', class: 'btn btn--quiet files-page__back' },
    icon('chevronLeft'),
    t('Back to the room')
  )
  backButton.firstChild.classList.add('icon--dir')
  const crumbs = h('nav', { class: 'crumbs', 'aria-label': t('Folder') })
  const input = h('input', {
    class: 'input__control',
    type: 'search',
    maxlength: String(TEXT.filter.max), // A filter, never sent: a plain cap
    placeholder: t('Find in Files'),
    'aria-label': t('Find in Files')
  })
  // The standard's search field, a wrapper with the magnifier
  const glass = icon('search')
  glass.classList.add('input__icon')
  const find = h('label', { class: 'input input--search files-page__find' }, glass, input)
  const add = h(
    'button',
    { type: 'button', class: 'btn files-page__add', 'aria-haspopup': 'menu' },
    icon('plus'),
    t('Add'),
    icon('chevronDown')
  )
  const folders = h('ul', { class: 'folders ftree', role: 'tree', 'aria-label': t('Folders') })
  const table = h('div', { class: 'ftable' })
  const selbar = h('div', { class: 'selbar', hidden: true, role: 'toolbar' })
  // The note, and in its place for a while what a removal freed or a file already here
  // (filesstate.noteOf): both in one cell, so the line never moves anything
  const hint = h(
    'span',
    { class: 'files-panel__hint' },
    t(
      'A file arrives only while you and someone who has it are both online. Nothing downloads until you ask for it.'
    )
  )
  const said = h('span', { class: 'files-panel__said', role: 'status', 'aria-live': 'polite' })
  element.classList.add('files-page')
  element.replaceChildren(
    h('div', { class: 'files-page__bar' }, backButton, crumbs, find, add),
    h(
      'div',
      { class: 'files-page__body' },
      folders,
      h('div', { class: 'ftable-wrap' }, table, selbar)
    ),
    h('p', { class: 'files-page__note' }, hint, said)
  )
  backButton.addEventListener('click', safely(back))
  add.addEventListener(
    'click',
    safely(() => showMenu(add, fileActions.addItems(folder), { align: 'end' }))
  )
  input.addEventListener(
    'input',
    safely(() => {
      query = input.value.trim().toLowerCase()
      draw()
    })
  )
  element.addEventListener(
    'keydown',
    safely((event) => {
      if (event.target.closest('input')) {
        if (event.key === 'Escape') input.blur()
        return
      }
      if (event.key === 'Escape' && !document.querySelector('.menu')) {
        if (selected.size) {
          selected.clear()
          draw()
        } else back()
      }
      if (event.key === 'a' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        for (const node of shown()) selected.add(node.id)
        draw()
      }
    })
  )
  ui = { element, crumbs, input, folders, table, selbar, hint, said }
  files.subscribe(() => {
    if (!ui.element.hidden) draw()
  })
  moves(element)
}

// Asks the worker for the room's Files, and says so if nothing comes
function load() {
  clearTimeout(lateTimer)
  late = false
  files.ask()
  lateTimer = files.whenLate(() => {
    late = true
    draw()
  })
}

export function showFilesPage(next, at = '') {
  try {
    room = next
    files.setRoom(next)
    folder = textOf(at, 300)
    selected = new Set()
    anchor = null
    draw()
    load()
  } catch (err) {
    report(err)
  }
}

export function renderFilesPage(next) {
  if (next !== room) return
  draw()
}

function data() {
  return files.readData(room?.id)
}

// The rows the table shows: the open folder's folders and files, or every file that matches
function shown() {
  const tree = data()?.tree
  if (!tree) return []
  if (query) {
    const all = []
    const says = (node) => textOf(node?.shownAs).toLowerCase().includes(query)
    const walk = (one) => {
      for (const child of listOf(one.folders)) {
        if (says(child)) all.push(child)
        walk(child)
      }
      for (const file of listOf(one.files)) if (says(file)) all.push(file)
    }
    walk(tree)
    return all
  }
  const here = folder ? fileRows.findIn(tree, folder) : tree
  if (!here) {
    folder = ''
    return [...listOf(tree.folders), ...listOf(tree.files)]
  }
  return [...listOf(here.folders), ...listOf(here.files)]
}

// Whatever a peer's records hold, the page shows something: its table, or a line saying a part
// couldn't be shown
function draw() {
  // a drag of rows holds the page as it is: a row drawn again under it would end the drag
  if (dragging) {
    later = true
    return
  }
  try {
    drawNow()
  } catch (err) {
    report(err)
    attempt(() => ui.table.replaceChildren(brokenItem('div', 'ftable__empty')))
  }
}

function drawNow() {
  if (!ui || !room) return
  const info = data()
  const tree = info?.tree
  if (!tree) {
    // what came can't be read, or nothing came in time
    if (info?.broken) ui.table.replaceChildren(brokenItem('div', 'ftable__empty'))
    else if (late && !info) {
      ui.table.replaceChildren(
        files.failedBox(() => {
          load()
          draw()
        })
      )
    }
    return
  }
  if (folder && !fileRows.findIn(tree, folder)) folder = ''
  const rows = shown()
  for (const id of [...selected]) if (!rows.some((node) => node.id === id)) selected.delete(id)
  drawCrumbs(tree)
  drawFolders(tree)
  drawTable(rows)
  drawSelbar(rows)
  drawNote()
}

// The note, or what happened in its place (filesstate.noteOf): a file already here has a link
function drawNote() {
  const line = files.noteOf(room.id)
  ui.hint.style.visibility = line ? 'hidden' : ''
  if (!line) return ui.said.replaceChildren()
  const parts = [line.text]
  if (line.show) {
    const go = h('button', { type: 'button', class: 'files-panel__show' }, t('Show it'))
    go.addEventListener(
      'click',
      safely(() => {
        const tree = data()?.tree
        const at = fileActions.parentOf(tree, line.show)
        if (at === null) return
        open(at)
        selected.add(line.show)
        draw()
      })
    )
    parts.push(' ', go)
  }
  ui.said.replaceChildren(...parts)
}

function drawCrumbs(tree) {
  const trail = folder ? [...(fileRows.pathTo(tree, folder) || [])] : []
  const top = h(
    'button',
    { type: 'button', class: !folder ? 'is-here' : '', dataset: { drop: '' } },
    t('Files')
  )
  top.addEventListener(
    'click',
    safely(() => open(''))
  )
  const parts = [top]
  for (const node of trail) {
    const arrow = icon('chevronRight')
    arrow.classList.add('icon--dir')
    const button = h(
      'button',
      { type: 'button', class: node.id === folder ? 'is-here' : '', dataset: { drop: node.id } },
      node.shownAs
    )
    button.addEventListener(
      'click',
      safely(() => open(node.id))
    )
    parts.push(arrow, button)
  }
  ui.crumbs.replaceChildren(...parts)
}

function open(id) {
  folder = id
  query = ''
  ui.input.value = ''
  selected.clear()
  anchor = null
  draw()
}

function drawFolders(tree) {
  const trail = new Set((fileRows.pathTo(tree, folder) || []).map((node) => node.id))
  const row = (node, depth) => {
    const here = (node ? node.id : '') === folder
    const opened = !node || trail.has(node.id) || here
    const chev = h('span', { class: 'frow__chev' }, icon('chevronRight'))
    const element = h(
      'div',
      {
        class: ['frow', 'frow--folder', opened && 'frow--open', here && 'is-selected']
          .filter(Boolean)
          .join(' '),
        tabindex: '0',
        dataset: { id: node ? node.id : '', drop: node ? node.id : '' }
      },
      chev,
      h('span', { class: 'frow__folder' }, icon(opened ? 'folderOpen' : 'folder')),
      h(
        'span',
        { class: 'frow__text' },
        h('span', { class: 'frow__name' }, node ? node.shownAs : t('All files'))
      )
    )
    element.style.setProperty('--depth', depth)
    element.addEventListener(
      'click',
      safely(() => open(node ? node.id : ''))
    )
    element.addEventListener(
      'keydown',
      safely((event) => {
        if (event.key === 'Enter') open(node ? node.id : '')
      })
    )
    const li = h('li', { role: 'treeitem' }, element)
    const children = listOf((node || tree).folders)
    if (opened && children.length) {
      // a folder that can't be drawn costs only itself and what is in it
      li.append(
        h(
          'ul',
          { role: 'group' },
          ...each(
            children,
            (child) => row(child, depth + 1),
            () => brokenItem('li', 'frow')
          )
        )
      )
    }
    return li
  }
  ui.folders.replaceChildren(row(null, 0))
}

function drawTable(rows) {
  const info = data()
  const head = h(
    'tr',
    {},
    h('th', { class: 'c-check' }),
    h('th', { class: 'c-name' }, t('Name')),
    h('th', { class: 'c-state' }, t('Status')),
    h('th', { class: 'c-size' }, t('Size')),
    h('th', { class: 'c-who' }, t('Added by')),
    h('th', { class: 'c-when' }, t('When')),
    h('th', { class: 'c-ver' }, t('Version')),
    h('th', { class: 'c-side' })
  )
  // a row that can't be drawn is a line saying so, in its place
  const body = each(
    rows,
    (node, i) => (node.kind === 'folder' ? folderTr(node, i, info) : fileTr(node, i, info)),
    () => h('tr', {}, h('td', { colspan: '8' }, brokenItem('div', 'frow')))
  )
  const table = h('table', {}, h('thead', {}, head), h('tbody', {}, ...body))
  if (rows.length === 0) {
    ui.table.replaceChildren(
      table,
      h('p', { class: 'ftable__empty' }, query ? t('Nothing matches') : t('Nothing yet'))
    )
  } else ui.table.replaceChildren(table)
}

function check(node) {
  const on = selected.has(node.id)
  const box = h(
    'span',
    { class: 'check', role: 'checkbox', 'aria-checked': String(on) },
    on ? icon('check') : null
  )
  return h('td', { class: 'c-check' }, box)
}

function who(key) {
  return h(
    'span',
    { class: 'ftable__who' },
    personAvatar({ key, name: fileRows.nameFor(key), size: 20, ...fileRows.lookOf(key) }),
    fileRows.nameFor(key)
  )
}

function tick(node, index, event) {
  const rows = shown()
  if (event.shiftKey && anchor !== null) {
    const [from, to] = [Math.min(anchor, index), Math.max(anchor, index)]
    for (let i = from; i <= to; i++) if (rows[i]) selected.add(rows[i].id)
  } else if (selected.has(node.id)) selected.delete(node.id)
  else selected.add(node.id)
  anchor = index
  draw()
}

function folderTr(node, index, info) {
  const more = iconButton('more', t('More'), {
    class: 'btn btn--sm btn--icon btn--quiet frow__more',
    'aria-haspopup': 'menu'
  })
  const down = ring({ state: 'available', label: t('Download the folder') })
  down.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      files.send('download-room-file', { id: node.id })
    })
  )
  const tr = h(
    'tr',
    {
      class: selected.has(node.id) ? 'is-selected' : '',
      draggable: 'true', // moved by a drag, with the rows ticked
      dataset: { id: node.id, kind: 'folder', drop: node.id }
    },
    check(node),
    h(
      'td',
      { class: 'c-name' },
      h(
        'span',
        { class: 'cell' },
        h('span', { class: 'frow__folder' }, icon('folder')),
        h('span', { class: 'frow__name' }, node.shownAs)
      )
    ),
    h('td', { class: 'c-state' }, fileRows.countText(node.count)),
    h('td', { class: 'c-size num' }, files.bytesText(node.size)),
    h('td', { class: 'c-who' }, who(node.by)),
    h('td', { class: 'c-when' }, shortWhen(node.at)),
    h('td', { class: 'c-ver' }),
    h('td', { class: 'c-side' }, h('span', { class: 'frow__side' }, down, more))
  )
  tr.addEventListener(
    'click',
    safely((event) => {
      if (event.target.closest('.frow__side')) return
      tick(node, index, event)
    })
  )
  tr.addEventListener(
    'dblclick',
    safely(() => open(node.id))
  )
  more.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      fileActions.openMenu(tr, more, fileActions.folderItems(node, info, { rename: renameDialog }))
    })
  )
  return tr
}

function fileTr(node, index, info) {
  const { button, state, transfer, holder } = fileActions.fileRing(node, info)
  const [status, kind] = fileRows.statusOf(node, state, transfer, holder)
  const more = iconButton('more', t('More'), {
    class: 'btn btn--sm btn--icon btn--quiet frow__more',
    'aria-haspopup': 'menu'
  })
  const tr = h(
    'tr',
    {
      class: selected.has(node.id) ? 'is-selected' : '',
      draggable: 'true',
      dataset: { id: node.id, kind: 'file', state }
    },
    check(node),
    h(
      'td',
      { class: 'c-name' },
      h(
        'span',
        { class: 'cell' },
        fileRows.fileBadge(node.name, node.type),
        h('span', { class: 'frow__name' }, node.shownAs)
      )
    ),
    h('td', { class: 'c-state ' + kind }, status),
    h('td', { class: 'c-size num' }, files.bytesText(node.size)),
    h('td', { class: 'c-who' }, who(node.by)),
    h('td', { class: 'c-when' }, shortWhen(node.at)),
    h('td', { class: 'c-ver mono' }, node.versions > 1 ? 'v' + node.versions : ''),
    h('td', { class: 'c-side' }, h('span', { class: 'frow__side' }, button, more))
  )
  tr.addEventListener(
    'click',
    safely((event) => {
      if (event.target.closest('.frow__side')) return
      tick(node, index, event)
    })
  )
  tr.addEventListener(
    'dblclick',
    safely(() => fileActions.act(node, state))
  )
  more.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      fileActions.openMenu(
        tr,
        more,
        fileActions.fileItems(node, state, info, { rename: renameDialog })
      )
    })
  )
  return tr
}

// The page renames in the panel's way, but in a small dialog: its rows are a table's
function renameDialog(id) {
  const node = fileRows.findIn(data()?.tree, id)
  if (node) fileDialogs.renameInDialog(node)
}

function drawSelbar(rows) {
  if (selected.size === 0) {
    ui.selbar.hidden = true
    return
  }
  const info = data()
  const nodes = rows.filter((node) => selected.has(node.id))
  const download = h(
    'button',
    { type: 'button', class: 'btn btn--sm' },
    icon('download'),
    t('Download')
  )
  download.addEventListener(
    'click',
    safely(() => {
      for (const node of nodes) files.send('download-room-file', { id: node.id })
    })
  )
  const move = h('button', { type: 'button', class: 'btn btn--quiet btn--sm' }, t('Move to…'))
  move.addEventListener(
    'click',
    safely(() => fileActions.moveMenu(move, nodes))
  )
  const clear = iconButton('x', t('Clear the selection'), {
    class: 'btn btn--sm btn--icon btn--quiet'
  })
  clear.addEventListener(
    'click',
    safely(() => {
      selected.clear()
      draw()
    })
  )
  const parts = [
    h('span', { class: 'selbar__n' }, t('{count} selected', { count: selected.size })),
    download,
    move
  ]
  if (nodes.every((node) => fileRows.mayRemove(node, info))) {
    const remove = h(
      'button',
      { type: 'button', class: 'btn btn--danger btn--sm' },
      t('Remove from Files')
    )
    remove.addEventListener(
      'click',
      safely(() => fileDialogs.removeFromFiles(nodes))
    )
    parts.push(remove)
  }
  parts.push(clear)
  ui.selbar.replaceChildren(...parts)
  ui.selbar.hidden = false
}

// Moving rows by dragging them, as Finder and Drive do: the row dragged (and the others ticked with it) onto a
// folder of the table, a folder at the side ("All files" is the top) or a crumb of the path, to go up. The move is
// the signed move record "Move to…" sends; a folder never goes into itself or a folder inside it. The target
// lights (an inset ring, nothing that takes room); Escape or a drop elsewhere cancels it
let dragging = null // the ids of the rows going, while a drag of rows is on
let later = false // the page changed meanwhile: drawn once the drag is over
let lit = null

function dragOver() {
  dragging = null
  light(null)
  for (const row of ui.table.querySelectorAll('.is-dragged')) row.classList.remove('is-dragged')
  if (later) {
    later = false
    draw()
  }
}

function moves(element) {
  element.addEventListener('dragstart', (event) => {
    const tr = event.target instanceof window.Element ? event.target.closest('tr[data-id]') : null
    if (!tr || !room) return
    const id = tr.dataset.id
    dragging = selected.has(id)
      ? shown()
          .filter((node) => selected.has(node.id))
          .map((node) => node.id)
      : [id]
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(fileActions.MOVE_TYPE, JSON.stringify(dragging))
    fileActions.dragImage(event, dragging, data()?.tree)
    for (const row of ui.table.querySelectorAll('tr[data-id]')) {
      if (dragging.includes(row.dataset.id)) row.classList.add('is-dragged')
    }
  })
  element.addEventListener('dragend', dragOver)
  element.addEventListener('dragover', (event) => {
    if (!dragging) return
    const target = moveTarget(event)
    light(target?.element || null)
    if (!target) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  })
  element.addEventListener('dragleave', (event) => {
    if (dragging && !element.contains(event.relatedTarget)) light(null)
  })
  element.addEventListener('drop', (event) => {
    if (!dragging) return
    event.preventDefault()
    const target = moveTarget(event)
    if (target) {
      fileActions.moveTo(dragging, target.id)
      selected.clear()
    }
    dragOver()
  })
}

// Where the rows would go: { id: the folder ('' for the top), element: what lights }, or null
function moveTarget(event) {
  const over = event.target instanceof window.Element ? event.target : null
  const place = over?.closest('[data-drop]')
  if (!place || place.dataset.kind === 'file') return null
  const id = place.dataset.drop
  return fileActions.canMoveTo(data()?.tree, dragging, id) ? { id, element: place } : null
}

function light(element) {
  if (lit === element) return
  lit?.classList.remove('is-drop')
  lit = element
  lit?.classList.add('is-drop')
}
