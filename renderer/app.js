// Boots the window: starts the worker, keeps the splash up until the worker says who is
// using this device, then opens onboarding (no identity) or the chats. Each view lives in
// js/views/ and only talks to the worker (js/bus.js) and to other views (js/events.js).
import * as bus from './js/bus.js'
import * as events from './js/events.js'
import * as router from './js/router.js'
import * as settings from './js/settings.js'
import * as languageSwitch from './js/language-switch.js'
import * as autoUpdate from './js/auto-update.js'
import { t, words, lang } from './js/i18n.js'
import { onMe, getMe, getState } from './js/me.js'
import { lockMethod } from './js/lock.js'
import { lockScreen } from './js/views/lock.js'
import { pinDialog } from './js/views/settings/lock.js'
import * as onboarding from './js/views/onboarding.js'
import * as chat from './js/views/chat.js'
import * as call from './js/views/call.js'
import * as notes from './js/views/notes.js'
import * as schedule from './js/views/schedule.js'
import * as settingsView from './js/views/settings.js'
import * as errors from './js/errors.js'
import * as reportStrip from './js/views/feedback/strip.js'
import * as workerStrip from './js/views/worker-strip.js'
import * as bootCard from './js/views/boot-card.js'
import * as updateChain from './js/views/update-chain.js'
import { mountContextMenu } from './js/contextmenu.js'
import { attempt } from './js/safe.js'
import { cleanStatus } from './js/views/settings/about.js'
import * as drafts from './js/views/chat/drafts.js'
import * as leaving from './js/views/leaving.js'

// The modules loaded and this file runs: js/boot-guard.js says so on the splash otherwise
window.capyStarted = true

const bridge = window.bridge
const splash = document.getElementById('splash')
const splashShownAt = Date.now()
const card = bootCard.mount(splash)
// After an update, the newest version goes in before the rooms show
const chain = updateChain.mount(splash, { skip: () => bus.send('update-chain-skip') })
// A log out covers the window with the splash until the worker answers (views/leaving.js)
attempt(() => leaving.mount(splash))
let booted = false
let closing = false
let signedOut = false // nobody was signed in, last the worker said

// The shell's own labels (index.html), then the theme and the words for the main process
for (const element of document.querySelectorAll('[aria-label]')) {
  element.setAttribute('aria-label', t(element.getAttribute('aria-label')))
}
if (bridge.setLook) bridge.setLook({ theme: settings.get('theme'), words, lang })

// A new language applies in place, whatever is on screen (js/language-switch.js)
languageSwitch.start()
autoUpdate.start()

// What goes wrong on this device, for a report: kept here, sent only when asked
errors.start()
// Each part of the window mounts on its own: one that throws is logged, and the rest, and the
// worker's pipe below, still start, so the app never sits on the splash for it
attempt(() => reportStrip.mount(document.getElementById('report-strip')))
// The worker came back by itself after it stopped: "Reconnecting…", "Capy reconnected"
attempt(() => workerStrip.mount(document.getElementById('worker-strip')))
attempt(() => mountContextMenu())

attempt(() => onboarding.mount(document.getElementById('view-onboarding')))
attempt(() =>
  chat.mount({
    sidebar: document.getElementById('sidebar'),
    pane: document.getElementById('pane-chat')
  })
)
attempt(() => call.mount(document.getElementById('pane-call')))
attempt(() => notes.mount(document.getElementById('pane-notes')))
attempt(() => schedule.mount(document.getElementById('pane-upcoming')))
attempt(() => settingsView.mount(document.getElementById('view-settings')))

// Main asks for the closing screen while the worker shuts down
bridge.onAppClosing(() => {
  closing = true
  events.emit('app-closing') // a call ends here, before the worker goes
  card.hide()
  attempt(() => leaving.quit())
  chain.end({ go: false }) // the restart into the newest version: nothing opens
  splash.classList.remove('splash--hidden', 'splash--error')
  splash.classList.add('splash--closing')
  document.getElementById('splash-status').textContent = t('Capy is off for a soak…')
})

