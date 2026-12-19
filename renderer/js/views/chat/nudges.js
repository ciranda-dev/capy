import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as router from '../../router.js'
import * as settings from '../../settings.js'
import * as reminders from '../../reminders.js'
import { getMe, onMe } from '../../me.js'
import { t, onLanguage } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { attempt, safely } from '../../safe.js'
import { getDevices, onDevices, askDevices } from '../settings/device-list.js'
import { backupCheckedAt } from '../settings/ui.js'
import { isProtecting } from './secure.js'
import { rooms } from './state.js'
import { h } from './dom.js'

const bridge = window.bridge
const AGAIN_MS = 30000

export function mountNudges({ others = [], now = Date.now } = {}) {
  const card = h('div', { class: 'side__update side__update--nudge', role: 'region' })
  card.hidden = true
  let shown = null
  let call = false
  let touring = false
  let lock = null
  let devicesAsked = false

  function slotTaken() {
    return others.some((other) => other && !other.hidden && other.childElementCount > 0)
  }

  function hasRoom() {
    for (const room of rooms.values()) if (room && room.name !== null && !room.secure) return true
    return false
  }

  function check() {
    const me = getMe()
    const record = me ? reminders.recordOf(me.key) : null
    const want =
      record && !blocked()
        ? reminders.nextNudge({
            record,
            now: now(),
            checked: Boolean(backupCheckedAt(me.key)),
            shown: Boolean(reminders.shownAt(me.key)),
            linked: me.words === false,
            hasRoom: hasRoom(),
            lockSet: lock ? lock.set : true,
            devices: Array.isArray(getDevices()) ? getDevices().length : null
          })
        : null
    if (record && !lock) askLock()
    if (record && !devicesAsked && me.words !== false) {
      devicesAsked = true
      askDevices()
    }
    if (want === shown) return
    shown = want
    if (want) draw(want)
    else card.hidden = true
  }

  function blocked() {
    return (
      slotTaken() ||
      touring ||
      Boolean(document.querySelector('.tour')) ||
      call ||
      Boolean(document.querySelector('.ring:not([hidden])')) ||
      isProtecting() ||
      router.currentView() !== 'main'
    )
  }

  let asking = false
  async function askLock() {
    if (asking) return
    asking = true
    const pin = bridge.pinStatus ? await bridge.pinStatus().catch(() => null) : null
    const touch = Boolean(
      bridge.canPromptTouchID && (await bridge.canPromptTouchID().catch(() => false))
    )
    lock = { set: pin?.set === true || settings.lock() === 'touchid', touch }
    asking = false
    check()
  }

  const COPY = {
    save: () => ({
      icon: 'key',
      title: t('Save your 24 words'),
      body: t(
        'Now you have a room, keep the key to it: your 24 words are the only way back into this account if this computer is lost or wiped. Nobody can reset them, not even us. It takes a minute, on paper.'
      ),
      go: t('Save my words'),
      open: { tab: 'recovery', intent: 'reveal' }
    }),
    check: () => ({
      icon: 'key',
      title: t('Checked your paper?'),
      body: t(
        'You’ve seen your 24 words. Type three of them from your paper once and Capy stops reminding you.'
      ),
      go: t('Check 3 words'),
      open: { tab: 'recovery', intent: 'check' }
    }),
    lock: () => ({
      icon: 'lock',
      title: t('Lock Capy when it opens'),
      body: lock?.touch
        ? t(
            'Capy opens straight into your rooms. Touch ID or a six-digit PIN can ask first, for a shared desk or a lost laptop. It locks Capy on this computer; it doesn’t encrypt the files on disk.'
          )
        : t(
            'Capy opens straight into your rooms. A six-digit PIN can ask first, for a shared desk or a lost laptop. It locks Capy on this computer; it doesn’t encrypt the files on disk.'
          ),
      go: t('Lock Capy'),
      open: { tab: 'privacy', intent: 'lock' }
    }),
    device: () => ({
      icon: 'devices',
      title: t('Capy on your other devices'),
      body: t(
        'Add this account to your laptop or phone from here, without typing the words there. Your rooms come over while both are open.'
      ),
      go: t('Add a device'),
      open: { tab: 'devices', intent: 'add' }
    })
  }

  function draw(which) {
    const copy = COPY[which]()
    const kind = which === 'save' || which === 'check' ? 'words' : which
    const act = (fn) =>
      safely(() => {
        const me = getMe()
        if (!me) return
        fn(me.key)
        shown = null
        card.hidden = true
        check()
      })
    const go = h('button', { type: 'button', class: 'btn btn--primary' }, copy.go)
    go.addEventListener(
      'click',
      act(() => events.emit('open-settings', copy.open))
    )
    const later = h('button', { type: 'button', class: 'btn' }, t('Later'))
    later.addEventListener(
      'click',
      act((key) => reminders.putOff(key, kind, now()))
    )
    const never = h(
      'button',
      { type: 'button', class: 'btn btn--quiet btn--sm side__update-anyway' },
      t('Don’t remind me')
    )
    never.addEventListener(
      'click',
      act((key) => reminders.turnAway(key, kind))
    )
    card.dataset.nudge = which
    card.setAttribute('aria-label', copy.title)
    card.replaceChildren(
      h(
        'div',
        { class: 'side__update-head' },
        h('span', { class: 'side__update-tile' }, icon(copy.icon)),
        h(
          'div',
          { class: 'side__update-who' },
          h('span', { class: 'side__update-title' }, copy.title)
        )
      ),
      h('p', { class: 'side__update-body' }, copy.body),
      h('div', { class: 'actions actions--fill side__update-actions' }, go, later),
      never
    )
    card.hidden = false
  }

  const again = () => setTimeout(() => attempt(check, null), 0)
  for (const type of ['rooms', 'identity']) bus.on(type, again)
  onMe(again)
  onDevices((list) => {
    const me = getMe()
    if (me && Array.isArray(list)) reminders.sawDevices(me.key, list.length, now())
    again()
  })
  events.on('call-state', (state) => {
    call = Boolean(state)
    again()
  })
  events.on('start-tour', () => {
    touring = true
    again()
  })
  events.on('tour-ended', () => {
    touring = false
    again()
  })
  events.on('secure-state', again)
  router.onView(again)
  for (const key of ['nudges', 'backupChecked', 'wordsShown']) settings.onChange(key, again)
  settings.onChange('lock', () => {
    lock = null
    again()
  })
  router.onView((name) => {
    if (name === 'main' && lock) lock = null
  })
  if (typeof MutationObserver === 'function') {
    const watch = new MutationObserver(again)
    const what = { attributes: true, attributeFilter: ['hidden'], childList: true }
    for (const other of others) if (other) watch.observe(other, what)
  }
  setInterval(() => attempt(check, null), AGAIN_MS)
  onLanguage(() => {
    if (shown) draw(shown)
  })

  return { card, check }
}
