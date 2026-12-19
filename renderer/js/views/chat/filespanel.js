// A room's Files, the panel at the side like Members, Tasks and Decisions: the tree of folders and
// files, each with its ring, moved through with the keyboard (a roving tabindex).
import { t, rtl } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
// still loaded here, so every module loads in the order it did
import '../../ui/ring.js'
import { h, iconButton } from './dom.js'
import { showMenu } from './popups.js'
// still loaded here, so every module loads in the order it did
import './format.js'
import * as files from './filesstate.js'
// still loaded here, so every module loads in the order it did
import './incoming.js'
import { attempt, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'
import { limitWrap } from '../../ui/limit.js'
import * as fileRows from './filesrows.js'
import * as fileDialogs from './filesdialogs.js'
import * as fileActions from './filesactions.js'
import { rowsOf } from './filestree.js'
import { dropTargets, heldByDrag, moves } from './filesdrag.js'

export let ui = null
export let room = null
export let query = ''
export let focused = '' // the row in focus (and in the Tab order): an upload goes into it if a folder
export let renaming = null // the id whose name is being changed in place
let late = false // the worker has not answered with this room's Files in time
let lateTimer = null

// callbacks: { close(), openPage(folderId) }
export function mountFilesPanel(element, { close, openPage }) {
  files.mountFilesState()
  const title = h('h2', { class: 'files-panel__title' }, t('Files'))
  const count = h('span', { class: 'files-panel__count' })
  const add = iconButton('plus', t('Add to Files'), { 'aria-haspopup': 'menu' })
  const page = iconButton('expand', t('Open as a page'))
  const closeButton = iconButton('x', t('Close Files'))
  const input = h('input', {
    class: 'input__control',
    type: 'search',
    maxlength: String(TEXT.filter.max), // a filter, never sent: a plain cap
    placeholder: t('Find in Files'),
    'aria-label': t('Find in Files')
  })
  const glass = icon('search')
  glass.classList.add('input__icon')
  const find = h('label', { class: 'input input--search files-panel__find' }, glass, input)
  // where the next upload goes, never a guess; the top is always a crumb to click
  const dest = h('nav', { class: 'files-dest', 'aria-label': t('Where an upload goes') })
  const tree = h('ul', { class: 'ftree', role: 'tree', 'aria-label': t('Files') })
  const empty = h('div', { class: 'files-empty', hidden: true })
  // files someone removed from Files that are still on this computer, to free here
  const kept = h('section', {
    class: 'files-kept',
    hidden: true,
    'aria-label': t('Removed from Files')
  })
  // the note, and in its place for a while what a removal freed or a file already here: both
  // in one cell, so the line never moves anything
  const hint = h(
    'span',
    { class: 'files-panel__hint' },
    t(
      'A file arrives only while you and someone who has it are both online. Nothing downloads until you ask for it.'
    )
  )
  const said = h('span', { class: 'files-panel__said', role: 'status', 'aria-live': 'polite' })
  const note = h('p', { class: 'files-panel__note' }, hint, said)
  const drop = h(
    'div',
    { class: 'files-drop', hidden: true },
    h(
      'div',
      { class: 'files-drop__card' },
      icon('upload'),
      h('strong', {}, t('Add to Files')),
      h('span', { class: 'files-drop__where' })
    )
  )
  element.classList.add('files-panel')
  element.replaceChildren(
    h('div', { class: 'files-panel__head' }, title, count, add, page, closeButton),
    find,
    dest,
    tree,
    empty,
    kept,
    note,
    drop
  )
  closeButton.addEventListener('click', safely(close))
  page.addEventListener(
    'click',
    safely(() => openPage(targetFolder()))
  )
  add.addEventListener(
    'click',
    safely(() => showMenu(add, fileActions.addItems(targetFolder()), { align: 'end' }))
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
      // Escape lets go of the selection first (uploads then go to the top), then closes
      if (event.key === 'Escape' && !renaming && !document.querySelector('.menu')) {
        if (focused && event.target !== input) unselect()
        else close()
      }
      if (event.key === 'f' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        input.focus()
      }
    })
  )
  tree.addEventListener('keydown', safely(onTreeKey))
  // a click where there is no row lets go of the selection: what is added then goes to the top
  element.addEventListener(
    'click',
    safely((event) => {
      if (event.target === element || event.target === tree) unselect()
    })
  )
  dropTargets(element, drop)
  moves(element)
  ui = { element, count, find, dest, input, tree, empty, kept, drop, said, hint }
  files.subscribe(() => {
    if (!ui.element.hidden) draw()
  })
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

