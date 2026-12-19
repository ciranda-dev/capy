// The first run goes into Capy first, and what keeps the
// account safe comes after, as one quiet card in the sidebar's card slot (where the update card,
// the AppImage card and the reach card go), never a modal, a toast or anything over the messages:
// - Save your 24 words, the first time this identity has a room here (made or joined; a message
//   is sent in one), or "Checked your paper?" once Settings showed them and three weren't checked.
//   Later brings it back in 7 days, then every 30, and at once when a second device is added
// - Lock Capy when it opens, where no lock is set; then Add a device, on the device that keeps the
//   words while the account has one. Each once the card before is settled and 3 days after the
//   first run; Later brings it back in 30 days
// Each has Don't remind me. The rules and where each stands are js/reminders.js's, kept on this
// device per identity; nothing here carries a word, and nothing goes to the worker or a peer. It
// waits while another card holds the slot, the tour runs, a call is on or rings, or a secure room
// is on screen; the collapsed rail shows nothing of it (it isn't urgent)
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
const AGAIN_MS = 30000 // a Later's end, a call that ended: looked at again this often

// others: the cards that hold the slot before this one (the update, the AppImage, the reach card,
// the ask cards); while one shows, this one waits
export function mountNudges({ others = [], now = Date.now } = {}) {
  const card = h('div', { class: 'side__update side__update--nudge', role: 'region' })
  card.hidden = true
  let shown = null // the card drawn: 'save' | 'check' | 'lock' | 'device'
  let call = false
  let touring = false
  let lock = null // { set, touch } once main says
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
            lockSet: lock ? lock.set : true, // nothing about the lock until main says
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

  // Whether a lock is set here (a PIN, or Touch ID picked), and whether Touch ID can be asked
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

  // Looked at again whenever what it waits on may have changed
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
  // A lock picked or a PIN set in Settings: asked again
  settings.onChange('lock', () => {
    lock = null
    again()
  })
  router.onView((name) => {
    if (name === 'main' && lock) lock = null // back from Settings, where a lock may have been set
  })
  // The other cards come and go: this one waits for them, and never stacks with them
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
