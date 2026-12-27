import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { icon } from '../../ui/icons.js'
import { t, lang } from '../../i18n.js'
import { getMe } from '../../me.js'
import { CATEGORIES, searchEmoji, nameOf as emojiName, toneOf } from '../../data/emoji.js'
import { CAPY, searchCapy, nameOf as capyName } from '../../data/capy.js'
import { canDraw } from '../../ui/emoji-support.js'
import { h } from './dom.js'
import { capyElement, capyIdOf, reactionArt, reactionName } from './capy.js'
import { nameOf } from './state.js'
import { attempt, each, listOf, numberOf, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { COUNT } from '../../limits.js'
import { toast } from '../../ui/toast.js'

const QUICK = ['👍', '❤️', '😂', '🎉', '🔥', '👀', '😮', '🙏']
const NAMED = 10
const RECENT_MAX = 16

let pop = null

export function reactionsOf(room, id) {
  return listOf(room?.reactions?.[id]).filter(
    (reaction) => reaction && typeof reaction === 'object' && typeof reaction.emoji === 'string'
  )
}

export function toggleReaction(room, id, emoji) {
  const all = reactionsOf(room, id)
  const mine = all.some((reaction) => reaction.emoji === emoji && reaction.mine)
  if (!mine && all.filter((reaction) => reaction.mine).length >= COUNT.reactionsPerMessage) {
    toast(
      t('A message takes up to {count} of your reactions', { count: COUNT.reactionsPerMessage })
    )
    return
  }
  bus.send('set-reaction', { roomId: room.id, messageId: id, emoji, on: !mine })
  if (!mine && capyIdOf(emoji) === null) remember(emoji)
}

export function reactionRow(room, message) {
  try {
    return drawRow(room, message)
  } catch (err) {
    report(err)
    return null
  }
}

function drawRow(room, message) {
  const list = reactionsOf(room, message.id)
  if (list.length === 0) return null
  const row = h('div', {
    class: 'reactions',
    role: 'group',
    'aria-label': t('Reactions'),
    dataset: { message: message.id }
  })
  const chips = each(
    list,
    (reaction) => {
      const art = reactionArt(reaction.emoji)
      const chip = h(
        'button',
        {
          type: 'button',
          class: reaction.mine ? 'reaction reaction--mine' : 'reaction',
          'aria-pressed': String(!!reaction.mine),
          'aria-label': labelOf(room, reaction),
          dataset: { emoji: reaction.emoji }
        },
        h(
          'span',
          { class: art ? 'reaction__emoji reaction__capy' : 'reaction__emoji' },
          art || reaction.emoji
        ),
        h('span', { class: 'reaction__count' }, String(numberOf(reaction.count, 0)))
      )
      chip.addEventListener(
        'click',
        safely(() => toggleReaction(room, message.id, reaction.emoji))
      )
      return chip
    },
    () => brokenItem('span', 'reaction')
  )
  row.append(...chips)
  const add = h(
    'button',
    {
      type: 'button',
      class: 'reaction reaction--add',
      'aria-label': t('Add a reaction'),
      title: t('Add a reaction')
    },
    icon('smilePlus')
  )
  add.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      openReactions(add, room, message.id)
    })
  )
  row.append(add)
  return row
}

export function isMe(room, key) {
  return key === getMe()?.key || attempt(() => !!room.members.get(key)?.me, false)
}

export function peopleOf(room, reaction) {
  const keys = listOf(reaction?.keys).filter((key) => typeof key === 'string')
  return [...keys.filter((key) => isMe(room, key)), ...keys.filter((key) => !isMe(room, key))]
}

function labelOf(room, reaction) {
  const people = peopleOf(room, reaction)
  const emoji = reactionName(reaction.emoji)
  if (people.length === 0) return emoji
  return people.length === 1
    ? t('{name} reacted with {emoji}', { name: whoOf(room, people), emoji })
    : t('{names} reacted with {emoji}', { names: whoOf(room, people), emoji })
}

function whoOf(room, people) {
  const names = people.map((key) => (isMe(room, key) ? t('You') : nameOf(room, key)))
  if (names.length > NAMED) {
    return t('{names} and {count} more', {
      names: names.slice(0, NAMED).join(', '),
      count: names.length - NAMED
    })
  }
  if (names.length === 1) return names[0]
  return t('{first} and {second}', { first: names.slice(0, -1).join(', '), second: names.at(-1) })
}

export function openReactions(anchor, room, id) {
  try {
    openPanel(anchor, room, id)
  } catch (err) {
    report(err)
    attempt(closeReactions)
  }
}

