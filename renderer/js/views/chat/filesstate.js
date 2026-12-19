// A room's Files, the state the panel (filespanel.js) and the page (filespage.js) share: the
// worker's tree and downloads per room, cleaned, and what an upload asks first.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
// still loaded here, so every module loads in the order it did
import '../../ui/ring.js'
import '../../ui/select.js'
import { h } from './dom.js'
// still loaded here, so every module loads in the order it did
import './popups.js'
import { Modal, modalHead, modalActions } from './modal.js'
// still loaded here, so every module loads in the order it did
import './format.js'
import './state.js'
import './incoming.js'
import { attempt, each, listOf, numberOf, report, safely, settle, textOf } from '../../safe.js'
// still loaded here, so every module loads in the order it did
import '../../ui/broken.js'
import '../../limits.js'
import '../../ui/limit.js'

const found = new Map() // room id -> { tree, kept, transfers, runs }
export const uploads = new Map() // room id -> the upload going in: { bytes, total, items, … }
export const saved = new Map() // file id -> where this run saved it (for Show in folder)
const listeners = new Set()
const CLEAN = Symbol('clean') // marks a room's files that went through cleanData
export const MAX_DEPTH = 40 // folders in folders: a peer's tree deeper than this is cut
const LATE = 20000 // a room's Files that has not come after this long is said to be late
export let room = null
let refs = 0
let mounted = false
const checking = new Map() // ref -> { roomId, parent, paths }

export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function notify(roomId) {
  if (room?.id === roomId) for (const fn of [...listeners]) attempt(fn)
}

// ---- what a peer's records may look like: every field is read as the type it should be, and a
// node that isn't a node is left out (reported), so the views draw a tree they can trust

function nodeOf(raw, kind, depth) {
  if (!raw || typeof raw !== 'object') throw new TypeError('a file node is not an object')
  if (depth > MAX_DEPTH) throw new RangeError('a folder is nested too deep')
  const id = textOf(raw.id, 300)
  if (!id) throw new TypeError('a file node has no id')
  const name = textOf(raw.name, 500)
  const version =
    typeof raw.version === 'string' ? textOf(raw.version, 100) : numberOf(raw.version, 0)
  return {
    ...raw,
    kind,
    id,
    name,
    shownAs: textOf(raw.shownAs, 500) || name || '—',
    size: Math.max(0, numberOf(raw.size, 0)),
    by: textOf(raw.by, 300),
    at: numberOf(raw.at, null),
    version,
    versions: Math.max(1, Math.floor(numberOf(raw.versions, 1))),
    type: textOf(raw.type, 200),
    here: !!raw.here
  }
}

function cleanFile(raw, depth) {
  return nodeOf(raw, 'file', depth)
}

function cleanFolder(raw, depth) {
  const folder = nodeOf(raw, 'folder', depth)
  folder.count = Math.max(0, numberOf(raw.count, 0))
  folder.folders = each(listOf(raw.folders), (one) => cleanFolder(one, depth + 1))
  folder.files = each(listOf(raw.files), (one) => cleanFile(one, depth + 1))
  return folder
}

// The tree as the worker sent it, or null when its top isn't a folder at all
function cleanTree(raw) {
  if (!raw || typeof raw !== 'object') return null
  try {
    const tree = {
      ...raw,
      kind: 'folder',
      id: '',
      count: Math.max(0, numberOf(raw.count, 0)),
      size: Math.max(0, numberOf(raw.size, 0)),
      folders: each(listOf(raw.folders), (one) => cleanFolder(one, 1)),
      files: each(listOf(raw.files), (one) => cleanFile(one, 1))
    }
    return tree
  } catch (err) {
    report(err)
    return null
  }
}

function cleanTransfers(raw) {
  return each(listOf(raw), (one) => {
    if (!one || typeof one !== 'object') throw new TypeError('a download is not an object')
    return {
      ...one,
      version: textOf(one.version, 400),
      state: textOf(one.state, 40),
      bytes: Math.max(0, numberOf(one.bytes, 0)),
      total: Math.max(0, numberOf(one.total, 0)),
      from: textOf(one.from, 300),
      relayed: !!one.relayed,
      needsKey: !!one.needsKey, // all here, its key not yet
      error: textOf(one.error, 200)
    }
  })
}

// Files someone removed from Files whose bytes are still here: { id, name, size } each
function cleanKept(raw) {
  return each(listOf(raw), (one) => {
    if (!one || typeof one !== 'object') throw new TypeError('a kept file is not an object')
    const id = textOf(one.id, 300)
    if (!id) throw new TypeError('a kept file has no id')
    return { id, name: textOf(one.name, 500) || '—', size: Math.max(0, numberOf(one.size, 0)) }
  })
}

