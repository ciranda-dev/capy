// A log out holds the window until the worker answers. Log out and Log out and erase run in the
// worker for seconds (every room's Autobase closed, and for an erase every core purged and the
// store compacted), so:
// - the click: the confirm's button turns busy at once and nothing in the dialog answers
//   (settings/dialog.js `hold`); 'leaving' tells the views (a call is left here, as on quit) and
//   the worker gets its `logout`
// - LATER ms on, the splash comes back over the whole window as a cover (`splash--leaving`, the
//   theme's backdrop, the capybara awake by its puddle) with what is happening and what stays; the
//   rest of the window is inert, the router goes nowhere but the first screen, and no shortcut or
//   app menu command reaches a view. Nothing closes it: it lifts when the worker says nobody is
//   signed in, over the first screen. A log out the worker finishes sooner never shows it
// - SLOW_MS on, its quiet line says it is taking longer than usual (on an erase, that a run cut
//   short finishes at the next start: workers/lib/erase.js writes its plan first)
// - the worker's { type: 'error', request: 'logout' }: the cover turns into a still card (the one
//   "Capy couldn't start" uses, views/boot-card.js) saying what went wrong in the worker's words,
//   that nothing went, with Back to Capy and Try again
import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import * as reminders from '../reminders.js'
import { getMe, onMe } from '../me.js'
import { t } from '../i18n.js'
import { attempt, safely } from '../safe.js'

export const LATER = 300 // ms: the busy button answers the click; the cover comes only after it
export const SLOW_MS = 30000

// With its preposition, which Portuguese joins to the word ("neste Mac")
export const onThisDevice = () =>
  ({ darwin: t('on this Mac'), win32: t('on this PC') })[window.bridge?.platform] ||
  t('on this computer')

// What the cover says, for each way of leaving: 'logout' (the words device's Log out: the rooms
// stay here), 'erase' (Log out and erase) and 'leave' (a linked device's Log out, which erases)
const COPY = {
  logout: () => ({
    status: t('Logging out…'),
    sub: t('Your rooms stay here for when you log in again.'),
    slow: t('Taking longer than usual…'),
    failed: t('Couldn’t log out'),
    safe: t('You’re still logged in {where}.', { where: onThisDevice() })
  }),
  erase: () => ({
    status: t('Erasing this account’s copy {where}…', { where: onThisDevice() }),
    sub: t('Your rooms stay with the people in them and on your other devices.'),
    slow: t('Taking longer than usual. If Capy is cut short, it finishes this at its next start.'),
    failed: t('Couldn’t erase this computer’s copy'),
    safe: t('Nothing was removed and you’re still logged in {where}.', { where: onThisDevice() })
  }),
  leave: () => ({
    status: t('Leaving your account {where}…', { where: onThisDevice() }),
    sub: t('This device’s copy is being erased. Your account stays on your other devices.'),
    slow: t('Taking longer than usual. If Capy is cut short, it finishes this at its next start.'),
    failed: t('Couldn’t log out'),
    safe: t('Nothing was removed and you’re still logged in {where}.', { where: onThisDevice() })
  })
}

const INERT = ['app', 'report-strip', 'worker-strip', 'toasts']

let splash = null
let run = null // the log out under way: { kind, erase, held, key, cover, timers… }

// app.js hands it the splash, once
export function mount(element) {
  splash = element
  bus.on('error', (message) => {
    if (run && message?.request === 'logout') attempt(() => fail(message.message), null)
  })
  onMe((me) => {
    if (run && me === false) attempt(() => done(), null)
  })
  // Nothing reaches a view by the keyboard while the cover is up, but its card's own buttons
  for (const type of ['keydown', 'keyup']) {
    window.addEventListener(
      type,
      (event) => {
        if (!run) return
        event.stopPropagation()
        const own = splash?.contains(event.target)
        if (!own || !['Tab', 'Enter', ' '].includes(event.key)) event.preventDefault()
      },
      true
    )
  }
}

export function isLeaving() {
  return run !== null
}

// The app quits while it runs: the closing screen takes the splash as it is (the worker's shutdown
// finishes or picks up what it was doing), with nothing of the cover's words left on it
export function quit() {
  if (run) {
    clear()
    closeConfirm()
  }
  if (!splash) return
  card()?.remove()
  splash.querySelector('.splash__sub')?.remove()
  splash.classList.remove('splash--leaving', 'splash--failed')
}

