// What a person does in a room's Files: the ring's action, the More menus, and moving rows by
// the menu or by dragging them, all sent to the worker over the bus.
import { t } from '../../i18n.js'
import { ring } from '../../ui/ring.js'
import { h, personAvatar } from './dom.js'
import { showMenu } from './popups.js'
import { attempt, listOf, safely, textOf } from '../../safe.js'
import { MAX_DEPTH, bytesText, readData, room, saved, send, upload } from './filesstate.js'
import {
  fileState,
  findIn,
  lookOf,
  mayRemove,
  nameFor,
  pathTo,
  pctOf,
  ringLabel
} from './filesrows.js'
import {
  newFolder,
  newVersion,
  removeFromFiles,
  saveFile,
  saveFolder,
  showVersions
} from './filesdialogs.js'

// What the ring (or Enter, or a double click) does in each state
export function act(file, state) {
  const version = file.id + '@' + file.version
  if (state === 'available') send('download-room-file', { id: file.id })
  if (state === 'downloading') send('control-download', { version, action: 'pause' })
  if (state === 'paused') send('control-download', { version, action: 'resume' })
  if (state === 'failed') {
    send('control-download', { version, action: 'cancel' })
    send('download-room-file', { id: file.id })
  }
  if (state === 'downloaded') saveFile(file)
}

// The ring of a file (ui/ring.js), wired to what it does
export function fileRing(file, data) {
  const { state, transfer } = fileState(file, data?.transfers)
  const holder = textOf(transfer?.from || file?.by, 300)
  const face =
    state === 'waiting'
      ? personAvatar({ key: holder, name: nameFor(holder), size: 20, ...lookOf(holder) })
      : null
  const button = ring({
    state,
    pct: pctOf(transfer),
    face,
    label: ringLabel(state, transfer, holder)
  })
  button.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      act(file, state)
    })
  )
  return { button, state, transfer, holder }
}

function removeHere(node) {
  send('remove-room-file-here', { id: node.id })
}

export function addItems(parent) {
  return [
    { label: t('Upload files…'), icon: 'upload', run: () => upload(parent) },
    { label: t('Upload a folder…'), icon: 'folder', run: () => upload(parent, { folder: true }) },
    { label: t('New folder'), icon: 'plus', run: () => newFolder(parent) }
  ]
}

// A file's More menu, in the design's order; what a person may not do is absent
export function fileItems(file, state, data, { rename }) {
  const version = file.id + '@' + file.version
  const items = []
  if (state === 'downloaded') {
    items.push({ label: t('Save…'), icon: 'download', run: () => saveFile(file) })
    if (saved.has(file.id)) {
      items.push({
        label: t('Show in folder'),
        icon: 'folder',
        run: () => window.bridge.showInFolder?.(saved.get(file.id))
      })
    }
  } else if (state === 'downloading' || state === 'paused') {
    items.push(
      state === 'paused'
        ? {
            label: t('Resume'),
            icon: 'play',
            run: () => send('control-download', { version, action: 'resume' })
          }
        : {
            label: t('Pause'),
            icon: 'pause',
            run: () => send('control-download', { version, action: 'pause' })
          },
      {
        label: t('Cancel download'),
        icon: 'x',
        run: () => send('control-download', { version, action: 'cancel' })
      }
    )
  } else if (state === 'waiting') {
    items.push({
      label: t('Cancel'),
      icon: 'x',
      run: () => send('control-download', { version, action: 'cancel' })
    })
  } else {
    items.push({
      label: t('Download'),
      icon: 'download',
      hint: bytesText(file.size),
      run: () => act(file, state)
    })
  }
  items.push(
    { separator: true },
    { label: t('Upload a new version…'), icon: 'upload', run: () => newVersion(file) },
    {
      label: t('Versions'),
      icon: 'clock',
      hint: String(file.versions),
      run: () => showVersions(file)
    },
    { separator: true },
    { label: t('Rename'), icon: 'edit', hint: 'F2', run: () => rename(file.id) },
    { label: t('Move to…'), icon: 'folder', run: (button) => moveMenu(button, [file]) }
  )
  // nobody can delete what is already on someone else's computer: removing says what it clears
  const removals = []
  if (state === 'downloaded') {
    removals.push({
      label: t('Remove from this device'),
      icon: 'trashAlt',
      run: () => removeHere(file)
    })
  }
  if (mayRemove(file, data)) {
    removals.push({
      label: t('Remove from Files'),
      icon: 'trash',
      danger: true,
      run: () => removeFromFiles([file])
    })
  }
  if (removals.length) items.push({ separator: true }, ...removals)
  return items
}

