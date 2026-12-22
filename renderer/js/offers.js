import * as bus from './bus.js'
import { onMe } from './me.js'
import { attempt, each, listOf, numberOf, safely, textOf } from './safe.js'

let offers = []
const listeners = new Set()

export function cleanOffer(raw) {
  if (!raw || typeof raw !== 'object') throw new TypeError('an offer is not an object')
  if (!['contact', 'dm', 'room'].includes(raw.kind)) {
    throw new TypeError('an offer of no known kind')
  }
  if (typeof raw.from?.key !== 'string' || !raw.from.key) {
    throw new TypeError('an offer from no one')
  }
  const invite = raw.invite || {}
  return {
    id: textOf(raw.id, 100),
    kind: raw.kind,
    at: numberOf(raw.at, 0),
    from: { key: textOf(raw.from?.key, 300), name: textOf(raw.from?.name, 100) },
    text: textOf(raw.text, 1000),
    invite: {
      invite: textOf(invite.invite, 600),
      secure: invite.secure === true,
      name: textOf(invite.name, 200),
      photo: textOf(invite.photo, 64 * 1024)
    }
  }
}

bus.on(
  'contact-offers',
  safely((message) => {
    offers = each(listOf(message?.offers), cleanOffer)
    for (const fn of [...listeners]) attempt(() => fn(offers))
  })
)

onMe((me) => {
  if (me) return bus.send('get-contact-offers')
  offers = []
  for (const fn of [...listeners]) attempt(() => fn(offers))
})

export function onOffers(fn) {
  listeners.add(fn)
  fn(offers)
  return () => listeners.delete(fn)
}