// The panel is on screen for a room: ask the worker for its Files
export function showFilesPanel(next) {
  try {
    room = next
    files.setRoom(next)
    draw()
    load()
  } catch (err) {
    report(err)
  }
}

// Another room opened, or its people changed (a name, a photo)
export function renderFilesPanel(next) {
  try {
    if (next !== room) {
      query = ''
      focused = ''
      renaming = null
      if (ui) ui.input.value = ''
    }
    room = next
    files.setRoom(next)
    draw()
  } catch (err) {
    report(err)
  }
}

export function forgetFilesPanel(roomId) {
  attempt(() => files.forgetFiles(roomId))
}

export function resetFilesPanel() {
  clearTimeout(lateTimer)
  late = false
  files.resetFilesState()
  query = ''
  focused = ''
  renaming = null
}

// ---- drawing

// Whatever a peer's records hold, the panel shows something: its rows, or a line saying a part
// couldn't be shown
export function draw() {
  if (heldByDrag()) return
  try {
    drawNow()
  } catch (err) {
    report(err)
    attempt(() => {
      ui.tree.hidden = false
      ui.empty.hidden = true
      ui.tree.replaceChildren(brokenItem('li', 'frow'))
    })
  }
}

function drawNow() {
  if (!ui || !room) return
  const data = files.readData(room.id)
  const tree = data?.tree
  const uploading = files.uploads.has(room.id)
  const empty = !!tree && tree.count === 0 && tree.folders.length === 0 && !uploading
  ui.count.textContent = !tree
    ? ''
    : tree.count === 0
      ? t('Nothing yet')
      : fileRows.countText(tree.count) + ' · ' + files.bytesText(tree.size)
  ui.find.hidden = !tree || empty
  ui.dest.hidden = !tree || empty
  ui.empty.hidden = !empty
  ui.tree.hidden = empty
  if (empty) drawEmpty()
  drawKept(data?.kept || [])
  drawNote()
  if (tree && !empty) drawDest(tree)
  if (!tree) {
    // what came can't be read, or nothing came in time: say so, with a way to ask again
    const failed = !!data?.broken || (late && !data)
    ui.empty.hidden = !failed
    ui.tree.hidden = failed
    if (failed) {
      ui.empty.replaceChildren(
        data?.broken
          ? brokenItem('div', 'files-empty__broken')
          : files.failedBox(() => {
              load()
              draw()
            })
      )
    }
    ui.tree.replaceChildren()
    return
  }
  const hadFocus = ui.tree.contains(document.activeElement)
  ui.tree.replaceChildren(...rowsOf(tree, '', 0, data))
  roving(hadFocus)
}

// "Add to: Files › Reports": where an upload, a drop or a new folder goes; a crumb takes rows
// dropped on it, to move them up
function drawDest(tree) {
  const target = targetFolder()
  const trail = target ? fileRows.pathTo(tree, target) || [] : []
  const crumb = (id, label) => {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'files-dest__crumb' + (id === target ? ' is-here' : ''),
        dataset: { drop: id }
      },
      label
    )
    button.addEventListener(
      'click',
      safely(() => (id ? focus(id) : unselect()))
    )
    return button
  }
  const parts = [h('span', { class: 'files-dest__label' }, t('Add to:')), crumb('', t('Files'))]
  for (const node of trail) {
    const arrow = icon('chevronRight')
    arrow.classList.add('icon--dir')
    parts.push(arrow, crumb(node.id, textOf(node.shownAs, 200)))
  }
  ui.dest.replaceChildren(...parts)
}