function openPanel(anchor, room, id) {
  closeReactions()
  const mine = new Set(
    reactionsOf(room, id)
      .filter((reaction) => reaction.mine)
      .map((reaction) => reaction.emoji)
  )
  const choose = (emoji) => {
    toggleReaction(room, id, emoji)
    closeReactions()
    anchor.focus?.({ preventScroll: true })
  }
  const tone = () => Number(settings.get('emojiTone')) || 0
  const reactionButton = (emoji) => {
    const id = capyIdOf(emoji)
    const art = id === null ? null : capyElement(id)
    const toned = id === null ? toneOf(emoji, tone()) : emoji
    const shown = id === null && !canDraw(toned) ? emoji : toned
    const name = id === null ? emojiName(emoji) || emoji : capyName(id)
    const button = h(
      'button',
      {
        type: 'button',
        class: art ? 'react-pop__emoji react-pop__capy' : 'react-pop__emoji',
        'aria-label': name,
        title: name,
        'aria-pressed': String(mine.has(shown))
      },
      art || shown
    )
    button.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        choose(shown)
      })
    )
    return button
  }
  const more = h(
    'button',
    {
      type: 'button',
      class: 'react-pop__emoji react-pop__more',
      'aria-label': t('More emoji'),
      title: t('More emoji'),
      'aria-expanded': 'false'
    },
    icon('plus')
  )
  const quick = h('div', { class: 'react-pop__quick' }, ...QUICK.map(reactionButton), more)
  const search = h('input', {
    class: 'input input--sm input--search react-pop__search',
    type: 'search',
    placeholder: t('Search emoji'),
    'aria-label': t('Search emoji'),
    autocomplete: 'off',
    spellcheck: 'false'
  })
  const grid = h('div', { class: 'react-pop__grid' })
  const all = h('div', { class: 'react-pop__all', hidden: true }, search, grid)
  const element = h(
    'div',
    { class: 'react-pop', role: 'dialog', 'aria-label': t('React to this message') },
    quick,
    all
  )
  const fill = () => {
    const query = search.value.trim()
    if (query) {
      const found = [
        ...searchCapy(query).map((item) => 'capy:' + item.id),
        ...searchEmoji(query)
          .map((item) => item.char)
          .filter(canDraw)
      ]
      grid.replaceChildren(
        ...(found.length
          ? [h('div', { class: 'react-pop__chars' }, ...found.map(reactionButton))]
          : [h('p', { class: 'react-pop__none' }, t('No emoji or Capy for “{query}”.', { query }))])
      )
      return
    }
    const recent = listOf(settings.get('recentEmoji')).filter((item) => typeof item === 'string')
    const sections = recent.length ? [[t('Recent'), recent.slice(0, 8)]] : []
    sections.push([t('Capy'), CAPY.map((item) => 'capy:' + item.id)])
    for (const category of CATEGORIES) {
      sections.push([category.name, category.emoji.map((e) => e.char).filter(canDraw)])
    }
    grid.replaceChildren(
      ...sections.flatMap(([title, chars]) => [
        h('h3', { class: 'react-pop__heading' }, title.toLocaleUpperCase(lang)),
        h('div', { class: 'react-pop__chars' }, ...chars.map(reactionButton))
      ])
    )
  }
  const anchorBox = anchor.getBoundingClientRect()
  more.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      const expanded = all.hidden
      all.hidden = !expanded
      more.setAttribute('aria-expanded', String(expanded))
      if (expanded) {
        fill()
        search.focus()
      }
      place(element, anchorBox)
    })
  )
  search.addEventListener('input', safely(fill))
  search.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      grid.querySelector('.react-pop__emoji')?.click()
    })
  )
  document.body.append(element)
  place(element, anchorBox)

  const onKey = safely((event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    closeReactions()
    anchor.focus?.({ preventScroll: true })
  })
  const onClick = safely((event) => {
    if (!element.contains(event.target)) closeReactions()
  })
  document.addEventListener('keydown', onKey, true)
  setTimeout(
    safely(() => document.addEventListener('click', onClick)),
    0
  )
  pop = {
    element,
    close() {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('click', onClick)
      element.remove()
    }
  }
  quick.querySelector('button').focus({ preventScroll: true })
}

export function closeReactions() {
  if (!pop) return
  pop.close()
  pop = null
}

function place(element, box) {
  const width = element.offsetWidth
  const height = element.offsetHeight
  const left = Math.min(
    Math.max(8, box.left + box.width / 2 - width / 2),
    window.innerWidth - width - 8
  )
  const above = box.top - height - 8
  element.style.left = left + 'px'
  element.style.top =
    (above > 8 ? above : Math.min(box.bottom + 8, window.innerHeight - height - 8)) + 'px'
}

function remember(char) {
  const recent = listOf(settings.get('recentEmoji')).filter((item) => item !== char)
  recent.unshift(char)
  settings.set('recentEmoji', recent.slice(0, RECENT_MAX))
}
