// Who is in each room's call, as the worker says it, and what the call knows of them
import * as bus from '../../bus.js'
import { getMe, tagOf } from '../../me.js'
import { toast } from '../../ui/toast.js'
import { ringback, chime, handUp } from '../../media/tones.js'
import { callChanged } from './ring.js'
import { unlinkedIn } from './limit.js'
import { agendaOf } from './agenda.js'
import * as found from '../../found.js'
import { breakoutOf } from './breakout.js'
import { secureOf } from '../chat/secure.js'
import { attempt, listOf } from '../../safe.js'
import * as afterCall from '../../after-call.js'
import { t } from '../../i18n.js'
import { letIn } from './asks.js'
import { roomId, render, followLoad, scheduleRender, joinedAt, root } from '../call.js'
import { videoPlayer, screenPlayer, camera, screenStream } from './camera.js'
import { startCanvas, startNotes } from './canvas-notes.js'
import { syncRecorders } from './controls.js'
import { syncGuests } from './guests.js'
import { lobby } from './join.js'
import { talking } from './mic.js'
import { trackConnections } from './side-panel.js'
import { live } from './transcript.js'

const RINGBACK_FOR = 45000 // ms your call rings before it says nobody picked up
// `${room} ${key}` -> the name of someone you took out of the call, until they are gone from it
export const removing = new Map()

export const rooms = new Map() // room id -> { name }
export const members = new Map() // room id -> [{ key, tag, name, look, online, me }]
export const calls = new Map() // room id -> [{ key, ms, speaking, me, at }] who is in each room's call
// room id -> [{ ms, speaking, video, screen }]: your other devices in its call, never in `calls`
export const devices = new Map()
const unlinkedShown = new Map() // room id -> the unlinked count the header was drawn with
export let waiting = false // nobody else has joined since you did
export let rangOut = false // …and the ringback gave up
let stopRingback = null
let ringbackTimer = null
export const present = new Set() // the others in your call, for the join and leave chimes
export const callIds = new Map() // room id -> the id of its call now (the worker's), or the last one
export const callBegan = new Map() // room id -> when its call began, on this computer's clock
let liveEntries = { segments: null, list: [] } // the live transcript as lines for the AI

// Whether the room's Ask to join holds you now: on, you no owner or admin, not let in yet
export function holdsYou(id) {
  return (
    !secureOf(id) && rooms.get(id)?.askToJoin === true && !hostIn(id) && !letIn(id, callIds.get(id))
  )
}

// Owners and admins join a room's calls directly
export function hostIn(id) {
  return (members.get(id) || []).some(
    (person) => person.me && (person.role === 'owner' || person.role === 'admin')
  )
}

// The room's owners and admins as the lobby says them: those in its call, and how many are online
export function hostsOf(id) {
  const hosts = (members.get(id) || []).filter(
    (person) => !person.me && (person.role === 'owner' || person.role === 'admin')
  )
  const inCall = new Set((calls.get(id) || []).filter((p) => !p.me).map((p) => p.key))
  return {
    inCall: hosts
      .filter((person) => inCall.has(person.key))
      .map((person) => person.name || '#' + (person.tag || tagOf(person.key))),
    online: hosts.filter((person) => person.online).length
  }
}

// The others in a room's call as the lobby shows them, your other device in it as yours
export function othersIn(id) {
  const others = (calls.get(id) || []).filter((person) => !person.me)
  return [...others.map((person) => who(id, person.key)), ...yoursIn(id)]
}

function yoursIn(id) {
  const me = getMe()
  if (!me) return []
  return (devices.get(id) || []).map(() => ({ ...me, name: t('You (other device)'), me: false }))
}

// A call your other device is in rings nobody again
export function startWaiting(id) {
  waiting =
    !(calls.get(id) || []).some((person) => !person.me) && (devices.get(id) || []).length === 0
  rangOut = false
  present.clear()
  for (const person of calls.get(id) || []) if (!person.me) present.add(person.key)
}

export function startRingback() {
  stopRingback = ringback()
  ringbackTimer = setTimeout(() => {
    endRingback()
    rangOut = true
    if (roomId) render()
  }, RINGBACK_FOR)
}

export function endRingback() {
  clearTimeout(ringbackTimer)
  if (stopRingback) stopRingback()
  stopRingback = null
}