// The splash never waits for ever (js/views/boot-card.js): the worker says it couldn't start, or stops
// before it says who uses this device, or still hasn't after a long while, and a card says so, with
// the log on disk and another try
const cantStart = (kind, detail) => {
  if (booted || closing) return
  card.show(kind, detail)
}
bus.on('boot-failed', ({ reason, message }) => cantStart(reason, { message }))
bus.start({ onExit: (code) => cantStart('exit', { code }) })
const slow = setTimeout(() => {
  if (!card.shown) cantStart('slow')
}, bootCard.SLOW_MS)

const offFirst = bus.onAny(() => {
  offFirst()
  bus.hello()
  bus.send('privacy', settings.privacy())
  bus.send('get-feedback') // whether there's an inbox: Help & feedback and the error strip
  bus.send('get-update-status') // Settings → About's Updates box, and a held update's card
})

// The worker says who uses this device right after it starts, and again after a login,
// a profile change or a log out
onMe(async (me) => {
  if (!booted) {
    booted = true
    clearTimeout(slow)
    card.hide()
    signedOut = me === false
    // A launch right after an update that goes on to the newest version keeps the splash
    // until it is done, skipped or given up (views/update-chain.js); main relaunches into it
    await chain.hold()
    if (closing) return
    // (a lock that was asked has kept the capybara up long enough: the splash goes at once)
    const asked = me ? await unlock() : false
    hideSplash(asked)
    // (after "Forgot your PIN?" erased this computer's copy, nobody is signed in any more)
    const now = getMe()
    attempt(() => router.go(now ? 'main' : 'onboarding'))
    return
  }
  // Logged out; waiting for another device of yours (a restore) stays where it is
  if (me === false && getState() !== 'pairing') router.go('onboarding')
  // (signed in after the page loaded with nobody: main opens its lock on the worker's word, electron/lockstate.js;
  // the window can't open it)
  signedOut = me === false
})

// The splash stays at least 1.2s so the capybara can finish climbing out of the puddle
function hideSplash(now = false) {
  // (not the load after the worker came back: the strip says so, and nobody waits for a splash)
  const wait =
    now || workerStrip.reconnected() ? 0 : Math.max(0, 1200 - (Date.now() - splashShownAt))
  setTimeout(() => {
    if (!closing) splash.classList.add('splash--hidden')
  }, wait)
}

// Lock Capy: a PIN or Touch ID, asked before the chats open. The PIN's record is the main process's
// (electron/pin.js), so a PIN that is set locks whatever this window's settings say; Touch ID is the `lock`
// setting (`touchIdLock` in older stored settings). Main keeps its own lock until one of them answers there:
// DevTools stay shut meanwhile. Touch ID goes first wherever it answers, the PIN after "Use PIN instead"
// (views/lock.js); a PIN reset ends on "Choose a new PIN", which Skip leaves unset. A "Log out and erase"
// takes the PIN with it on the worker's word, in main (no call from here)
async function unlock() {
  const touch = Boolean(
    bridge.canPromptTouchID && (await bridge.canPromptTouchID().catch(() => false))
  )
  const pin = bridge.pinStatus ? await bridge.pinStatus().catch(() => null) : null
  const method = lockMethod({ pin: pin?.set === true, lock: settings.lock(), touch })
  if (method === 'off') return false
  await bridge.lock?.().catch(() => {})
  const how = await lockScreen({ touch, pin: method === 'pin' })
  if (how === 'reset') await pinDialog('reset').catch(() => false)
  return true
}

