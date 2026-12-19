// What a file's row says in a room's Files, from the worker's tree and downloads, and where a
// node is in the tree.
import { t } from '../../i18n.js'
import { h } from './dom.js'
import { nameOf } from './state.js'
import { measuredParts } from './incoming.js'
import { attempt, listOf, numberOf, textOf } from '../../safe.js'
import { MAX_DEPTH, bytesText, room, uploads } from './filesstate.js'

// One file's state: its download (the newest version's), or whether it's on this computer
const TRANSFER_STATES = {
  queued: 'waiting',
  waiting: 'waiting',
  downloading: 'downloading',
  checking: 'downloading',
  paused: 'paused',
  done: 'downloaded',
  failed: 'failed'
}

export function fileState(file, transfers) {
  const here = file?.here ? 'downloaded' : 'available'
  const version = textOf(file?.id, 300) + '@' + textOf(file?.version, 100)
  const transfer = listOf(transfers).find((one) => one?.version === version)
  if (transfer) {
    // a state this app does not know is read as if there were no download
    const state = Object.hasOwn(TRANSFER_STATES, transfer.state)
      ? TRANSFER_STATES[transfer.state]
      : here
    return { state, transfer }
  }
  return { state: here, transfer: null }
}

export function countText(number) {
  const count = Math.max(0, Math.floor(numberOf(number, 0)))
  return count === 1 ? t('1 file') : t('{count} files', { count })
}

// The room's people (a Map), whatever the room holds in its place
function peopleOf() {
  return room?.members instanceof Map ? room.members : new Map()
}

export function nameFor(key) {
  if (!room) return ''
  return attempt(() => {
    const member = peopleOf().get(key)
    if (member?.me) return t('You')
    return textOf(nameOf({ members: peopleOf() }, textOf(key, 300)), 200)
  }, '')
}

export function lookOf(key) {
  const member = peopleOf().get(key)
  return member ? { look: member.look, photo: member.photo } : {}
}

function myKey() {
  for (const [key, member] of peopleOf()) if (member?.me) return key
  return null
}

// Why a download waits; never who is online, since the worker knows connections, not people
export function waitingText(transfer, holder) {
  if (transfer?.needsKey) return t('Waiting for its key from a member')
  return transfer?.relayed
    ? t('Waiting for a direct connection to {name}', { name: nameFor(holder) })
    : t('No direct connection to anyone who has it')
}

// The devices a download comes from: the worker counts the connected
// devices that have some of it, which may be one person's two devices, so never "people"
export function devicesPart(sources) {
  if (sources === 1) return [t('from 1 device')]
  if (Number.isInteger(sources) && sources > 1) {
    return [t('from {count} devices', { count: sources })]
  }
  return []
}

export function ringLabel(state, transfer, holder) {
  return {
    available: t('Download'),
    waiting: waitingText(transfer, holder),
    downloading: t('Pause'),
    paused: t('Resume'),
    downloaded: t('Save…'),
    failed: t('Try again')
  }[state]
}

// How much of a download is in, 0 to 100 (a total of nothing or of NaN is 0, never 'NaN%')
export function pctOf(transfer) {
  const total = numberOf(transfer?.total, 0)
  const got = numberOf(transfer?.bytes, 0)
  return total > 0 ? Math.min(100, Math.max(0, (100 * got) / total)) : 0
}

// The status of a file as one line (the page's Status column, the panel's meta): [text, kind]
export function statusOf(file, state, transfer, holder) {
  if (state === 'waiting') return [waitingText(transfer, holder), '']
  if (state === 'downloading') {
    const got = t('{got} of {size}', {
      got: bytesText(transfer?.bytes),
      size: bytesText(transfer?.total)
    })
    const measured = measuredParts({ speed: transfer?.speed, left: transfer?.left }, bytesText)
    return [[got, ...measured, ...devicesPart(transfer?.sources)].join(' · '), 'is-down']
  }
  if (state === 'paused') {
    return [
      t('Paused') +
        ' · ' +
        t('{got} of {size}', {
          got: bytesText(transfer?.bytes),
          size: bytesText(transfer?.total)
        }),
      ''
    ]
  }
  if (state === 'failed') {
    return [
      t('Didn’t finish: {reason}', { reason: t(textOf(transfer?.error, 200) || 'it stopped') }),
      'is-failed'
    ]
  }
  if (state === 'downloaded') return [t('On this computer'), 'is-here']
  return [t('Available'), '']
}

const KINDS = [
  [/^(zip|rar|7z|tar|gz|tgz|bz2|xz)$/, 'zip'],
  [/^pdf$/, 'pdf'],
  [/^(docx?|pages|odt|rtf|txt)$/, 'doc'],
  [/^md$/, 'md'],
  [/^(xlsx?|numbers|ods|csv)$/, 'sheet'],
  [/^(pptx?|key|odp)$/, 'slides'],
  [/^fig$/, 'fig'],
  [/^dmg$/, 'dmg'],
  [/^(png|jpe?g|gif|webp|heic|svg)$/, 'image']
]

export function fileBadge(fileName, fileType = '') {
  const name = textOf(fileName, 500)
  const type = textOf(fileType, 200)
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
  const kind = /^video\//.test(type)
    ? 'video'
    : /^audio\//.test(type)
      ? 'audio'
      : KINDS.find(([pattern]) => pattern.test(ext))?.[1] || 'file'
  return h(
    'span',
    { class: 'file-icon file-icon--sm', dataset: { kind } },
    ext && ext.length <= 4 ? ext.toUpperCase() : t('FILE')
  )
}

// ---- the tree

export function findIn(folder, id, depth = 0) {
  if (!folder || depth > MAX_DEPTH + 2) return null
  for (const node of [...listOf(folder.folders), ...listOf(folder.files)]) {
    if (node?.id === id) return node
    if (node?.kind === 'folder') {
      const inside = findIn(node, id, depth + 1)
      if (inside) return inside
    }
  }
  return null
}

// The folders from the top down to a node ([] for the top), or null when it isn't there
export function pathTo(folder, id, trail = []) {
  if (!folder || trail.length > MAX_DEPTH + 2) return null
  for (const child of listOf(folder.folders)) {
    if (!child) continue
    if (child.id === id) return [...trail, child]
    const deeper = pathTo(child, id, [...trail, child])
    if (deeper) return deeper
  }
  return listOf(folder.files).some((file) => file?.id === id) ? trail : null
}

function allMine(folder, depth = 0) {
  const me = myKey()
  if (!folder || depth > MAX_DEPTH + 2) return false
  return (
    folder.by === me &&
    [...listOf(folder.files), ...listOf(folder.folders)].every((node) =>
      node?.kind === 'folder' ? allMine(node, depth + 1) : node?.by === me
    )
  )
}

export function mayRemove(node, data) {
  return !!data?.runs || (node?.kind === 'folder' ? allMine(node) : node?.by === myKey())
}

// The files of the upload going in now that go in this folder, not yet in the tree
export function uploadingIn(roomId, parent) {
  const upload = uploads.get(roomId)
  return listOf(upload?.items).filter((item) => item && item.parent === parent)
}