// Someone joined or left your call: a chime, and the ringback ends with the first one in
function syncOthers(list) {
  const keys = new Set(list.filter((person) => !person.me).map((person) => person.key))
  for (const key of keys) if (!present.has(key)) chime('join')
  for (const key of present) if (!keys.has(key)) chime('leave')
  present.clear()
  for (const key of keys) present.add(key)
  // your other device joining ends the wait too, though it is you, not someone new
  if ((keys.size > 0 || (devices.get(roomId) || []).length > 0) && waiting) {
    waiting = false
    endRingback()
  }
}

export function speakingIds() {
  return new Set(
    people()
      .filter((person) => person.speaking && !person.me)
      .map((person) => 'person:' + person.key)
  )
}

// What the call knows now, for the AI that looks for decisions and tasks and follows the agenda
export function foundContext() {
  if (liveEntries.segments !== live.segments) {
    liveEntries = {
      segments: live.segments,
      list: found.entriesOf(live.segments, (key) => {
        const person = who(roomId, key)
        return person.name || '#' + person.tag
      })
    }
  }
  const names = (calls.get(roomId) || []).map((person) => who(roomId, person.key).name)
  return {
    entries: liveEntries.list,
    people: found.peopleOf(liveEntries.list, names),
    marks: live.marks || [],
    tasks: [],
    agenda: agendaOf(callIds.get(roomId))?.agenda || null
  }
}

export function feedFound() {
  const callId = callIds.get(roomId)
  if (!roomId || !callId || live.callId !== callId || secureOf(roomId)) return
  found.live(roomId, callId, foundContext())
}

export function mountPeople() {
  bus.on('rooms', ({ rooms: list }) => {
    for (const room of listOf(list)) if (room && typeof room === 'object') rooms.set(room.id, room)
    if (roomId) render()
  })
  bus.on('members', (message) => {
    members.set(
      message.roomId,
      listOf(message.members).filter((member) => member && typeof member === 'object')
    )
    if (lobby && lobby.roomId === message.roomId) lobby.handle?.update(othersIn(message.roomId))
    if (message.roomId === roomId) render()
  })

  // ms is how long each has been in, so `at` is when they joined
  bus.on('call', ({ roomId: id, people: sent, callId = null, callMs = null, mine: yours }) => {
    // a list of people that isn't one (a bug's, or a modified app's) is nobody, not a dead call
    const people = listOf(sent).filter((person) => person && typeof person === 'object')
    const mine = listOf(yours).filter((device) => device && typeof device === 'object')
    const mineBefore = devices.get(id) || []
    devices.set(id, mine)
    if (callId) callIds.set(id, callId)
    if (callId && id === roomId) {
      afterCall.joined(id, callId) // remembered, in case Capy stops before the call ends
      startCanvas(id, callId)
      startNotes(id, callId)
    }
    // The call's own clock, which stays put when whoever started it leaves
    if (callMs !== null) callBegan.set(id, Date.now() - callMs)
    const now = Date.now()
    const before = calls.get(id) || []
    const unlinkedSeen = unlinkedShown.get(id) ?? 0
    unlinkedShown.set(id, unlinkedIn(id))
    // hand: ms since they raised it, or null; handAt puts the hands in order
    const list = people.map((person) => ({
      ...person,
      at: now - (Number.isFinite(person.ms) ? person.ms : 0),
      handAt: Number.isFinite(person.hand) ? now - person.hand : null
    }))
    calls.set(id, list)
    // someone you took out of the call is gone from it here: now it is true
    for (const [pending, name] of removing) {
      const [room, key] = pending.split(' ')
      if (room !== id || people.some((person) => person.key === key)) continue
      removing.delete(pending)
      toast(t('{name} is out of this call. They can join the next one', { name }))
    }
    callChanged(id, people, { here: id === roomId, mine })
    if (id === roomId) trackConnections()
    if (id === roomId) followLoad(people.find((person) => person.me))
    if (lobby && lobby.roomId === id) lobby.handle?.update(othersIn(id))
    if (id !== roomId) return
    // A hand went up: everyone hears it, whoever raised it too; not the hands up when you join
    const raised = (person) => person.handAt !== null && person.handAt !== undefined
    const newHand = list.some(
      (person) => raised(person) && !raised(before.find((old) => old.key === person.key) || {})
    )
    if (before.length > 0 && newHand) handUp()
    syncOthers(list)
    attempt(() => syncRecorders(list))
    // A camera that went off: its decoder starts over at a keyframe next time
    for (const person of before) {
      const now = list.find((next) => next.key === person.key)
      if (person.video && !now?.video) videoPlayer?.forget(person.key)
      if (person.screen && !now?.screen) screenPlayer?.forget(person.key)
    }
    // Someone started sharing: their screen takes the stage once, unless you pinned or folded
    syncGuests()
    const same =
      before.length === list.length &&
      before.every(
        (person, i) =>
          person.key === list[i].key &&
          !!person.video === !!list[i].video &&
          !!person.screen === !!list[i].screen &&
          !!person.recording === !!list[i].recording &&
          (person.handAt === null) === (list[i].handAt === null) &&
          (person.group ?? null) === (list[i].group ?? null) &&
          !!person.unheard === !!list[i].unheard &&
          (person.quality?.level || null) === (list[i].quality?.level || null)
      ) &&
      // your other devices' tiles, and how many in it have no link to you
      mineBefore.length === mine.length &&
      mineBefore.every((device, i) => !!device.video === !!mine[i].video) &&
      unlinkedSeen === unlinkedIn(id)
    if (same) showSpeaking()
    else scheduleRender()
  })
}