// The note, or what happened in its place: a file already here has a link
function drawNote() {
  const line = files.noteOf(room.id)
  ui.hint.style.visibility = line ? 'hidden' : ''
  if (!line) return ui.said.replaceChildren()
  const parts = [line.text]
  if (line.show) {
    const go = h('button', { type: 'button', class: 'files-panel__show' }, t('Show it'))
    go.addEventListener(
      'click',
      safely(() => reveal(line.show))
    )
    parts.push(' ', go)
  }
  ui.said.replaceChildren(...parts)
}

// A file of the tree on screen: its folders open, its row selected and in view
function reveal(id) {
  const trail = fileRows.pathTo(files.readData(room.id)?.tree, id)
  if (!trail) return
  const closed = closedSet()
  for (const folder of trail) closed.delete(folder.id)
  try {
    window.localStorage.setItem(closedKey(), JSON.stringify([...closed]))
  } catch {}
  query = ''
  ui.input.value = ''
  draw()
  focus(id)
  rows()
    .find((row) => row.dataset.id === id)
    ?.scrollIntoView({ block: 'nearest' })
}

// Nothing selected: an upload goes to the top of Files. The rows keep their places
function unselect() {
  focused = ''
  for (const row of rows()) row.classList.remove('is-selected')
  draw()
}

// Removed from Files for everyone, still on this computer: who removed it can't reach this copy
// (nobody can delete what is on someone else's computer), so this person frees it here
function drawKept(kept) {
  ui.kept.hidden = kept.length === 0
  ui.kept.replaceChildren(
    h('h3', { class: 'files-kept__title' }, t('Removed from Files · still on this computer')),
    ...kept.map((file) => {
      const free = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Free up space'))
      free.addEventListener(
        'click',
        safely(() => {
          free.disabled = true
          files.send('remove-room-file-here', { id: file.id })
        })
      )
      return h(
        'div',
        { class: 'files-kept__row' },
        h('span', { class: 'files-kept__name', dir: 'auto' }, file.name),
        h('span', { class: 'files-kept__size' }, files.bytesText(file.size)),
        free
      )
    })
  )
}

function drawEmpty() {
  const one = h('button', { type: 'button', class: 'btn' }, icon('upload'), t('Upload files'))
  const folder = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Upload a folder'))
  one.addEventListener(
    'click',
    safely(() => files.upload(''))
  )
  folder.addEventListener(
    'click',
    safely(() => files.upload('', { folder: true }))
  )
  ui.empty.replaceChildren(
    h('span', { class: 'files-empty__mark' }, icon('folder')),
    h('strong', {}, t('This project’s files, in one place')),
    h(
      'p',
      {},
      t(
        'Anyone in the room can add files here. A file arrives only while you and the person who has it are both online.'
      )
    ),
    h('div', { class: 'actions files-empty__actions' }, one, folder)
  )
}

function closedKey() {
  return files.closedKey(room.id)
}

function closedSet() {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(closedKey()) || '[]'))
  } catch {
    return new Set()
  }
}

function setOpen(id, open) {
  const closed = closedSet()
  if (open) closed.delete(id)
  else closed.add(id)
  try {
    window.localStorage.setItem(closedKey(), JSON.stringify([...closed]))
  } catch {}
  draw()
}

export function isOpen(id) {
  return !!query || !closedSet().has(id)
}

// A folder opened or closed, which takes the focus
export function toggle(id, open) {
  focused = id
  setOpen(id, open)
}

export function nameField(node) {
  if (renaming !== node.id) return h('span', { class: 'frow__name' }, node.shownAs)
  const input = h('input', {
    class: 'input input--sm frow__rename',
    value: node.name,
    'aria-label': t('Rename')
  })
  // a name is held as every device's apply takes it: its line floats under the row
  const { wrap, held } = limitWrap(input, TEXT.fileName)
  const finish = (commit) => {
    if (renaming !== node.id) return
    renaming = null
    const name = input.value.trim()
    if (commit && name && name !== node.name && held.ok()) {
      files.send('rename-room-file', { id: node.id, name })
    }
    draw()
  }
  input.addEventListener(
    'keydown',
    safely((event) => {
      event.stopPropagation()
      if (event.key === 'Enter' && !held.ok()) return
      if (event.key === 'Enter') finish(true)
      if (event.key === 'Escape') finish(false)
    })
  )
  input.addEventListener(
    'blur',
    safely(() => finish(true))
  )
  setTimeout(
    safely(() => {
      input.focus()
      input.select()
    }),
    0
  )
  return wrap
}

