// How many people a room's call takes at once (workers/lib/seats.js): the worker says it with who is in the call (a technical bound of 64, a secure room its own capacity, 2 to 16). A call is full for you while you're not in it and it has as many as it takes: its Join is off and says why, and every way into it (the ring, the room's call button, a meeting's Join, the lobby) says so instead
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'

const limits = new Map() // room id -> how many its call takes
const people = new Map() // room id -> who is in its call, as the worker last said

const yours = new Set() // rooms whose call another device of yours is in
// room id -> how many in its call have no link to this device, as the people this device has in the call say (the worker's presence.js unlinked): counted, never a tile
const unlinked = new Map()

bus.on('call', ({ roomId, people: list = [], limit, mine = [], unlinked: count }) => {
  if (Number.isInteger(limit) && limit > 0) limits.set(roomId, limit)
  people.set(roomId, list || [])
  if (Array.isArray(mine) && mine.length > 0) yours.add(roomId)
  else yours.delete(roomId)
  unlinked.set(roomId, Number.isInteger(count) && count > 0 ? Math.min(count, limit || count) : 0)
})

// how many people in the room's call have no link to this device (0 when all have)
export function unlinkedIn(roomId) {
  return unlinked.get(roomId) || 0
}

// { count, limit } when the room's call has no seat for you, else null. `list`: who is in it, when the caller has a newer list than the last one heard here. A call another device of yours is in keeps your seat (a second device takes none)
export function fullOf(roomId, list = people.get(roomId) || []) {
  const limit = limits.get(roomId)
  if (!limit || yours.has(roomId) || list.some((person) => person.me || person.mine)) return null
  const count = new Set(list.map((person) => person.key)).size
  return count >= limit ? { count, limit } : null
}

export function fullText({ count, limit }) {
  return t('This call is full · {count} of {limit}', { count, limit })
}

// The call's header after its clock: everyone in it, you included, then how many of them have no link to this device, so it never counts as if everyone were connected. `people`: the others this device has in the call, as the worker said ('call')
export function headcount(people, unlinked = 0) {
  const count = ((Array.isArray(people) ? people.length : 0) || 1) + unlinked
  const line = t('{count} in call', { count })
  if (unlinked === 0) return line
  return line + ' · ' + t('{count} not connected to you', { count: unlinked })
}

// How the call's media goes, as this device measures its links (quality.relayed): straight to the others, or through the team's blind relay for some or all of them, which carries it encrypted and can't read it. With someone in the call who has no link to this device, it never says "peer to peer"
export function routeLabel(people, unlinked = 0) {
  const others = (Array.isArray(people) ? people : []).filter((person) => person && !person.me)
  const relayed = others.filter((person) => person.quality?.relayed === true).length
  if (relayed === 0 && unlinked > 0) return t('end-to-end encrypted')
  if (relayed === 0) return t('end-to-end encrypted, peer to peer')
  return relayed === others.length
    ? t('end-to-end encrypted, through a relay')
    : t('end-to-end encrypted, some of it through a relay')
}
