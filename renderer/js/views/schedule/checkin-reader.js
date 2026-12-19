// The answers to a check-in, one person at a time, with who the room is still waiting for
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { h, personAvatar, iconButton } from '../chat/dom.js'
import { t, arrowStep } from '../../i18n.js'
import { attempt, each, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { person } from './state.js'
import {
  MAX_SHOWN_LINES,
  FIELDS,
  asked,
  onCheckins,
  changed,
  progress,
  ordered
} from './checkin-state.js'

const SHOWN_WAITING = 5

const shown = new Map() // 'room:meeting@date' -> the key of the person on the card

function nameOf(roomId, key) {
  const who = person(roomId, key)
  return who.me ? t('You') : textOf(who.name, 100) || '#' + textOf(who.tag, 20)
}

function faceOf(roomId, key, size) {
  return attempt(() => {
    const who = person(roomId, key)
    return personAvatar({
      key: textOf(who.key, 300),
      photo:
        typeof who.photo === 'string' && who.photo.startsWith('data:image/')
          ? who.photo
          : undefined,
      name: textOf(who.name, 100) || textOf(who.tag, 20),
      look: Number.isInteger(who.look) ? who.look : 0,
      size
    })
  }, null)
}

// never a throw, and never anything but strings
export function refOf(ctx) {
  const none = { roomId: '', meetingId: '', occurrence: '', title: '' }
  if (!ctx || typeof ctx !== 'object') return none
  return attempt(
    () => ({
      ...ctx,
      roomId: textOf(ctx.roomId, 300),
      meetingId: textOf(ctx.meetingId, 300),
      occurrence: textOf(ctx.occurrence, 300),
      title: textOf(ctx.title, 300)
    }),
    none
  )
}

function refKey({ roomId, meetingId, occurrence }) {
  return roomId + ':' + meetingId + '@' + occurrence
}

// "Check-in · 3 of 4": going who filled theirs, or everyone who did when no one is going yet
export function summary(found, { short = false } = {}) {
  const total = found.going.length
  const done = total - found.waiting.length
  if (short) {
    if (total > 0) return t('Check-in · {done} of {total}', { done, total })
    return t('Check-in · {count} in', { count: found.filled.size })
  }
  if (total > 0) return t('{done} of {total} going have filled theirs', { done, total })
  if (found.filled.size === 0) return t('Nobody has filled theirs yet')
  return found.filled.size === 1
    ? t('1 person has filled theirs')
    : t('{count} people have filled theirs', { count: found.filled.size })
}

// `inCall`: a call is going, so the offer to skip it is to leave it
export function reader(ctx, { inCall = false } = {}) {
  ctx = refOf(ctx)
  const id = refKey(ctx)
  const element = h('section', {
    class: 'checkin-reader' + (inCall ? ' is-compact' : ''),
    'aria-label': t('Daily check-in answers')
  })
  const head = h('header', { class: 'checkin-reader__head' })
  const card = h('div', {
    class: 'checkin-card',
    tabindex: '0',
    role: 'group',
    'aria-label': t('Check-in of one person')
  })
  const nav = h('div', { class: 'checkin-nav' })
  const foot = h('div', { class: 'checkin-foot' })
  element.append(head, card, nav, foot)

  function draw() {
    try {
      drawParts()
    } catch (err) {
      report(err)
      head.replaceChildren()
      card.classList.add('is-empty')
      card.replaceChildren(brokenItem('p', 'checkin-card__empty'))
      nav.replaceChildren()
      foot.replaceChildren()
    }
  }

  function drawParts() {
    const found = progress(ctx.roomId, ctx.meetingId, ctx.occurrence)
    const keys = ordered(ctx.roomId, found.filled)
    let at = keys.indexOf(shown.get(id))
    if (at === -1) at = 0
    if (keys.length > 0) shown.set(id, keys[at])

    head.replaceChildren(
      h('span', { class: 'checkin-reader__eyebrow mono' }, t('ANSWERS')),
      h('span', { class: 'checkin-reader__count' }, summary(found))
    )

    if (keys.length === 0) {
      card.classList.add('is-empty')
      card.replaceChildren(
        h('p', { class: 'checkin-card__empty' }, t('Nobody has filled theirs yet.')),
        h(
          'p',
          { class: 'checkin-card__hint' },
          t('Answers show here, one person at a time, as soon as they are saved.')
        )
      )
    } else {
      card.classList.remove('is-empty')
      card.replaceChildren(
        ...attempt(
          () => personCard(ctx, found.filled.get(keys[at])),
          [brokenItem('p', 'checkin-card__empty')]
        )
      )
    }

    const previous = iconButton('chevronLeft', t('Previous person'), {
      class: 'btn btn--sm btn--icon btn--quiet checkin-nav__btn',
      disabled: keys.length < 2
    })
    const next = iconButton('chevronRight', t('Next person'), {
      class: 'btn btn--sm btn--icon btn--quiet checkin-nav__btn',
      disabled: keys.length < 2
    })
    const go = safely((step) => {
      shown.set(id, keys[(at + step + keys.length) % keys.length])
      draw()
      card.focus({ preventScroll: true })
    })
    previous.addEventListener('click', () => go(-1))
    next.addEventListener('click', () => go(1))
    nav.replaceChildren(
      previous,
      h(
        'span',
        { class: 'checkin-nav__at mono', 'aria-live': 'polite' },
        keys.length ? t('{n} of {total}', { n: at + 1, total: keys.length }) : '0'
      ),
      next
    )
    element.dataset.keys = keys.join(',')
    element.dataset.at = String(at)

    foot.replaceChildren(...attempt(() => footer(ctx, found, { inCall }), []))
  }

  element.addEventListener(
    'keydown',
    safely((event) => {
      if (event.target.closest('button')) return
      const step = arrowStep(event.key)
      if (step) {
        event.preventDefault()
        nav.querySelectorAll('button')[step === 1 ? 1 : 0]?.click()
      }
    })
  )
  draw()
  const off = onCheckins(() => {
    if (element.isConnected) draw()
    else off()
  })
  return element
}

function personCard(ctx, entry) {
  const name = nameOf(ctx.roomId, entry.key)
  const top = h(
    'div',
    { class: 'checkin-card__who' },
    faceOf(ctx.roomId, entry.key, 32),
    h('span', { class: 'checkin-card__name' }, name)
  )
  const body = h('div', { class: 'checkin-card__body' })
  for (const [field, label] of FIELDS) {
    const lines = entry[field] ? entry[field].split('\n').slice(0, MAX_SHOWN_LINES) : []
    const section = h(
      'div',
      {
        class: 'checkin-card__field' + (field === 'blockers' && lines.length ? ' is-blocked' : '')
      },
      h('h3', { class: 'checkin-card__label mono' }, label().toUpperCase())
    )
    if (lines.length === 0) {
      section.append(
        // never "nothing in the way", which nobody wrote
        h('p', { class: 'checkin-card__none' }, t('Nothing written'))
      )
    } else if (field === 'blockers') {
      const list = h('ul', { class: 'checkin-card__points' })
      list.append(
        ...each(
          lines,
          (line, i) => blocker(ctx, entry, line, entry.made?.[i] === true),
          () => brokenItem('li')
        )
      )
      section.append(list)
    } else {
      section.append(h('p', { class: 'checkin-card__text' }, entry[field]))
    }
    body.append(section)
  }
  return [top, body]
}

function blocker(ctx, entry, text, made) {
  const key = refKey(ctx) + ':' + entry.key + ':' + text
  if (made) asked.delete(key)
  const done = made || asked.has(key)
  const button = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm checkin-task' + (done ? ' is-done' : ''),
      disabled: done,
      'aria-label': done
        ? t('Task made: {task}', { task: text })
        : t('Make a task: {task}', { task: text })
    },
    icon(done ? 'check' : 'plus'),
    h('span', {}, done ? t('Task made') : t('Make a task'))
  )
  button.addEventListener(
    'click',
    safely(() => {
      asked.add(key)
      button.disabled = true
      bus.send('make-blocker-task', {
        roomId: ctx.roomId,
        meetingId: ctx.meetingId,
        occurrence: ctx.occurrence,
        key: entry.key,
        text
      })
      toast(t('Added to the room’s tasks'))
      changed()
    })
  )
  return h('li', {}, h('span', { class: 'checkin-card__point' }, text), button)
}