export function rename(id) {
  renaming = id
  draw()
}

// ---- the keyboard: one row in the Tab order, the arrows move it

export function rows() {
  return [...ui.tree.querySelectorAll('.frow[data-id]')]
}

function roving(hadFocus) {
  const all = rows()
  if (all.length === 0) return
  let current = all.find((row) => row.dataset.id === focused)
  if (!current) {
    current = all[0]
    focused = ''
  }
  current.tabIndex = 0
  if (hadFocus && !renaming) current.focus()
}

export function focus(id) {
  focused = id
  for (const row of rows()) {
    const on = row.dataset.id === id
    row.tabIndex = on ? 0 : -1
    row.classList.toggle('is-selected', on)
    if (on) row.focus()
  }
  const tree = files.readData(room?.id)?.tree
  if (tree) drawDest(tree) // where an upload goes now
}

function onTreeKey(event) {
  const row = event.target.closest?.('.frow[data-id]')
  if (!row || event.target !== row) return
  const all = rows()
  const at = all.indexOf(row)
  const id = row.dataset.id
  const folder = row.dataset.kind === 'folder'
  const data = files.readData(room.id)
  const node = fileRows.findIn(data?.tree, id)
  // right to left, the arrows that open and close trade places
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
  const back = rtl ? 'ArrowRight' : 'ArrowLeft'
  let handled = true
  if (event.key === 'ArrowDown') focus(all[Math.min(at + 1, all.length - 1)].dataset.id)
  else if (event.key === 'ArrowUp') focus(all[Math.max(at - 1, 0)].dataset.id)
  else if (event.key === 'Home') focus(all[0].dataset.id)
  else if (event.key === 'End') focus(all[all.length - 1].dataset.id)
  else if (event.key === forward && folder) {
    if (!isOpen(id)) toggle(id, true)
    else if (all[at + 1] && row.parentElement.contains(all[at + 1])) focus(all[at + 1].dataset.id)
  } else if (event.key === back) {
    if (folder && isOpen(id) && !query) toggle(id, false)
    else {
      const parent = row.closest('ul[role="group"]')?.parentElement?.querySelector('.frow')
      if (parent) focus(parent.dataset.id)
    }
  } else if (event.key === 'Enter') {
    if (folder) toggle(id, !isOpen(id))
    else if (node) fileActions.act(node, fileRows.fileState(node, data.transfers).state)
  } else if (event.key === 'F2') rename(id)
  else if ((event.key === 'Delete' || event.key === 'Backspace') && node) {
    if (fileRows.mayRemove(node, data)) fileDialogs.removeFromFiles([node])
  } else if (event.key === 'd' && (event.metaKey || event.ctrlKey)) {
    files.send('download-room-file', { id })
  } else handled = false
  if (handled) event.preventDefault()
}

// Where an upload, a drop or a new folder goes: the folder in focus (or the one the file in
// focus is in), else the top
export function targetFolder() {
  const tree = files.readData(room?.id)?.tree
  if (!tree || !focused) return ''
  const node = fileRows.findIn(tree, focused)
  if (!node) return ''
  if (node.kind === 'folder') return node.id
  const trail = fileRows.pathTo(tree, node.id)
  return trail?.length ? trail[trail.length - 1].id : ''
}

export function folderLabel(id) {
  if (!id) return t('At the top')
  const trail = fileRows.pathTo(files.readData(room.id)?.tree, id) || []
  return t('In {folder}', { folder: trail.map((one) => textOf(one?.shownAs, 200)).join(' / ') })
}
