import * as settings from '../../settings.js'
import { setGroups } from '../../groups.js'
import * as bus from '../../bus.js'
import { getMe, tagOf } from '../../me.js'
import { lookOf } from '../../ui/avatar.js'
import { contactOf } from '../../ui/trust.js'
import { forget as forgetDraft } from './drafts.js'
import { attempt } from '../../safe.js'

export const MAX_HISTORY = 10000
export const MAX_RENDERED = 500
export const PAGE = 100
const GROUP_GAP = 5 * 60 * 1000

export const rooms = new Map()

export const chat = {
  current: null,
  creating: false,
  joining: null,
  autoOpen: true,
  listed: false
}

const MAX_HELD = 10
let held = []

export function whenRoom(fn, { history = false } = {}) {
  return (command) => meet({ fn, command, history })
}

export function retryHeld() {
  const now = held
  held = []
  for (const entry of now) attempt(() => meet(entry))
}

function meet(entry) {
  if (getMe() === false) return
  if (!chat.listed) return hold(entry)
  const room = rooms.get(entry.command?.roomId)
  if (!room) return
  if (entry.history && !room.loaded) return hold(entry)
  entry.fn(entry.command)
}

function hold(entry) {
  held = [...held, entry].slice(-MAX_HELD)
}

export function roomFor(id) {
  let room = rooms.get(id)
  if (!room) {
    room = {
      id,
      name: null,
      invite: null,
      photo: null,
      at: 0,
      history: [],
      known: new Set(),
      first: 0,
      askedOlder: false,
      reachedStart: false,
      loaded: false,
      newFrom: null,
      readAtOpen: null,
      members: new Map(),
      peers: 0,
      typing: [],
      receipts: {},
      delivered: {},
      pins: [],
      pinIndex: 0,
      reactions: {},
      joined: null,
      syncing: false,
      refused: false,
      waiting: false,
      chatMuted: false,
      call: [],
      calls: [],
      tasks: [],
      secure: null,
      dm: false,
      direct: null
    }
    rooms.set(id, room)
  }
  return room
}

export function forgetRoom(id) {
  forgetDraft({ id })
  rooms.delete(id)
  if (settings.get('lastRoom') === id) settings.set('lastRoom', null)
  const lastRead = { ...(settings.get('lastRead') || {}) }
  delete lastRead[id]
  settings.set('lastRead', lastRead)
  const threadRead = { ...(settings.get('threadRead') || {}) }
  delete threadRead[id]
  settings.set('threadRead', threadRead)
  const commentsSeen = { ...settings.get('commentsSeen') }
  delete commentsSeen[id]
  settings.set('commentsSeen', commentsSeen)
  for (const key of ['mutedRooms', 'pinnedRooms']) {
    settings.set(
      key,
      (settings.get(key) || []).filter((other) => other !== id)
    )
  }
}

export function forgetIdentity(key) {
  const ids = new Set(rooms.keys())
  for (const id of ids) forgetRoom(id)
  settings.set('collapsedGroups', [])
  setGroups([], new Set())
  for (const name of ['recentGifs', 'backupChecked', 'roomPrefsMigrated', 'nudges', 'wordsShown']) {
    const all = { ...(settings.get(name) || {}) }
    delete all[key]
    settings.set(name, all)
  }
  try {
    const names = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    for (const name of names) {
      const prefixed = ['capy:canvas-drafts:', 'capy:files-closed:'].some((one) =>
        name.startsWith(one)
      )
      if (prefixed && ids.has(name.split(':')[2])) {
        localStorage.removeItem(name)
      } else if (name.startsWith('capy:found:')) {
        const roomId = JSON.parse(localStorage.getItem(name) || 'null')?.roomId
        if (ids.has(roomId)) localStorage.removeItem(name)
      }
    }
  } catch {}
}

export function resetRooms() {
  rooms.clear()
  chat.current = null
  chat.creating = false
  chat.joining = null
  chat.autoOpen = true
  chat.listed = false
  held = []
}

export function listedRooms() {
  const at = (room) => (Number.isFinite(room.at) ? room.at : 0)
  return [...rooms.values()].filter((room) => room.name !== null).sort((a, b) => at(a) - at(b))
}

export function roomLook(room) {
  return lookOf(room.name || room.id)
}

export function roomFace(room) {
  const direct = room.direct
  if (!direct) return { photo: room.photo, name: room.name, look: roomLook(room) }
  const look = room.members.get(direct.key)?.look
  return {
    key: direct.key,
    name: contactOf(direct.key)?.nickname || direct.name,
    look: Number.isInteger(look) ? look : lookOf(direct.name)
  }
}

export function authorOf(room, message) {
  const member = room.members.get(message.from)
  if (member) return { ...member, legacy: false }
  const me = getMe()
  if (message.mine && me) return { key: me.key, tag: me.tag, name: me.name, look: me.look }
  return {
    key: message.from,
    tag: message.legacy ? '' : tagOf(message.from),
    name: message.legacy ? String(message.from || '').slice(0, 8) : null,
    look: lookOf(message.from),
    legacy: !!message.legacy
  }
}

