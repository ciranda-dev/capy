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
import { offerNewPin, pinDialog } from './js/views/settings/lock.js'
import * as onboarding from './js/views/onboarding.js'
import * as chat from './js/views/chat.js'
import * as call from './js/views/call.js'
import * as notes from './js/views/notes.js'
import * as schedule from './js/views/schedule.js'
import * as people from './js/views/people.js'
import * as settingsView from './js/views/settings.js'
import * as errors from './js/errors.js'
import * as reportStrip from './js/views/feedback/strip.js'
import * as workerStrip from './js/views/worker-strip.js'
import * as bootCard from './js/views/boot-card.js'
import * as updateChain from './js/views/update-chain.js'
import { mountContextMenu } from './js/contextmenu.js'
import { attempt, report } from './js/safe.js'
import { cleanStatus } from './js/views/settings/about.js'
import * as drafts from './js/views/chat/drafts.js'
import * as leaving from './js/views/leaving.js'
import * as extension from './js/extension.js'
import { startWordsOffer } from './js/views/words-offer.js'

window.capyStarted = true

const bridge = window.bridge
const splash = document.getElementById('splash')
const splashShownAt = performance.now()
const card = bootCard.mount(splash)
const chain = updateChain.mount(splash, { skip: () => bus.send('update-chain-skip') })
attempt(() => leaving.mount(splash))
let booted = false
let closing = false
let signedOut = false

for (const element of document.querySelectorAll('[aria-label]')) {
  element.setAttribute('aria-label', t(element.getAttribute('aria-label')))
}
if (bridge.setLook) bridge.setLook({ theme: settings.get('theme'), words, lang })

languageSwitch.start()
autoUpdate.start()

errors.start()
attempt(() => reportStrip.mount(document.getElementById('report-strip')))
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
attempt(() => people.mount(document.getElementById('pane-people')))
attempt(() => settingsView.mount(document.getElementById('view-settings')))
extension
  .start({
    sidebar: document.getElementById('side-extension'),
    rail: document.getElementById('rail-extension'),
    view: document.getElementById('view-extension')
  })
  .catch(report)

bridge.onAppClosing(() => {
  closing = true
  events.emit('app-closing')
  card.hide()
  attempt(() => leaving.quit())
  chain.end({ go: false })
  splash.classList.remove('splash--hidden', 'splash--error')
  splash.classList.add('splash--closing')
  document.getElementById('splash-status').textContent = t('Capy is off for a soak…')
})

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
  bus.send('get-feedback')
  bus.send('get-update-status')
})

onMe(async (me) => {
  if (!booted) {
    booted = true
    clearTimeout(slow)
    card.hide()
    signedOut = me === false
    await chain.hold()
    if (closing) return
    const asked = me ? await unlock() : false
    hideSplash(asked)
    const now = getMe()
    attempt(() => router.go(now ? 'main' : 'onboarding'))
    attempt(() => startWordsOffer())
    bridge.commandsReady?.()
    return
  }
  if (me === false && getState() !== 'pairing') router.go('onboarding')
  signedOut = me === false
})

function hideSplash(now = false) {
  const wait =
    now || workerStrip.reconnected() ? 0 : Math.max(0, 1200 - (performance.now() - splashShownAt))
  setTimeout(() => {
    if (!closing) splash.classList.add('splash--hidden')
  }, wait)
}

async function unlock() {
  const touch = Boolean(
    bridge.canPromptTouchID && (await bridge.canPromptTouchID().catch(() => false))
  )
  const pin = bridge.pinStatus ? await bridge.pinStatus().catch(() => null) : null
  const method = lockMethod({ pin: pin?.set === true, lock: settings.lock(), touch })
  if (method === 'off') return false
  await bridge.lock?.().catch(() => {})
  const damaged = pin?.damaged === true
  const how = await lockScreen({ touch, pin: method === 'pin' && !damaged, damaged })
  if (how === 'reset') await pinDialog('reset').catch(() => false)
  if (how === 'damaged') await offerNewPin().catch(() => false)
  return true
}

const PRIVACY = ['readReceipts', 'typing', 'online', 'linkPreviewsOn', 'downloads']
settings.onChange('*', (key) => {
  if (PRIVACY.includes(key)) {
    bus.send('privacy', settings.privacy())
  }
  if (key === 'theme' || key === 'accent') window.dispatchEvent(new Event('capy:look'))
  if (key === 'theme' && bridge.setLook) bridge.setLook({ theme: settings.get('theme') })
})

let nextVersion = null
bus.on('update-version', ({ version }) => {
  nextVersion = typeof version === 'string' ? version.slice(0, 40) : null
})
bus.onLegacy((text) => {
  if (text === 'updating') events.emit('update', { state: 'updating' })
  if (text === 'updated') events.emit('update', { state: 'ready', version: nextVersion })
})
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

events.on('ask-update-status', () => bus.send('get-update-status'))
let failed = false
events.on('update', (update) => (failed = update.state === 'failed'))
bus.on('update-status', (raw) => {
  const status = cleanStatus(raw)
  if (!status) return
  events.emit('update-status', status)
  if (failed && status.state === 'ready') {
    events.emit('update', { state: 'ready', version: status.next || nextVersion })
  }
})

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
onMe((me) => {
  if (me?.key) attempt(() => drafts.restoreCarried(me.key), 0)
  else if (me === false) attempt(() => drafts.forgetAll(), null)
})

if (bridge.onAppCommand) {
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
      keep: settings.get('keepInTray') !== false
    })
  events.on('app-state', (state) => {
    last = state
    publish()
  })
  settings.onChange('dockBadge', publish)
  settings.onChange('keepInTray', publish)
}
