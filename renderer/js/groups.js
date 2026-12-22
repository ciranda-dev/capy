import * as settings from './settings.js'
import { attempt, textOf } from './safe.js'

export const PERSONAL = 'personal'

let groups = []
// the rooms the extension has looked up: one it hasn't is shown apart, neither personal nor an organization's
let placed = new Set()
let shares = new Map()
let shown = ''
let roomIds = ''
const groupListeners = new Set()
const roomListeners = new Set()

export function setGroups(list, known = new Set(), shared = new Map()) {
  groups = list
  placed = known
  shares = shared
  const key = JSON.stringify([
    list.map((group) => [group.id, group.name, [...group.rooms].sort()]),
    [...known].sort(),
    [...shared.keys()].sort().map((roomId) => [roomId, shared.get(roomId)])
  ])
  if (key === shown) return
  shown = key
  for (const fn of groupListeners) attempt(fn)
}

export function isPlaced(roomId) {
  return placed.has(roomId)
}

export function onGroups(fn) {
  groupListeners.add(fn)
  return () => groupListeners.delete(fn)
}

export function hasGroups() {
  return groups.length > 0
}

export function groupOf(roomId) {
  return groups.find((group) => group.rooms.has(roomId)) ?? null
}

export function sharedOf(roomId) {
  return shares.get(roomId) ?? null
}

export function orgOf(roomId, key) {
  const org = shares.get(roomId)?.people?.[key]
  return textOf(org, 100)
}

export function sections(rooms) {
  if (groups.length === 0) return null
  const loose = rooms.filter((room) => !placed.has(room.id))
  const personal = rooms.filter((room) => placed.has(room.id) && !groupOf(room.id))
  return [
    ...(loose.length > 0 ? [{ id: null, group: null, rooms: loose }] : []),
    { id: PERSONAL, group: null, rooms: personal },
    ...groups.map((group) => ({
      id: group.id,
      group,
      rooms: rooms.filter((room) => placed.has(room.id) && group.rooms.has(room.id))
    }))
  ]
}

export function isCollapsed(id) {
  return (settings.get('collapsedGroups') || []).includes(id)
}

export function setCollapsed(id, collapsed) {
  const others = (settings.get('collapsedGroups') || []).filter((other) => other !== id)
  settings.set('collapsedGroups', collapsed ? [...others, id] : others)
}

export function noteRooms(rooms) {
  const ids = rooms
    .map((room) => room.id)
    .sort()
    .join('\n')
  if (ids === roomIds) return
  roomIds = ids
  for (const fn of roomListeners) attempt(fn)
}

export function listedIds() {
  return roomIds ? roomIds.split('\n') : []
}

export function onRoomIds(fn) {
  roomListeners.add(fn)
  return () => roomListeners.delete(fn)
}
