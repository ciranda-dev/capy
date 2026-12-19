// What the chat knows about each room: its name and invite (the worker's 'rooms' list),
// its members, who is typing, who read what, and the messages this window holds, sorted by
// id (ids start with the send time). Messages and signals can arrive before the room is on
// the list, so every room is created on first sight.
import * as settings from '../../settings.js'
import * as bus from '../../bus.js'
import { getMe, tagOf } from '../../me.js'
import { lookOf } from '../../ui/avatar.js'
import { forget as forgetDraft } from './drafts.js'

export const MAX_HISTORY = 10000
export const MAX_RENDERED = 500
export const PAGE = 100
const GROUP_GAP = 5 * 60 * 1000 // a pause this long starts a new group of bubbles

export const rooms = new Map()

// The chat's own state: the room on screen, and a create or join on its way
export const chat = {
  current: null,
  creating: false, // a room is being created
  // { invite } while a join waits for someone to let this device in; once its dialog is put
  // away, also { from (the room open then), touched (you used the app since) } (newroom.js)
  joining: null,
  autoOpen: true // open a room by itself once, when the list first arrives
}

export function roomFor(id) {
  let room = rooms.get(id)
  if (!room) {
    room = {
      id,
      name: null, // set once the room is on the list
      invite: null,
      photo: null, // its picture, a WebP data URL the worker checked, or null for its letter
      at: 0,
      history: [],
      known: new Set(), // ids in history
      first: 0, // history index of the top rendered message, while on screen
      askedOlder: false, // a page of older messages is on its way
      reachedStart: false, // the worker has nothing older
      loaded: false, // the first batch arrived (it's history, not news)
      newFrom: null, // id of the first unread message when the room was opened
      readAtOpen: null, // the room's last read id when it was opened, for its threads
      members: new Map(), // identity key -> { key, tag, name, look, status, online, me }
      peers: 0,
      typing: [], // identity keys typing now
      receipts: {}, // identity key -> id of the newest message they read
      delivered: {}, // identity key -> id of the newest message they have
      pins: [], // pinned messages, most recently pinned first: { id, text, from, at, by }
      pinIndex: 0, // the pin the pinned bar shows
      reactions: {}, // message id -> [{ emoji, count, keys, mine }]
      joined: null, // when this device joined the room, for the "You joined" line
      syncing: false, // it came from another device of yours and isn't open here yet
      refused: false, // it came from another device of yours and said no to this one
      waiting: false, // open here, and a member has to let this device in again to write
      chatMuted: false, // the room's owner or an admin muted you in its chat
      call: [], // who is in the room's call: { key, ms, speaking, me }
      calls: [], // the room's calls, newest first: { id, startedAt, endedAt, people, segments, minutes }
      tasks: [], // the room's tasks, open first: { id, title, owner, due, dueAt, done, callId, by }
      secure: null // a secure room's { capacity, eraseAt }
    }
    rooms.set(id, room)
  }
  return room
}

// A secure room was erased, or you left a room: nothing of it stays in the window,
// nor in its settings
export function forgetRoom(id) {
  forgetDraft({ id }) // what was being written in it and its threads
  rooms.delete(id)
  if (settings.get('lastRoom') === id) settings.set('lastRoom', null)
  const lastRead = { ...(settings.get('lastRead') || {}) }
  delete lastRead[id]
  settings.set('lastRead', lastRead)
  const threadRead = { ...(settings.get('threadRead') || {}) }
  delete threadRead[id]
  settings.set('threadRead', threadRead)
  for (const key of ['mutedRooms', 'pinnedRooms']) {
    settings.set(
      key,
      (settings.get(key) || []).filter((other) => other !== id)
    )
  }
}

