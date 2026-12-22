import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { listOf } from '../../safe.js'
import { fullOf, isHuddle, unlinkedIn } from '../call/limit.js'
import { joinMode, myAsk } from '../call/asks.js'
import { h, personAvatar } from './dom.js'
import { nameOf } from './state.js'

const FACES = 4
let bar = null

export function mountHuddle(element) {
  bar = element
}

export function renderHuddle(room) {
  if (!bar) return
  const people = listOf(room.call)
  const shown = !room.banned && isHuddle(people) && !people.some((person) => person?.me)
  const names = shown
    ? people.map((person) => (person.mine ? t('you') : nameOf(room, person.key)))
    : []
  const members = room.members instanceof Map ? room.members : new Map()
  const looks = people.map((person) => [
    members.get(person.key)?.photo,
    members.get(person.key)?.look
  ])
  // only Join when you can: the header says why not (ask, asked, denied or full)
  const open =
    joinMode(room.id).mode === 'join' && !myAsk(room.id)?.asking && !fullOf(room.id, people)
  const key = JSON.stringify([room.id, t('Huddle'), names, looks, open])
  if (bar.dataset.key === key) return
  bar.dataset.key = key
  bar.hidden = !shown
  if (!shown) return bar.replaceChildren()
  const faces = people.slice(0, FACES).map((person) => {
    const member = members.get(person.key)
    return personAvatar({
      key: person.key,
      photo: member?.photo,
      name: member?.name || nameOf(room, person.key),
      look: member?.look ?? 0,
      size: 26
    })
  })
  const more = people.length - FACES
  const join = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--join btn--sm huddle__join',
      'aria-label': t('Join the huddle, {count} in it', {
        count: people.length + unlinkedIn(room.id)
      })
    },
    icon('headphones'),
    t('Join')
  )
  join.addEventListener('click', () => events.emit('open-call', { roomId: room.id, huddle: true }))
  bar.replaceChildren(
    h('span', { class: 'huddle__icon' }, icon('headphones')),
    h(
      'span',
      { class: 'huddle__faces', 'aria-hidden': 'true' },
      ...faces,
      more > 0 ? h('span', { class: 'huddle__more mono' }, '+' + more) : ''
    ),
    h(
      'span',
      { class: 'huddle__text' },
      h('strong', { class: 'huddle__label' }, t('Huddle')),
      h('span', { class: 'huddle__names' }, names.join(', '))
    ),
    open ? join : ''
  )
}