// ms into the call on its own clock: what the Decision and Task buttons mark
export function callMoment() {
  return Math.max(0, Date.now() - (callBegan.get(roomId) ?? callStart()))
}

// When the call started: whoever has been in it longest
export function callStart() {
  let start = joinedAt
  for (const person of calls.get(roomId) || []) start = Math.min(start, person.at)
  return start
}

export function who(id, key) {
  const me = getMe()
  if (me && key === me.key) return { ...me, me: true }
  const member = (members.get(id) || []).find((person) => person.key === key)
  return member || { key, tag: tagOf(key), name: null, look: 0 }
}

// The people in your call: the others, longest in first, then you. In a break, your group's
export function people() {
  const list = calls.get(roomId) || []
  const breakout = breakoutOf(roomId)
  const others = list
    .filter((person) => !person.me)
    .filter((person) => !breakout || person.group === breakout.mine)
    .sort((a, b) => a.at - b.at)
    .map((person) => ({ ...who(roomId, person.key), ...person, me: false }))
  const me = getMe()
  const mine = list.find((person) => person.me)
  const handAt = mine?.handAt ?? null
  const myself = {
    me: true,
    speaking: talking,
    video: !!camera,
    screen: !!screenStream,
    handAt,
    quality: mine?.quality || null,
    group: mine?.group ?? null
  }
  return me ? [...others, { ...me, ...myself }] : others
}

// The raised hands in your call, first raised first: [{ ...person, n }]
export function hands() {
  return people()
    .filter((person) => person.handAt !== null && person.handAt !== undefined)
    .sort((a, b) => a.handAt - b.handAt)
    .map((person, i) => ({ ...person, n: i + 1 }))
}

export function myHand() {
  return (calls.get(roomId) || []).some((person) => person.me && person.handAt !== null)
}

// The room's owner or an admin runs the call, and may end it for everyone
export function amOwner() {
  return (members.get(roomId) || []).some(
    (person) => person.me && (person.role === 'owner' || person.role === 'admin')
  )
}

// Whether you may mute, lower the hand of or remove this person (the worker's `runs`)
export function runsFor(key) {
  return (members.get(roomId) || []).some((person) => person.key === key && person.runs)
}

export function tileOf(key) {
  return root.querySelector(`[data-tile="${window.CSS.escape('person:' + key)}"]`)
}

export function nameOf(key) {
  const person = who(roomId, key)
  return person.name || '#' + (person.tag || tagOf(key))
}

// In a break you hear only the people of your group
export function hearsNow(id, key) {
  const breakout = breakoutOf(id)
  if (!breakout) return true
  const person = (calls.get(id) || []).find((item) => item.key === key)
  return !!person && person.group === breakout.mine
}

// The green borders: who is talking now, as each person's own voice detector says
export function showSpeaking() {
  if (!roomId) return
  for (const person of people()) {
    const card = root.querySelector(`[data-tile="${window.CSS.escape('person:' + person.key)}"]`)
    card?.classList.toggle('is-speaking', !!person.speaking)
  }
  ;(devices.get(roomId) || []).forEach((device, i) => {
    const card = root.querySelector(`[data-tile="device:${i}"]`)
    card?.classList.toggle('is-speaking', device.speaking === true)
  })
}
