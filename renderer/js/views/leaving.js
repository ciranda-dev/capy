import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import * as reminders from '../reminders.js'
import { getMe, onMe } from '../me.js'
import { t } from '../i18n.js'
import { attempt, safely } from '../safe.js'

export const LATER = 300
export const SLOW_MS = 30000

export const onThisDevice = () =>
  ({ darwin: t('on this Mac'), win32: t('on this PC') })[window.bridge?.platform] ||
  t('on this computer')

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
let run = null

export function mount(element) {
  splash = element
  bus.on('error', (message) => {
    if (run && message?.request === 'logout') attempt(() => fail(message.message), null)
  })
  onMe((me) => {
    if (run && me === false) attempt(() => done(), null)
  })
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
      if (run) return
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

function sub() {
  let line = splash.querySelector('.splash__sub')
  if (!line) {
    line = el('p', 'splash__sub')
    status().after(line)
  }
  return line
}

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