// Log out and erase: what the window kept of this identity's rooms goes as well (what
// forgetRoom drops, the canvas's drafts, what the AI found in their calls) and what it kept of
// the identity (its recent GIFs, when it last checked or saw its words, its reminders). The
// app's own settings stay
export function forgetIdentity(key) {
  const ids = new Set(rooms.keys())
  for (const id of ids) forgetRoom(id)
  for (const name of ['recentGifs', 'backupChecked', 'roomPrefsMigrated', 'nudges', 'wordsShown']) {
    const all = { ...(settings.get(name) || {}) }
    delete all[key]
    settings.set(name, all)
  }
  try {
    const names = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    for (const name of names) {
      // the canvas's drafts, and the folders closed in a room's Files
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
}

export function listedRooms() {
  const at = (room) => (Number.isFinite(room.at) ? room.at : 0)
  return [...rooms.values()].filter((room) => room.name !== null).sort((a, b) => at(a) - at(b))
}

// A room's colour comes from its name, which every member sees, so it's the same on every
// device and the Create dialog can show it before the room exists
export function roomLook(room) {
  return lookOf(room.name || room.id)
}

// Who wrote a message, from the room's members. Older messages carry the device
// key instead of an identity, so they show the start of that key.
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
  bus.send('set-room-muted', { roomId: room.id, muted }) // on every device of yours
}

export function isPinnedRoom(room) {
  return (settings.get('pinnedRooms') || []).includes(room.id)
}

// A room pinned now goes on top of the ones pinned before
export function setPinnedRoom(room, pinned) {
  const list = (settings.get('pinnedRooms') || []).filter((id) => id !== room.id)
  if (pinned) list.unshift(room.id)
  settings.set('pinnedRooms', list)
  ask(room.id, 'pinned', pinned)
  bus.send('set-room-pinned', { roomId: room.id, pinned }) // on every device of yours
}

// Pinned, muted and read follow the account, so every device of yours says the same. The
// rooms list brings the account's word on each room (`prefs`: pinned and muted true, false or null
// where it has none yet, `pinnedAt`, `read`; null for a room on no list, a secure room) and the
// settings keep it, the cache the sidebar paints from at once. Where the list has no word, or
// this window just asked for something the list doesn't say yet (for ASKED_FOR at most), the
// settings keep theirs. Read only goes forward
const ASKED_FOR = 10000
const asked = new Map() // `${room id}\n${'pinned' | 'muted'}` -> { value, until }

function ask(id, name, value) {
  asked.set(id + '\n' + name, { value, until: Date.now() + ASKED_FOR })
}

export function followAccount(list) {
  const said = new Map()
  for (const item of Array.isArray(list) ? list : []) {
    const prefs = item?.prefs
    if (typeof item?.id === 'string' && prefs && typeof prefs === 'object') said.set(item.id, prefs)
  }
  // The list's true or false for a room, or null to keep what the settings say
  const word = (id, name) => {
    const value = said.get(id)?.[name]
    const key = id + '\n' + name
    const wanted = asked.get(key)
    if (wanted && (wanted.until <= Date.now() || wanted.value === value)) asked.delete(key)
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

// The first start after pinned, muted and read began following the account: what this window kept goes to
// the account, which adds it only where its list has no word yet. Once per identity, when the worker says it's done
let migrating = false

export function migrateRoomPrefs() {
  const me = getMe()
  if (!me?.key || migrating || (settings.get('roomPrefsMigrated') || {})[me.key]) return
  migrating = true
  bus.once('room-prefs-migrated').then(({ done }) => {
    migrating = false
    if (done !== true) return // this device can't write in the account yet: next time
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

// When something last happened in a room: its newest message (the one the list shows), or when
// you joined it or made it, if that's later. A room with no messages yet goes by when it came
export function activityOf(room) {
  return Math.max(lastMessage(room)?.at || 0, room.joined || room.at || 0)
}

// The sidebar's order: the rooms pinned on this device first, in their pin order, then the
// others by their latest activity, newest first
export function roomOrder(list) {
  const pinned = settings.get('pinnedRooms') || []
  const rank = (room) => {
    const at = pinned.indexOf(room.id)
    return at === -1 ? pinned.length : at
  }
  // every key a number or a string, so the sort never throws on a room of an odd shape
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

// Messages from others newer than the last one read here
export function unreadCount(room) {
  const lastRead = lastReadOf(room)
  let count = 0
  for (let i = room.history.length - 1; i >= 0; i--) {
    const message = room.history[i]
    if (message.id <= lastRead) break
    if (!message.mine && !isLine(message) && !isBlocked(room, message)) count++
  }
  return count
}

// Messages newer than the last one read here that mention me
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

// The newest message the room shows: none from someone you blocked
export function lastMessage(room) {
  for (let i = room.history.length - 1; i >= 0; i--) {
    if (!isBlocked(room, room.history[i])) return room.history[i]
  }
  return null
}

// A line of the history that only the worker writes: someone left, the room renamed,
// its picture changed, Ask to join turned on or off, who can record
// calls changed. Not a message to read, nor news
export function isLine(message) {
  return (
    !!message.left ||
    message.renamed !== undefined ||
    message.pictured !== undefined ||
    message.asking !== undefined ||
    message.recordingRule !== undefined
  )
}

// Threads ---------------------------------------------------------------------------
// A reply in a thread is a message of the room that names the thread's first message (`thread`);
// the room's chat shows it only when it was also sent there (`also`). Every reply is after its
// thread's first message, and the history holds everything from the newest back, so a thread
// whose first message is loaded has all its replies here

// Whether the room's chat (the list of messages) shows this message
export function inMainChat(message) {
  return !message.thread || message.also === true
}

// The replies of every thread in the history, by the id of its first message: { replies (oldest
// first, deleted ones left out), last (the newest reply's message), people (identity keys of who
// replied, the newest first) }. Messages from someone you blocked don't count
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

// Where a thread was read to on this device: the id of the newest reply seen in it. A thread
// never opened here counts as read up to where the room was when it was opened this time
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

// Replies in a thread from others that this device hasn't seen
export function threadUnread(room, thread, rootId) {
  const read = threadReadOf(room, rootId)
  return thread.replies.filter((reply) => !reply.mine && reply.id > read).length
}

// A message from someone you blocked: kept, unseen, until you unblock them
export function isBlocked(room, message) {
  return !!room.members.get(message.from)?.blocked
}

// Whether you run the room (its owner or an admin), as the worker's members list says it:
// whose devices alone open its reports
export function runsRoom(room) {
  const members = room?.members instanceof Map ? [...room.members.values()] : []
  const me = members.find((member) => member?.me)
  return !!me && (me.owner === true || me.role === 'owner' || me.role === 'admin')
}

// The people in a room: the list keeps the ones who left to name what they wrote
export function presentMembers(room) {
  return [...room.members.values()].filter((member) => !member.left)
}

export function onlineMembers(room) {
  return [...room.members.values()].filter((member) => member.online)
}

// The room's avatar in the list: only a room of two, you and one other, has a dot,
// lit while the other is online (with the status they picked); a group has none, as chat apps do,
// and the row says how many of the others are online in its tooltip. `others` counts the people
// in it but you (not the ones who left or were removed), `online` those of them connected to this
// device now and showing it: never "recently active"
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

// Distinct people online in any room, not counting me
export function peersOnline() {
  const keys = new Set()
  for (const room of rooms.values()) {
    for (const member of room.members.values()) {
      if (member.online && !member.me) keys.add(member.key)
    }
  }
  return keys.size
}

// Put a message in its place by id. Returns its index, or -1 if it was already there.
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
    room.reachedStart = false // the worker has the one just dropped
  }
  return i
}

// A message the room already has, as it reads now (deleted, or its key came). Returns
// whether it was there
export function replaceMessage(room, message) {
  const index = room.history.findIndex((other) => other.id === message.id)
  if (index === -1) return false
  room.history[index] = message
  return true
}

// Bubbles from one person in a row, within a few minutes, form a group
export function startsGroup(previous, message) {
  return (
    !previous ||
    previous.from !== message.from ||
    message.at - previous.at > GROUP_GAP ||
    new Date(previous.at).toDateString() !== new Date(message.at).toDateString()
  )
}
