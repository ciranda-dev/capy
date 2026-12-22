import * as bus from './bus.js'
import { getMe } from './me.js'
import { request } from './request.js'
import { listOf } from './safe.js'

const terms = new Map()
const names = new Map()
const asked = new Set()

const keep = ({ roomId, terms: sent }) => {
  terms.set(
    roomId,
    listOf(sent).filter((term) => typeof term === 'string')
  )
}

bus.on('glossary', keep)
bus.on('glossary-set', keep)

bus.on('members', ({ roomId, members }) => {
  names.set(
    roomId,
    listOf(members)
      .map((member) => member?.name)
      .filter((name) => typeof name === 'string' && name)
  )
})

bus.on('error', ({ request: type, roomId }) => {
  if (type === 'get-glossary') asked.delete(roomId)
})

export function glossaryOf(roomId) {
  if (!asked.has(roomId)) {
    asked.add(roomId)
    bus.send('get-glossary', { roomId })
  }
  return terms.get(roomId) || []
}

// what the speech model is told to expect, most wanted first: the prompt keeps only the start
export function hintsFor(roomId) {
  const mine = getMe()?.name
  return [
    ...new Set([...(mine ? [mine] : []), ...glossaryOf(roomId), ...(names.get(roomId) || [])])
  ]
}

export function setTerm(roomId, term, deleted = false) {
  return request('set-glossary-term', { roomId, term, deleted }, 'glossary-set')
}
