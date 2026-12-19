// The first-run tour: once a new identity is in, Capy points at the
// six things to know, one at a time, and hands out the Explorer badge at the end. Started with
// events.emit('start-tour') (Settings can replay it); finishing or skipping sets tourDone.
// Targets are elements with data-tour="…"; a step whose target isn't on screen is skipped.
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { h, svg } from './dom.js'
import { capyArt } from './art.js'
import { fitLabel } from '../../ui/fit.js'
import { t, arrowStep, rtl, liveWords } from '../../i18n.js'
import { getMe } from '../../me.js'
import { recordOf } from '../../reminders.js'

// The words still to save on this device: a new identity's, made here by the first run
function wordsAhead() {
  const me = getMe()
  const state = me && me.words !== false ? recordOf(me.key)?.words?.state : null
  return state === 'new' || state === 'later'
}

const SHORTCUT = window.bridge?.platform === 'darwin' ? '⌘K' : 'Ctrl+K'

const STEPS = liveWords(() => [
  {
    target: 'rooms',
    title: t('Your rooms live here'),
    body: t('Every room you make or join shows up in this list. A number means new messages.')
  },
  {
    target: 'new-room',
    title: t('Start a room'),
    body: t('Press + to make a room for a meeting, then send its invite.')
  },
  {
    target: 'search',
    title: t('Find any room fast'),
    body: t('Type to filter your rooms. {shortcut} jumps here from anywhere.', {
      shortcut: SHORTCUT
    })
  },
  {
    target: 'copy-invite',
    title: t('Invite people'),
    body: t(
      'Copy the invite and send it any way you like. Whoever has it gets in as soon as a member’s Capy is online.'
    )
  },
  {
    target: 'composer',
    title: t('Write to the room'),
    body: t(
      'Agendas, links, follow-ups: write here and press Enter. Only the people in the room can read your messages; Capy’s blind peer keeps an encrypted copy, so they arrive even while you’re offline.'
    )
  },
  {
    target: 'settings',
    title: t('Make it yours'),
    body: t('Your profile, your 24 words and the privacy switches live in Settings.'),
    // a new identity's, whose words the sidebar will ask to save (js/reminders.js)
    remind: t(
      'Your name, the privacy switches and your 24 words, the only way back into this account, live in Settings. Capy will remind you to save the words once you have a room.'
    )
  }
])

const GAP = 16 // between the target and the card
const MARGIN = 16 // between the card and the window's edge

let tour = null

export function initTour() {
  events.on('start-tour', start)
}

function targetOf(step) {
  const element = document.querySelector(`[data-tour="${step.target}"]`)
  if (!element) return null
  const box = element.getBoundingClientRect()
  const onScreen =
    box.width > 0 &&
    box.height > 0 &&
    box.bottom > 0 &&
    box.right > 0 &&
    box.top < window.innerHeight &&
    box.left < window.innerWidth
  return onScreen ? element : null
}

function start() {
  if (tour) return
  const steps = STEPS.filter(targetOf)

  const spot = h('div', { class: 'tour__spot', 'aria-hidden': 'true' })
  // The same stepper as the onboarding cards: "Step 2 of 6" and one segment per step
  const count = h('span', { class: 'ob-stepper__count' })
  const dots = h('div', { class: 'ob-stepper__dots', 'aria-hidden': 'true' })
  const heading = h('h2', { class: 'tour__title', id: 'tour-title' })
  const body = h('p', { class: 'tour__body', id: 'tour-body' })
  // The standard's wizard row at the default size: Skip tour quiet at the
  // far start, Back a secondary, Next one flat primary, nothing translucent on the card (the
  // Windows tester's grey Próximo)
  const back = h('button', { class: 'btn', type: 'button', onclick: () => move(-1) }, t('Back'))
  // The button keeps the width of its longest label, so the card's row doesn't move
  const nextLabel = fitLabel([t('Next'), t('Finish'), t('Finish tour')])
  const next = h('button', {
    class: 'btn btn--primary tour__next',
    type: 'button',
    onclick: () => move(1)
  })
  next.append(nextLabel.element)
  const skip = h(
    'button',
    { class: 'btn btn--quiet tour__skip', type: 'button', onclick: () => end() },
    t('Skip tour')
  )
  const card = h(
    'div',
    {
      class: 'tour__card',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'tour-title',
      'aria-describedby': 'tour-body'
    },
    h('div', { class: 'ob-stepper' }, count, dots),
    h('div', { class: 'tour__head' }, h('span', { class: 'tour__capy' }, svg(capyArt())), heading),
    body,
    h(
      'div',
      { class: 'actions actions--wizard actions--tight' },
      h('span', { class: 'actions__start' }, skip),
      back,
      next
    )
  )
  const root = h('div', { class: 'tour' }, spot, card)
  document.body.append(root)

  tour = {
    root,
    spot,
    card,
    count,
    heading,
    body,
    dots,
    back,
    next,
    nextLabel,
    skip,
    steps,
    index: 0,
    target: null,
    returnFocus: document.activeElement,
    observer: new window.ResizeObserver(() => place())
  }
  window.addEventListener('resize', place)
  document.addEventListener('keydown', onKey, true)

  if (steps.length === 0) return reward()
  show(0, 1)
  requestAnimationFrame(() => root.classList.add('is-open'))
}