export function nameOf(room, key) {
  const member = room.members.get(key)
  return member?.name || tagOf(key)
}

export function isMuted(room) {
  return (settings.get('mutedRooms') || []).includes(room.id)
}

export function setMuted(room, muted) {
  const list = (settings.get('mutedRooms') || []).filter((id) => id !== room.id)
  if (muted) list.push(room.id)
  settings.set('mutedRooms', list)
  ask(room.id, 'muted', muted)
  bus.send('set-room-muted', { roomId: room.id, muted })
}

export function isPinnedRoom(room) {
  return (settings.get('pinnedRooms') || []).includes(room.id)
}

export function setPinnedRoom(room, pinned) {
  const list = (settings.get('pinnedRooms') || []).filter((id) => id !== room.id)
  if (pinned) list.unshift(room.id)
  settings.set('pinnedRooms', list)
  ask(room.id, 'pinned', pinned)
  bus.send('set-room-pinned', { roomId: room.id, pinned })
}

const ASKED_FOR = 10000
const asked = new Map()

function ask(id, name, value) {
  asked.set(id + '\n' + name, { value, until: performance.now() + ASKED_FOR })
}

export function followAccount(list) {
  const said = new Map()
  for (const item of Array.isArray(list) ? list : []) {
    const prefs = item?.prefs
    if (typeof item?.id === 'string' && prefs && typeof prefs === 'object') said.set(item.id, prefs)
  }
  const word = (id, name) => {
    const value = said.get(id)?.[name]
    const key = id + '\n' + name
    const wanted = asked.get(key)
    if (wanted && (wanted.until <= performance.now() || wanted.value === value)) asked.delete(key)
    else if (wanted) return null
    return typeof value === 'boolean' ? value : null
  }
  const number = (value) => (Number.isFinite(value) ? value : 0)
  const pinned = settings.get('pinnedRooms') || []
  const pins = new Map(
    [...new Set([...pinned, ...said.keys()])].map((id) => [id, word(id, 'pinned')])
  )
  const fromList = [...said]
    .filter(([id]) => pins.get(id) === true)
    .sort(([a, p], [b, q]) => number(q.pinnedAt) - number(p.pinnedAt) || (a < b ? -1 : 1))
    .map(([id]) => id)
  const nextPinned = [...pinned.filter((id) => pins.get(id) === null), ...fromList]
  if (nextPinned.join('\n') !== pinned.join('\n')) settings.set('pinnedRooms', nextPinned)

  const muted = settings.get('mutedRooms') || []
  const mutes = new Map(
    [...new Set([...muted, ...said.keys()])].map((id) => [id, word(id, 'muted')])
  )
  const nextMuted = [...mutes].filter(
    ([id, on]) => on === true || (on === null && muted.includes(id))
  )
  if (nextMuted.length !== muted.length || nextMuted.some(([id]) => !muted.includes(id))) {
    settings.set(
      'mutedRooms',
      nextMuted.map(([id]) => id)
    )
  }

  const read = { ...(settings.get('lastRead') || {}) }
  let moved = false
  for (const [id, prefs] of said) {
    if (typeof prefs.read === 'string' && prefs.read > (read[id] || '')) {
      read[id] = prefs.read
      moved = true
    }
  }
  if (moved) settings.set('lastRead', read)
}

let migrating = false

export function migrateRoomPrefs() {
  const me = getMe()
  if (!me?.key || migrating || (settings.get('roomPrefsMigrated') || {})[me.key]) return
  migrating = true
  bus.once('room-prefs-migrated').then(({ done }) => {
    migrating = false
    if (done !== true) return
    settings.set('roomPrefsMigrated', {
      ...(settings.get('roomPrefsMigrated') || {}),
      [me.key]: true
    })
  })
  bus.send('migrate-room-prefs', {
    pinned: settings.get('pinnedRooms') || [],
    muted: settings.get('mutedRooms') || [],
    lastRead: settings.get('lastRead') || {}
  })
}

export function activityOf(room) {
  return Math.max(lastMessage(room)?.at || 0, room.joined || room.at || 0)
}

export function roomOrder(list) {
  const pinned = settings.get('pinnedRooms') || []
  const rank = (room) => {
    const at = pinned.indexOf(room.id)
    return at === -1 ? pinned.length : at
  }
  const number = (value) => (Number.isFinite(value) ? value : 0)
  const idOf = (room) => (typeof room.id === 'string' ? room.id : '')
  const activity = new Map(list.map((room) => [room.id, number(activityOf(room))]))
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      activity.get(b.id) - activity.get(a.id) ||
      number(b.at) - number(a.at) ||
      (idOf(a) < idOf(b) ? -1 : idOf(a) > idOf(b) ? 1 : 0)
  )
}

export function lastReadOf(room) {
  return (settings.get('lastRead') || {})[room.id] || ''
}