// Starts the log out: kind 'logout' | 'erase' | 'leave'; held: what the confirm's `hold` answered
export function leave({ kind = 'logout', held = null, slowMs = SLOW_MS } = {}) {
  if (run) return
  const erase = kind !== 'logout'
  run = { kind, erase, held, slowMs, key: getMe()?.key || null, covered: false, timers: [] }
  attempt(() => events.emit('leaving', { erase }), null)
  router.hold(['onboarding'])
  send()
  if (!splash) return
  run.timers.push(setTimeout(() => attempt(cover, null), LATER))
}

function send() {
  run.timers.push(setTimeout(() => attempt(slow, null), run.slowMs))
  bus.send('logout', run.erase ? { erase: true } : {})
}

function clear() {
  for (const timer of run.timers) clearTimeout(timer)
  run.timers = []
}

function copy() {
  return COPY[run.kind]()
}

function closeConfirm() {
  attempt(() => run.held?.close(), null)
  run.held = null
}

// The cover over the whole window: the splash, awake, with what is happening
function cover() {
  if (!run || !splash) return
  closeConfirm()
  run.covered = true
  card()?.remove()
  splash.classList.remove('splash--hidden', 'splash--failed', 'splash--error', 'splash--closing')
  splash.classList.add('splash--leaving')
  const words = copy()
  status().textContent = words.status
  sub().textContent = words.sub
  for (const id of INERT) document.getElementById(id)?.setAttribute('inert', '')
  splash.tabIndex = -1
  attempt(() => splash.focus({ preventScroll: true }), null)
}

function slow() {
  if (!run || !splash) return
  sub().textContent = copy().slow
}

// The worker said why it couldn't: the still card, with Back to Capy and Try again
function fail(message) {
  clear()
  if (!splash) {
    end(false)
    return
  }
  if (!run.covered) cover()
  const words = copy()
  splash.classList.add('splash--failed')
  status().textContent = ''
  const box = el('div', 'boot-card')
  box.setAttribute('role', 'alert')
  box.append(
    el('h1', 'boot-card__title', words.failed),
    el(
      'p',
      'boot-card__text',
      t(typeof message === 'string' && message ? message : 'Something went wrong. Try again.')
    ),
    el('p', 'boot-card__text boot-card__text--quiet', words.safe)
  )
  const back = button(t('Back to Capy'), 'btn btn--quiet')
  back.addEventListener(
    'click',
    safely(() => end(false))
  )
  const again = button(t('Try again'), 'btn btn--primary')
  again.addEventListener(
    'click',
    safely(() => {
      card()?.remove()
      splash.classList.remove('splash--failed')
      const next = copy()
      status().textContent = next.status
      sub().textContent = next.sub
      attempt(() => splash.focus({ preventScroll: true }), null)
      send()
    })
  )
  const actions = el('div', 'actions boot-card__actions')
  actions.append(back, again)
  box.append(actions)
  splash.append(box)
  attempt(() => again.focus({ preventScroll: true }), null)
}

// Nobody is signed in: the first screen is on under the cover, which lifts
function done() {
  const { key } = run
  if (key) attempt(() => reminders.forget(key), null)
  end(true)
}

function end(ok) {
  const covered = run.covered
  clear()
  closeConfirm()
  run = null
  router.hold(null)
  for (const id of INERT) document.getElementById(id)?.removeAttribute('inert')
  if (splash && covered) {
    splash.classList.add('splash--hidden')
    card()?.remove()
    setTimeout(() => {
      if (run) return // another one started meanwhile
      splash.classList.remove('splash--leaving', 'splash--failed')
      status().textContent = ''
      sub().textContent = ''
    }, 300)
  }
  attempt(() => events.emit('leaving-ended', { ok }), null)
}

function status() {
  return splash.querySelector('#splash-status')
}

// The quiet line under the status, made the first time it is needed
function sub() {
  let line = splash.querySelector('.splash__sub')
  if (!line) {
    line = el('p', 'splash__sub')
    status().after(line)
  }
  return line
}

// The failure's card (the splash's own child: boot-card.js puts its own there only while booting)
function card() {
  return (
    [...(splash?.children || [])].find((child) => child.classList.contains('boot-card')) || null
  )
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function button(label, className) {
  const node = el('button', className, label)
  node.type = 'button'
  return node
}