function footer(ctx, found, { inCall }) {
  if (found.complete) {
    const note = h(
      'p',
      { class: 'checkin-foot__note' },
      icon('check'),
      h(
        'span',
        {},
        inCall
          ? t('Everyone who is going has filled theirs. You can leave the call; nobody has to.')
          : t(
              'Everyone who is going has filled theirs. Read them here and skip the call, or join it.'
            )
      )
    )
    if (!inCall) return [note]
    const leave = h(
      'button',
      { type: 'button', class: 'btn btn--sm btn--quiet checkin-foot__skip' },
      t('Skip the call')
    )
    leave.addEventListener(
      'click',
      safely(() => events.emit('leave-call'))
    )
    return [note, leave]
  }
  if (found.waiting.length > 0) {
    const people = each(found.waiting.slice(0, SHOWN_WAITING), (key) => faceOf(ctx.roomId, key, 22))
    const more = found.waiting.length - SHOWN_WAITING
    const names = found.waiting.map((key) => nameOf(ctx.roomId, key)).join(', ')
    return [
      h('span', { class: 'checkin-foot__label' }, t('Waiting for')),
      h(
        'span',
        { class: 'checkin-foot__people', title: names },
        ...people,
        more > 0 ? h('span', { class: 'checkin-foot__more mono' }, '+' + more) : null
      ),
      h('span', { class: 'checkin-foot__names' }, names)
    ]
  }
  return [
    h('p', { class: 'checkin-foot__note is-quiet' }, t('Waiting for people to say they are going.'))
  ]
}