function cleanData(raw) {
  const tree = cleanTree(raw?.tree)
  return {
    tree,
    broken: !tree && raw?.tree !== undefined && raw?.tree !== null,
    kept: cleanKept(raw?.kept), // removed from Files, still on this computer
    transfers: cleanTransfers(raw?.transfers),
    runs: !!raw?.runs,
    keep: keepOf(raw?.keep), // the versions this computer keeps the bytes of (0: all)
    [CLEAN]: true
  }
}

// The versions kept on this computer: one the view offers, else all of them
export const KEEPS = [0, 1, 3, 5]
function keepOf(value) {
  return KEEPS.includes(value) ? value : 0
}

// A room's Files, always cleaned (whoever put it in `found`); null when the room has none yet
export function readData(roomId) {
  const data = found.get(roomId)
  if (!data) return null
  if (data[CLEAN]) return data
  const clean = attempt(() => cleanData(data), null)
  if (clean) found.set(roomId, clean)
  return clean
}

// The error state of a room's Files that did not come, or could not be read: a line and a button
// that asks for it again
export function failedBox(retry) {
  const again = h('button', { type: 'button', class: 'btn btn--sm' }, t('Try again'))
  again.addEventListener('click', safely(retry))
  return h(
    'div',
    { class: 'files-empty files-empty--failed', role: 'alert' },
    h('p', {}, t('Something went wrong. Try again.')),
    again
  )
}

// After a while with no Files for the room on screen, onLate() runs: the worker did not answer.
// Returns the timer to cancel
export function whenLate(onLate) {
  return setTimeout(
    safely(() => {
      if (room && !found.has(room.id)) onLate()
    }),
    LATE
  )
}

export function setRoom(next) {
  room = next
}

// The bus messages the views live on, listened to once
export function mountFilesState() {
  if (mounted) return
  mounted = true
  bus.on(
    'room-files',
    safely((message) => {
      const data = cleanData(message)
      found.set(message.roomId, data)
      notify(message.roomId)
    })
  )
  bus.on(
    'room-files-changed',
    safely(({ roomId }) => {
      if (room?.id === roomId && listeners.size) ask()
    })
  )
  bus.on(
    'file-transfers',
    safely(({ roomId, transfers }) => {
      const data = readData(roomId)
      const next = cleanTransfers(transfers)
      if (!data) return
      const done = next.some(
        (one) =>
          one.state === 'done' &&
          !data.transfers.some((was) => was.version === one.version && was.state === 'done')
      )
      data.transfers = next
      notify(roomId)
      if (done) ask() // a file now on this computer
    })
  )
  bus.on(
    'room-files-progress',
    safely((message) => {
      const { roomId, files, count } = message
      if (files >= count) uploads.delete(roomId)
      else uploads.set(roomId, message)
      notify(roomId)
    })
  )
  bus.on(
    'room-file-saved',
    safely(({ id, path }) => saved.set(id, path))
  )
  // what an upload holds that has a name already in its folder, asked first
  bus.on(
    'room-files-check',
    safely(({ roomId, ref, same }) => {
      const check = checking.get(ref)
      if (!check || check.roomId !== roomId) return
      checking.delete(ref)
      const list = listOf(same).filter((one) => one && typeof one === 'object')
      if (list.length === 0) addNow(check, 'version')
      else askSame(check, list)
    })
  )
  // a file already here byte for byte isn't stored again: the line says so, with a link
  bus.on(
    'room-files-added',
    safely(({ roomId, identical }) => {
      const list = listOf(identical).filter((one) => one && typeof one.id === 'string')
      if (list.length === 0) return
      say(roomId, {
        text:
          list.length === 1
            ? t('This exact file is already here')
            : t('{count} of them are already here, exactly', { count: list.length }),
        show: textOf(list[0].id, 300)
      })
    })
  )
  // what a removal cleared here leaves the disk once the store compacts: until then the
  // line says it's being freed, then what the disk got back, measured
  const removed = safely(({ roomId, bytes }) => {
    if (numberOf(bytes, 0) > 0) {
      say(roomId, { text: t('Freeing space on this computer…'), freeing: true })
    }
  })
  bus.on('room-file-deleted', removed)
  bus.on('room-file-removed', removed)
  bus.on('room-files-keep', removed)
  bus.on(
    'disk-freed',
    safely(({ freed, complete, failed }) => {
      const size = numberOf(freed, 0)
      for (const [roomId, line] of notes) {
        if (!line.freeing) continue
        const done =
          size > 0
            ? t('Removed from this computer · {size} freed', { size: bytesText(size) })
            : t('Removed from this computer')
        // the worker keeps what it couldn't free yet, and frees it later (reclaim.js)
        const rest = failed
          ? ' ' + t('Its space is freed at the next start.')
          : complete === false
            ? ' ' + t('The rest is freed when the disk has more room.')
            : ''
        say(roomId, { text: done + rest })
      }
    })
  )
}

// One quiet line in the place of the panel's note: what a removal freed on this computer, a file
// that was already here. It takes the note's place, so nothing moves
const notes = new Map() // room id -> { text, show (a file id to go to), freeing }
const noteTimers = new Map()
const SAY_FOR = 12000 // ms a line stays, once it says how it ended