export function setLastRead(room, id) {
  const all = { ...(settings.get('lastRead') || {}) }
  if ((all[room.id] || '') >= id) return false
  all[room.id] = id
  settings.set('lastRead', all)
  return true
}

export function unreadCount(room) {
  const lastRead = lastReadOf(room)
  let count = 0
  for (let i = room.history.length - 1; i >= 0; i--) {
    const message = room.history[i]
    if (message.id <= lastRead) break
    if (!message.mine && !isLine(message) && !message.comment && !isBlocked(room, message)) {
      count++
    }
  }
  return count
}

export function unreadMentions(room) {
  const lastRead = lastReadOf(room)
  let count = 0
  for (let i = room.history.length - 1; i >= 0; i--) {
    const message = room.history[i]
    if (message.id <= lastRead) break
    if (message.mentionsMe) count++
  }
  return count
}

export function lastMessage(room) {
  for (let i = room.history.length - 1; i >= 0; i--) {
    const message = room.history[i]
    if (!isBlocked(room, message) && !message.comment && !(message.joined && message.mine)) {
      return message
    }
  }
  return null
}

// only its host and sender see a take, an honest-client rule: the message is in every member's worker
export function seenHere(message) {
  return !message.studio || !!message.mine || message.studio.host === getMe()?.key
}

export function isLine(message) {
  return (
    !!message.left ||
    !!message.joined ||
    !!message.removed ||
    message.renamed !== undefined ||
    message.pictured !== undefined ||
    message.asking !== undefined ||
    message.recordingRule !== undefined
  )
}

export function inMainChat(message) {
  return (!message.thread || message.also === true) && !message.comment
}

export function threadsOf(room) {
  const threads = new Map()
  for (const message of room.history) {
    if (!message.thread || message.deleted || isBlocked(room, message)) continue
    let thread = threads.get(message.thread)
    if (!thread) threads.set(message.thread, (thread = { replies: [], last: null, people: [] }))
    thread.replies.push(message)
    thread.last = message
  }
  for (const thread of threads.values()) {
    for (let i = thread.replies.length - 1; i >= 0; i--) {
      const from = thread.replies[i].from
      if (!thread.people.includes(from)) thread.people.push(from)
    }
  }
  return threads
}

export function threadReadOf(room, rootId) {
  const own = ((settings.get('threadRead') || {})[room.id] || {})[rootId]
  return own || (room.readAtOpen !== null ? room.readAtOpen : lastReadOf(room))
}

export function setThreadRead(room, rootId, id) {
  if (threadReadOf(room, rootId) >= id) return false
  const all = { ...(settings.get('threadRead') || {}) }
  const mine = { ...(all[room.id] || {}) }
  mine[rootId] = id
  all[room.id] = mine
  settings.set('threadRead', all)
  return true
}

export function threadUnread(room, thread, rootId) {
  const read = threadReadOf(room, rootId)
  return thread.replies.filter((reply) => !reply.mine && reply.id > read).length
}

export function isBlocked(room, message) {
  return !!room.members.get(message.from)?.blocked
}

export function runsRoom(room) {
  const members = room?.members instanceof Map ? [...room.members.values()] : []
  const me = members.find((member) => member?.me)
  return !!me && (me.owner === true || me.role === 'owner' || me.role === 'admin')
}

export function presentMembers(room) {
  return [...room.members.values()].filter((member) => !member.left)
}

export function onlineMembers(room) {
  return [...room.members.values()].filter((member) => member.online)
}

export function roomPresence(room) {
  const others = presentMembers(room).filter((member) => !member.me && !member.banned)
  const online = others.filter((member) => member.online)
  const pair = others.length === 1
  return {
    dot: pair && online.length === 1,
    status: pair ? (others[0].presence ?? null) : null,
    online: online.length,
    others: others.length
  }
}

export function peersOnline() {
  const keys = new Set()
  for (const room of rooms.values()) {
    for (const member of room.members.values()) {
      if (member.online && !member.me) keys.add(member.key)
    }
  }
  return keys.size
}

export function insertMessage(room, message) {
  if (room.known.has(message.id)) return -1
  room.known.add(message.id)
  let i = room.history.length
  while (i > 0 && room.history[i - 1].id > message.id) i--
  room.history.splice(i, 0, message)
  if (i < room.first) room.first++
  if (room.history.length > MAX_HISTORY) {
    room.known.delete(room.history.shift().id)
    if (room.first > 0) room.first--
    room.reachedStart = false
  }
  return i
}

export function replaceMessage(room, message) {
  const index = room.history.findIndex((other) => other.id === message.id)
  if (index === -1) return false
  room.history[index] = message
  return true
}

export function startsGroup(previous, message) {
  return (
    !previous ||
    previous.from !== message.from ||
    message.at - previous.at > GROUP_GAP ||
    new Date(previous.at).toDateString() !== new Date(message.at).toDateString()
  )
}