// Show step i; if its target went away meanwhile, keep going in the same direction
function show(i, direction) {
  const { steps } = tour
  while (i >= 0 && i < steps.length && !targetOf(steps[i])) i += direction
  if (i >= steps.length) return reward()
  if (i < 0) i = 0
  tour.index = i
  const step = steps[i]
  tour.observer.disconnect()
  tour.target = targetOf(step)
  if (tour.target) tour.observer.observe(tour.target)

  tour.count.textContent = t('Step {step} of {total}', { step: i + 1, total: steps.length })
  tour.heading.textContent = step.title
  tour.body.textContent = step.remind && wordsAhead() ? step.remind : step.body
  tour.dots.replaceChildren(
    ...steps.map((_, k) =>
      h('span', { class: 'ob-stepper__dot' + (k === i ? ' is-now' : k < i ? ' is-past' : '') })
    )
  )
  tour.back.hidden = i === 0
  tour.nextLabel.show(i === steps.length - 1 ? t('Finish') : t('Next'))
  tour.card.classList.remove('tour__card--reward')
  place()
  tour.next.focus({ preventScroll: true })
}

function move(direction) {
  if (!tour) return
  if (tour.rewarding) return end()
  const i = tour.index + direction
  if (i >= tour.steps.length) return reward()
  if (i < 0) return
  show(i, direction)
}

// Spotlight around the target, card beside it: right, below, left or above, whichever fits
function place() {
  if (!tour || tour.rewarding || !tour.target) return
  const box = tour.target.getBoundingClientRect()
  const pad = 6
  Object.assign(tour.spot.style, {
    left: box.left - pad + 'px',
    top: box.top - pad + 'px',
    width: box.width + pad * 2 + 'px',
    height: box.height + pad * 2 + 'px'
  })
  tour.spot.hidden = false

  const card = tour.card.getBoundingClientRect()
  const W = window.innerWidth
  const H = window.innerHeight
  const clampX = (x) => Math.min(Math.max(MARGIN, x), W - card.width - MARGIN)
  const clampY = (y) => Math.min(Math.max(MARGIN, y), H - card.height - MARGIN)
  let left
  let top
  // Beside the target on the side the reading goes to: the right, or the left right to left
  const fitsRight = box.right + GAP + card.width + MARGIN <= W
  const fitsLeft = box.left - GAP - card.width >= MARGIN
  const beside = rtl ? fitsLeft : fitsRight
  const other = rtl ? fitsRight : fitsLeft
  if (beside) {
    left = rtl ? box.left - GAP - card.width : box.right + GAP
    top = clampY(box.top + box.height / 2 - card.height / 2)
  } else if (box.bottom + GAP + card.height + MARGIN <= H) {
    left = clampX(box.left + box.width / 2 - card.width / 2)
    top = box.bottom + GAP
  } else if (other) {
    left = rtl ? box.right + GAP : box.left - GAP - card.width
    top = clampY(box.top + box.height / 2 - card.height / 2)
  } else {
    left = clampX(box.left + box.width / 2 - card.width / 2)
    top = clampY(box.top - GAP - card.height)
  }
  tour.card.style.left = left + 'px'
  tour.card.style.top = top + 'px'
}

// The end: the Explorer badge, in the middle of the screen
function reward() {
  tour.rewarding = true
  tour.observer.disconnect()
  tour.target = null
  tour.spot.hidden = true
  tour.root.classList.add('is-open', 'tour--reward')
  tour.card.classList.add('tour__card--reward')
  tour.count.textContent = t('Badge unlocked')
  tour.heading.textContent = t('Explorer')
  tour.body.textContent = t('You know your way around. Make a room and invite people to meet.')
  tour.dots.replaceChildren()
  tour.card.prepend(
    h(
      'div',
      { class: 'tour__prize', 'aria-hidden': 'true' },
      h('span', { class: 'tour__badge' }, 'E'),
      h('span', { class: 'tour__prize-capy' }, svg(capyArt()))
    )
  )
  tour.back.hidden = true
  tour.skip.hidden = true
  tour.nextLabel.show(t('Finish tour'))
  tour.card.style.left = ''
  tour.card.style.top = ''
  tour.next.focus({ preventScroll: true })
}

function end() {
  if (!tour) return
  settings.set('tourDone', true)
  setTimeout(() => events.emit('tour-ended')) // once its card is gone (the note waits for it)
  tour.observer.disconnect()
  window.removeEventListener('resize', place)
  document.removeEventListener('keydown', onKey, true)
  const { root, returnFocus } = tour
  tour = null
  root.classList.add('is-leaving')
  setTimeout(() => root.remove(), 180)
  if (returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true })
}

function onKey(event) {
  if (!tour) return
  if (event.key === 'Escape') {
    event.preventDefault()
    return end()
  }
  if (arrowStep(event.key) === 1 || (event.key === 'Enter' && event.target.tagName !== 'BUTTON')) {
    event.preventDefault()
    return move(1)
  }
  if (arrowStep(event.key) === -1) {
    event.preventDefault()
    return move(-1)
  }
  if (event.key === 'Tab') {
    // Focus stays in the card
    const focusable = [...tour.card.querySelectorAll('button')].filter(
      (b) => !b.hidden && !b.disabled
    )
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (!tour.card.contains(document.activeElement)) {
      event.preventDefault()
      first.focus()
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }
}