function say(roomId, line) {
  notes.set(roomId, line)
  clearTimeout(noteTimers.get(roomId))
  if (!line.freeing) {
    noteTimers.set(
      roomId,
      setTimeout(
        safely(() => {
          notes.delete(roomId)
          notify(roomId)
        }),
        SAY_FOR
      )
    )
  }
  notify(roomId)
}

export function noteOf(roomId) {
  return notes.get(roomId) || null
}

export function forgetFiles(roomId) {
  found.delete(roomId)
  uploads.delete(roomId)
  notes.delete(roomId)
  clearTimeout(noteTimers.get(roomId))
  // which folders were closed in it goes from the window's storage too
  try {
    window.localStorage.removeItem(closedKey(roomId))
  } catch {}
}

export function resetFilesState() {
  found.clear()
  uploads.clear()
  saved.clear()
  checking.clear()
  notes.clear()
  for (const timer of noteTimers.values()) clearTimeout(timer)
  noteTimers.clear()
}

// Where the window keeps the folders closed in a room's tree (one device's view only)
export function closedKey(roomId) {
  return 'capy:files-closed:' + roomId
}

export function ask() {
  if (room && !room.secure) bus.send('get-room-files', { roomId: room.id })
}

export function send(type, fields = {}) {
  bus.send(type, { roomId: room.id, ...fields })
}

export function nextRef(kind) {
  return kind + '-' + ++refs
}

export function bytesText(size) {
  // NaN, a negative or something that isn't a number is no size
  const bytes = numberOf(size, 0) > 0 ? numberOf(size, 0) : 0
  if (bytes < 1024) return Math.round(bytes) + ' B'
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return (value < 10 ? value.toFixed(1) : Math.round(value)) + ' ' + units[unit]
}

export async function upload(parent, { folder = false } = {}) {
  const paths = await settle(window.bridge.pickRoomFiles?.({ folder }), null)
  if (Array.isArray(paths) && paths.length) adding(parent, paths)
}

// Paths a drop gave (files or folders), into a folder of Files
export function addPaths(parent, files) {
  const paths = [...files].map((file) => window.bridge.pathForFile?.(file)).filter(Boolean)
  if (paths.length) adding(parent, paths)
}

// The worker says first which files have a name already in their folder: none, and they go in,
// else the person picks what happens to them (askSame)
function adding(parent, paths) {
  const ref = nextRef('check')
  checking.set(ref, { roomId: room.id, parent, paths })
  send('check-room-files', { parent, paths, ref })
}

// same: 'version' (each a new version of the file of its name), 'both' (kept beside it) or
// 'replace' (it takes the place of the file of its name, which leaves Files)
function addNow({ roomId, parent, paths }, same) {
  bus.send('add-room-files', { roomId, parent, paths, same, ref: nextRef('up') })
}

// "You already have a file with this name here": a 10 GB file makes the question matter. Replace
// is offered only when this person may take every one of those files out of Files
function askSame(check, same) {
  const one = same.length === 1
  const modal = new Modal({ label: t('A file with this name is here') })
  const button = (label, kind, run) => {
    const element = h('button', { type: 'button', class: ('btn ' + kind).trim() }, label)
    element.addEventListener(
      'click',
      safely(() => {
        modal.close()
        run()
      })
    )
    return element
  }
  // Cancel is first, so it has the focus: Replace is one of the choices
  const cancel = button(t('Cancel'), 'btn--quiet', () => {})
  const both = button(t('Keep both'), '', () => addNow(check, 'both'))
  const replaces = same.every((file) => file.mayReplace === true)
  const replace = replaces
    ? button(one ? t('Replace it') : t('Replace them'), 'btn--danger', () =>
        addNow(check, 'replace')
      )
    : null
  const version = button(
    one ? t('Add as new version') : t('Add as new versions'),
    'btn--primary',
    () => addNow(check, 'version')
  )
  const names = same.slice(0, 3).map((file) => textOf(file.name, 500))
  const more = same.length > 3 ? t('and {count} more', { count: same.length - 3 }) : ''
  modal.open(
    h(
      'div',
      { class: 'modal__body files-same' },
      modalHead(
        one
          ? t('You already have a file with this name here.')
          : t('{count} files have the names of files already here.', { count: same.length }),
        one ? t('Add it as a new version?') : t('Add them as new versions?')
      ),
      h(
        'p',
        { class: 'files-same__names', dir: 'auto' },
        [...names.map((name) => '“' + name + '”'), more].filter(Boolean).join(', ')
      ),
      h(
        'p',
        { class: 'files-same__note' },
        replaces
          ? t(
              'Replace takes the old file out of the room’s Files for everyone and off this computer. People who already downloaded it keep their copy.'
            )
          : t('Keep both adds it beside the other, with a number after its name.')
      ),
      modalActions(cancel, both, replace, version)
    )
  )
}
