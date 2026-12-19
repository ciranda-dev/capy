// Who reacted. A reaction chip that the pointer rests on for a moment, or that has
// the keyboard's focus, shows a small card over its row: the emoji, big, and everyone who
// reacted with it (you first), each with their avatar and name; a long list scrolls. The card
// sits above the whole row (below it when there's no room), so it never covers a chip and a
// click still toggles yours; it stays while the pointer moves onto it. The message's More
// menu opens the same card with every emoji at once, until Esc or a click elsewhere.
// The list draws its chips again whenever the room changes, so the card keeps a message and
// an emoji, not an element: after each redraw (syncWho) it finds its chip again and
// refreshes, or closes when that reaction or message is gone. Touch and pen don't hover: a
// tap is a click.
import { t, capital } from '../../i18n.js'
import { getMe, tagOf } from '../../me.js'
import { lookOf } from '../../ui/avatar.js'
import { h, personAvatar } from './dom.js'
import { reactionName, reactionArt } from './capy.js'
import { reactionsOf, peopleOf, isMe } from './reactions.js'
import { attempt, each, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

const DELAY = 300 // ms the pointer rests on a chip before the card shows
const LINGER = 150 // ms to move from the chip onto the card before it goes

let list = null // the message list, whose chips these are
let roomOf = () => null // the room on screen
// The card on screen: { element, body (the More menu's: every emoji), room, id, emoji (null:
// every emoji), via ('hover', 'focus' or 'menu'), anchor (its chip, or the row), onClick }
let card = null
let timer = null // the card showing after DELAY, or going after LINGER

// element: the message list (ol.messages); room(): the room it shows
export function mountWho(element, room) {
  list = element
  roomOf = room
  document.addEventListener('pointerover', safely(onOver))
  document.documentElement.addEventListener(
    'pointerleave',
    safely(() => {
      clearTimeout(timer)
      if (card?.via === 'hover') closeWho()
    })
  )
  list.addEventListener(
    'focusin',
    safely((event) => {
      const chip = chipAt(event.target)
      if (chip?.matches(':focus-visible')) show(chip, 'focus')
    })
  )
  list.addEventListener(
    'focusout',
    safely((event) => {
      const chip = chipAt(event.target)
      if (!chip || card?.via !== 'focus') return
      // a redraw takes the chip away too, and syncWho() focuses the new one
      setTimeout(
        safely(() => {
          if (card?.via === 'focus' && card.anchor === chip && chip.isConnected) closeWho()
        }),
        0
      )
    })
  )
  list.addEventListener('scroll', safely(place))
  window.addEventListener('resize', safely(closeWho))
  window.addEventListener('keydown', safely(onKey), true)
}

export function openWho(room, id) {
  try {
    openCard(room, id)
  } catch (err) {
    report(err)
    attempt(closeWho)
  }
}

function openCard(room, id) {
  const row = rowOf(id)
  if (!row || reactionsOf(room, id).length === 0) return
  closeWho()
  const body = h('div', { class: 'who__body', tabindex: '0' }) // the keyboard scrolls it
  const element = h(
    'div',
    { class: 'who who--all', role: 'dialog', 'aria-label': t('Reactions') },
    body
  )
  const onClick = safely((event) => {
    if (!element.contains(event.target)) closeWho()
  })
  card = { element, body, room, id, emoji: null, via: 'menu', anchor: row, onClick }
  row.scrollIntoView({ block: 'nearest' })
  document.body.append(element)
  fill()
  place()
  setTimeout(
    safely(() => {
      if (card?.element === element) document.addEventListener('click', onClick)
    }),
    0
  )
  body.focus({ preventScroll: true })
}

export function closeWho() {
  clearTimeout(timer)
  if (!card) return
  if (card.onClick) document.removeEventListener('click', card.onClick)
  card.element.remove()
  card = null
}

// After the list was drawn again: the card follows its chip, shows what changed, or goes
export function syncWho() {
  try {
    sync()
  } catch (err) {
    report(err)
    attempt(closeWho)
  }
}

function sync() {
  if (!card) return
  if (card.room !== roomOf()) return closeWho()
  const row = rowOf(card.id)
  const anchor = card.emoji === null ? row : chipIn(row, card.emoji)
  if (!anchor) return closeWho()
  const refocus = card.via === 'focus' && card.anchor !== anchor && !card.anchor.isConnected
  card.anchor = anchor
  fill()
  if (!card) return
  place()
  if (refocus) anchor.focus({ preventScroll: true })
}

function onOver(event) {
  if (event.pointerType !== 'mouse') return
  if (card?.element.contains(event.target)) {
    clearTimeout(timer) // on its way onto the card
    return
  }
  if (card?.via === 'menu') return // it stays until Esc or a click elsewhere
  const chip = chipAt(event.target)
  if (chip) return hover(chip)
  clearTimeout(timer) // a card about to show doesn't
  if (card?.via === 'hover') timer = setTimeout(safely(closeWho), LINGER)
}

function hover(chip) {
  clearTimeout(timer)
  if (card && same(chip)) {
    card.anchor = chip
    return
  }
  // from one chip to the next, the card moves at once
  if (card) {
    show(chip, 'hover')
    return
  }
  timer = setTimeout(
    safely(() => show(chip, 'hover')),
    DELAY
  )
}

function show(chip, via) {
  clearTimeout(timer)
  const room = roomOf()
  if (!room || !chip.isConnected) return
  if (card && same(chip)) {
    card.anchor = chip
    if (via === 'focus') card.via = via
    return
  }
  closeWho()
  const element = h('div', { class: 'who', role: 'tooltip' })
  const id = chip.closest('.reactions').dataset.message
  card = { element, body: null, room, id, emoji: chip.dataset.emoji, via, anchor: chip }
  document.body.append(element)
  fill()
  place()
}

function same(chip) {
  return (
    card.emoji === chip.dataset.emoji && card.id === chip.closest('.reactions')?.dataset.message
  )
}

// Esc closes the card; the More menu's gives the focus back to its message
function onKey(event) {
  if (event.key !== 'Escape' || !card) return
  const { via, id } = card
  if (via !== 'hover') event.stopPropagation()
  closeWho()
  if (via === 'menu') bubbleOf(id)?.focus({ preventScroll: true })
}

function fill() {
  const { element, body, room, id, emoji } = card
  const reactions = reactionsOf(room, id).filter(
    (reaction) => emoji === null || reaction.emoji === emoji
  )
  if (reactions.length === 0) return closeWho()
  const groups = each(
    reactions,
    (reaction) => group(room, reaction),
    () => brokenItem('div', 'who__group')
  )
  if (body) {
    body.replaceChildren(...groups) // its scroll and focus stay
    return
  }
  const scrolled = element.querySelector('.who__people')?.scrollTop || 0
  element.replaceChildren(...groups)
  const people = element.querySelector('.who__people')
  if (people) people.scrollTop = scrolled
}

function group(room, reaction) {
  const name = reactionName(reaction.emoji)
  const art = reactionArt(reaction.emoji)
  const people = peopleOf(room, reaction)
  return h(
    'section',
    { class: 'who__group' },
    h(
      'div',
      { class: 'who__head' },
      h(
        'span',
        { class: art ? 'who__emoji who__capy' : 'who__emoji', 'aria-hidden': 'true' },
        art || reaction.emoji
      ),
      h(
        'span',
        { class: 'who__about' },
        name !== reaction.emoji ? h('span', { class: 'who__what' }, capital(name)) : null,
        h(
          'span',
          { class: 'who__count' },
          people.length === 1 ? t('1 person') : t('{count} people', { count: people.length })
        )
      )
    ),
    h(
      'ul',
      { class: 'who__people', role: 'list' },
      each(
        people,
        (key) => person(room, key),
        () => brokenItem('li', 'who__person')
      )
    )
  )
}

function person(room, key) {
  const me = isMe(room, key)
  const known = room.members.get(key) || (me ? getMe() : null)
  const tag = known?.tag || tagOf(key)
  const name = me ? t('You') : known?.name || null
  return h(
    'li',
    { class: me ? 'who__person who__person--me' : 'who__person' },
    personAvatar({ key, name: known?.name || tag, look: known?.look ?? lookOf(key), size: 24 }),
    h('span', { class: name ? 'who__name' : 'who__name mono' }, name || '#' + tag),
    name && !me ? h('span', { class: 'who__tag mono' }, '#' + tag) : null
  )
}

// Above the row (below it when there’s no room), centred on the chip, inside the list; it
// goes once its row scrolls out of the list
function place() {
  if (!card || !card.anchor.isConnected) return
  const { element, anchor } = card
  const box = (anchor.closest('.reactions') || anchor).getBoundingClientRect()
  const view = list.getBoundingClientRect()
  if (box.bottom < view.top || box.top > view.bottom) return closeWho()
  const at = anchor.getBoundingClientRect()
  const width = element.offsetWidth
  const height = element.offsetHeight
  // over the messages, not the sidebar, when the list is wide enough
  const min = Math.max(8, view.left + 8)
  const max = Math.min(window.innerWidth, view.right) - width - 8
  const left = Math.max(8, Math.min(Math.max(min, at.left + at.width / 2 - width / 2), max))
  const above = box.top - height - 6
  element.style.left = left + 'px'
  element.style.top =
    (above > 8 ? above : Math.min(box.bottom + 6, window.innerHeight - height - 8)) + 'px'
}

function chipAt(target) {
  const chip = target?.closest?.('.reaction[data-emoji]')
  return chip && list?.contains(chip) ? chip : null
}

function rowOf(id) {
  return list?.querySelector(`.reactions[data-message="${window.CSS.escape(id)}"]`) || null
}

function chipIn(row, emoji) {
  return row?.querySelector(`.reaction[data-emoji="${window.CSS.escape(emoji)}"]`) || null
}

function bubbleOf(id) {
  return list?.querySelector(`.bubble[data-id="${window.CSS.escape(id)}"]`) || null
}