export function folderItems(folder, data, { rename }) {
  const items = [
    {
      label: t('Download the folder'),
      icon: 'download',
      run: () => send('download-room-file', { id: folder.id })
    },
    { label: t('Save the folder…'), icon: 'download', run: () => saveFolder(folder) },
    { separator: true },
    { label: t('New folder inside'), icon: 'plus', run: () => newFolder(folder.id) },
    { label: t('Upload here…'), icon: 'upload', run: () => upload(folder.id) },
    { separator: true },
    { label: t('Rename'), icon: 'edit', hint: 'F2', run: () => rename(folder.id) },
    { label: t('Move to…'), icon: 'folder', run: (button) => moveMenu(button, [folder]) },
    { separator: true },
    {
      label: t('Remove folder from this device'),
      icon: 'trashAlt',
      run: () => removeHere(folder)
    }
  ]
  if (mayRemove(folder, data)) {
    items.push({
      label: t('Remove from Files'),
      icon: 'trash',
      danger: true,
      run: () => removeFromFiles([folder])
    })
  }
  return items
}

// The folders to move to, in a menu (the keyboard's way; never into a moved folder itself)
export function moveMenu(anchor, nodes) {
  const tree = readData(room?.id)?.tree
  const moving = new Set(nodes.map((node) => node.id))
  const move = (parent) => {
    for (const node of nodes) send('move-room-file', { id: node.id, parent })
  }
  const items = [{ label: t('The top of Files'), icon: 'folder', run: () => move('') }]
  const walk = (folder, depth) => {
    if (!folder || depth > MAX_DEPTH) return
    for (const child of listOf(folder.folders)) {
      if (!child || moving.has(child.id)) continue
      items.push({
        label: '  '.repeat(depth) + child.shownAs,
        icon: 'folder',
        run: () => move(child.id)
      })
      walk(child, depth + 1)
    }
  }
  walk(tree, 0)
  setTimeout(
    safely(() => showMenu(anchor, items, { align: 'end' })),
    0
  )
  return false
}

// ---- moving by dragging: a drag carries the ids of the rows dragged, a drop sends the signed move
// the menu's "Move to…" sends

export const MOVE_TYPE = 'application/x-capy-room-files'

// The folder a node is in ('' for the top), or null when it isn't in the tree
export function parentOf(tree, id) {
  const trail = pathTo(tree, id)
  if (!trail) return null
  const last = trail.at(-1)
  return last && last.id !== id ? last.id : trail.length > 1 ? trail.at(-2).id : ''
}

// Whether the nodes can go into a folder ('' for the top): never into one of them or a folder
// inside one, and not where every one of them already is
export function canMoveTo(tree, ids, parent) {
  if (!tree || ids.length === 0) return false
  if (parent && !findIn(tree, parent)) return false
  let somewhere = false
  for (const id of ids) {
    const node = findIn(tree, id)
    if (!node || id === parent) return false
    if (node.kind === 'folder' && parent && findIn(node, parent)) return false
    if (parentOf(tree, id) !== parent) somewhere = true
  }
  return somewhere
}

export function moveTo(ids, parent) {
  for (const id of ids) send('move-room-file', { id, parent })
}

// What the pointer carries: the row's name, or how many rows
export function dragImage(event, ids, tree) {
  const label =
    ids.length === 1
      ? textOf(findIn(tree, ids[0])?.shownAs, 200)
      : t('{count} items', { count: ids.length })
  const ghost = h('div', { class: 'files-dragimg' }, label)
  document.body.append(ghost)
  attempt(() => event.dataTransfer.setDragImage(ghost, 14, 14))
  setTimeout(() => ghost.remove(), 0)
}

// A More menu that keeps its row lit while it's open
export function openMenu(row, anchor, items) {
  row.classList.add('is-menu')
  showMenu(anchor, items, { align: 'end' })
  const clear = safely(() => {
    if (document.querySelector('.menu')) return setTimeout(clear, 200)
    row.classList.remove('is-menu')
  })
  setTimeout(clear, 200)
}