// The worker obeys the privacy switches: read receipts, typing indicator, online status, link
// previews, Download automatically
const PRIVACY = ['readReceipts', 'typing', 'online', 'linkPreviewsOn', 'downloads']
settings.onChange('*', (key) => {
  if (PRIVACY.includes(key)) {
    bus.send('privacy', settings.privacy())
  }
  // Settings → Appearance: js/look.js repaints, and the window's frame follows the theme
  if (key === 'theme' || key === 'accent') window.dispatchEvent(new Event('capy:look'))
  if (key === 'theme' && bridge.setLook) bridge.setLook({ theme: settings.get('theme') })
})

// Over-the-air updates: the updater's legacy strings become 'update' events for the views
// The version that landed comes first, as JSON, so the card can say "v1.0.2 → v1.0.4"
let nextVersion = null
bus.on('update-version', ({ version }) => {
  nextVersion = typeof version === 'string' ? version.slice(0, 40) : null
})
bus.onLegacy((text) => {
  if (text === 'updating') events.emit('update', { state: 'updating' })
  if (text === 'updated') events.emit('update', { state: 'ready', version: nextVersion })
})
// Each number as a number (a finite one, not below 0) or not there at all: the card and the
// About box print them
const amount = (value) => (Number.isFinite(value) && value >= 0 ? value : undefined)
bus.on('update-progress', ({ percent, bytes, total, speed, left, peers }) => {
  events.emit('update', {
    state: 'updating',
    percent: amount(percent) === undefined ? undefined : Math.min(100, percent),
    bytes: amount(bytes),
    total: amount(total),
    speed: amount(speed),
    left: amount(left),
    peers: amount(peers)
  })
})

// The update as the worker sees it: where the app is, the last check, the update's peers,
// the progress and the last error, for Settings → About and the card
events.on('ask-update-status', () => bus.send('get-update-status'))
// After a failure the worker tries again by itself: once the update can go in, it is ready again
let failed = false
events.on('update', (update) => (failed = update.state === 'failed'))
bus.on('update-status', (raw) => {
  // every field as the type it should be (About's cleaning), for the card and the About box
  const status = cleanStatus(raw)
  if (!status) return
  events.emit('update-status', status)
  if (failed && status.state === 'ready') {
    events.emit('update', { state: 'ready', version: status.next || nextVersion })
  }
})

// Restart now: the main process answers { ok: false, reason } when the update couldn't go in
// (and the worker tries again by itself), never a promise that hangs
// The restart takes the window and its sessionStorage with it: what you were writing is carried
// over first (drafts.js, never a secure room's), and put back when you are here again
events.on('apply-update', async () => {
  const carried = attempt(() => drafts.carry(getMe()?.key), false)
  try {
    const result = await bridge.applyUpdate()
    if (result && result.ok === false) {
      if (carried) drafts.dropCarried()
      events.emit('update', { state: 'failed', ...result, version: nextVersion })
      return
    }
    await bridge.appAfterUpdate()
  } catch (err) {
    if (carried) drafts.dropCarried()
    events.emit('update', { state: 'failed', reason: 'unknown', version: nextVersion })
  }
})
// Who is here: their drafts an update carried come back; nobody (a log out): none stays
onMe((me) => {
  if (me?.key) attempt(() => drafts.restoreCarried(me.key), 0)
  else if (me === false) attempt(() => drafts.forgetAll(), null)
})

// The menu bar, the Dock and notifications live in the main process
if (bridge.onAppCommand) {
  // (nothing while a log out holds the window: views/leaving.js)
  bridge.onAppCommand((command) => {
    if (!leaving.isLeaving()) events.emit(command.type, command)
  })
}
if (bridge.setAppState) {
  let last = {}
  const publish = () =>
    bridge.setAppState({
      ...last,
      badge: settings.get('dockBadge'),
      keep: settings.get('keepInTray') !== false // Windows and Linux; the Mac ignores it
    })
  events.on('app-state', (state) => {
    last = state
    publish()
  })
  settings.onChange('dockBadge', publish)
  settings.onChange('keepInTray', publish)
}
