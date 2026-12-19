// Dragging in a room's Files panel: files from the computer dropped on it (with the panel open, a
// drag over the room shows both targets, the chat's and this one), and rows moved onto a folder.
import { t } from '../../i18n.js'
import * as files from './filesstate.js'
import * as fileActions from './filesactions.js'
import { draw, folderLabel, renaming, room, rows, targetFolder, ui } from './filespanel.js'

export function dropTargets(element, overlay) {
  const carries = (event) => [...(event.dataTransfer?.types || [])].includes('Files')
  const chatDrop = () => document.querySelector('#pane-chat .chat-main > .drop')
  let original = null
  const hide = () => {
    overlay.hidden = true
    overlay.classList.remove('files-drop--on')
    const chat = chatDrop()
    if (chat && original !== null) {
      chat.classList.remove('drop--on', 'drop--both')
      chat.querySelector('.drop__title').textContent = original.title
      chat.querySelector('.drop__text').textContent = original.text
      chat.hidden = true
      original = null
    }
  }
  const show = (event) => {
    const over = event.target instanceof window.Element ? event.target : null
    const inPanel = !!over?.closest('.files-panel')
    const row = over?.closest('.frow--folder')
    const target = inPanel && row ? row.dataset.id : targetFolder()
    overlay.querySelector('.files-drop__where').textContent = folderLabel(target)
    overlay.hidden = false
    overlay.classList.toggle('files-drop--on', inPanel)
    const chat = chatDrop()
    if (chat) {
      if (original === null) {
        original = {
          title: chat.querySelector('.drop__title').textContent,
          text: chat.querySelector('.drop__text').textContent
        }
      }
      chat.hidden = false
      chat.classList.add('drop--both')
      chat.classList.toggle('drop--on', !inPanel)
      chat.querySelector('.drop__title').textContent = t('Send in the chat')
      chat.querySelector('.drop__text').textContent = t('As a message, with a note')
    }
  }
  document.addEventListener(
    'dragover',
    (event) => {
      if (!carries(event) || element.hidden || !room) return
      if (!event.target?.closest?.('#pane-chat .chat-body')) return hide()
      show(event)
    },
    true
  )
  document.addEventListener(
    'dragleave',
    (event) => {
      if (event.relatedTarget === null) hide() // out of the window
    },
    true
  )
  document.addEventListener('drop', () => setTimeout(hide, 0), true)
  document.addEventListener('dragend', hide, true)
  element.addEventListener('dragenter', (event) => {
    if (!carries(event) || !room) return
    event.preventDefault()
    event.stopPropagation()
  })
  element.addEventListener('dragover', (event) => {
    if (!carries(event) || !room) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
  })
  element.addEventListener('drop', (event) => {
    if (!carries(event) || !room) return
    event.preventDefault()
    event.stopPropagation()
    const row =
      event.target instanceof window.Element ? event.target.closest('.frow--folder') : null
    files.addPaths(row?.dataset.id || targetFolder(), event.dataTransfer.files)
    hide()
  })
}

// ---- moving rows by dragging them, as Finder and Drive do: a row onto a folder row, onto a crumb
// of "Add to:" (to go up) or onto the panel's empty space (the top, which lights its crumb)
let dragging = null // the ids of the rows going, while a drag of rows is on
let later = false // the tree changed meanwhile: drawn once the drag is over
let lit = null

function dragOver() {
  dragging = null
  light(null)
  if (later) {
    later = false
    draw()
  }
}

// A row drawn again under a drag would end it: the tree is drawn once the drag is over
export function heldByDrag() {
  if (dragging) later = true
  return !!dragging
}

export function moves(element) {
  element.addEventListener('dragstart', (event) => {
    const row =
      event.target instanceof window.Element ? event.target.closest('.frow[data-id]') : null
    if (!row || !room || renaming) return
    dragging = [row.dataset.id]
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(fileActions.MOVE_TYPE, JSON.stringify(dragging))
    fileActions.dragImage(event, dragging, files.readData(room.id)?.tree)
    row.classList.add('is-dragged')
  })
  element.addEventListener('dragend', () => {
    for (const row of rows()) row.classList.remove('is-dragged')
    dragOver()
  })
  element.addEventListener('dragover', (event) => {
    if (!dragging) return
    const target = moveTarget(event)
    light(target?.element || null)
    if (!target) return // not a place to drop: the pointer says so
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
  })
  element.addEventListener('dragleave', (event) => {
    if (dragging && !element.contains(event.relatedTarget)) light(null)
  })
  element.addEventListener('drop', (event) => {
    if (!dragging) return
    event.preventDefault()
    event.stopPropagation()
    const target = moveTarget(event)
    if (target) fileActions.moveTo(dragging, target.id)
    dragOver()
  })
}

// Where the rows would go: { id: the folder ('' for the top), element: what lights }, or null
function moveTarget(event) {
  const over = event.target instanceof window.Element ? event.target : null
  if (!over) return null
  const tree = files.readData(room?.id)?.tree
  const crumb = over.closest('[data-drop]')
  const row = over.closest('.frow[data-id]')
  let id = null
  let element = null
  if (crumb) {
    id = crumb.dataset.drop
    element = crumb
  } else if (row?.dataset.kind === 'folder') {
    id = row.dataset.id
    element = row
  } else if (over === ui.element || over === ui.tree) {
    id = ''
    element = ui.dest.querySelector('[data-drop=""]')
  }
  if (id === null || !fileActions.canMoveTo(tree, dragging, id)) return null
  return { id, element }
}

function light(element) {
  if (lit === element) return
  lit?.classList.remove('is-drop')
  lit = element
  lit?.classList.add('is-drop')
}
