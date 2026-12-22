import * as bus from '../../bus.js'
import { t } from '../../i18n.js'

const limits = new Map()
const people = new Map()

const yours = new Set()
const unlinked = new Map()

bus.on('call', ({ roomId, people: list = [], limit, mine = [], unlinked: count }) => {
  if (Number.isInteger(limit) && limit > 0) limits.set(roomId, limit)
  people.set(roomId, list || [])
  if (Array.isArray(mine) && mine.length > 0) yours.add(roomId)
  else yours.delete(roomId)
  unlinked.set(roomId, Number.isInteger(count) && count > 0 ? Math.min(count, limit || count) : 0)
})

export function unlinkedIn(roomId) {
  return unlinked.get(roomId) || 0
}

export function fullOf(roomId, list = people.get(roomId) || []) {
  const limit = limits.get(roomId)
  if (!limit || yours.has(roomId) || list.some((person) => person.me || person.mine)) return null
  const count = new Set(list.map((person) => person.key)).size
  return count >= limit ? { count, limit } : null
}

export function isHuddle(people) {
  return people.some((person) => person?.huddle === true)
}

export function fullText({ count, limit }) {
  return t('This call is full · {count} of {limit}', { count, limit })
}

export function headcount(people, unlinked = 0) {
  const count = ((Array.isArray(people) ? people.length : 0) || 1) + unlinked
  const line = t('{count} in call', { count })
  if (unlinked === 0) return line
  return line + ' · ' + t('{count} not connected to you', { count: unlinked })
}

export function routeLabel(people, unlinked = 0) {
  const others = (Array.isArray(people) ? people : []).filter((person) => person && !person.me)
  const relayed = others.filter((person) => person.quality?.relayed === true).length
  if (relayed === 0 && unlinked > 0) return t('end-to-end encrypted')
  if (relayed === 0) return t('end-to-end encrypted, peer to peer')
  return relayed === others.length
    ? t('end-to-end encrypted, through a relay')
    : t('end-to-end encrypted, some of it through a relay')
}
