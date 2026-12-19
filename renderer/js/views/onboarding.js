// Onboarding, shaped after Lario's first-run wizard: one card per step with a stepper, and the quest log on the
// left. A new identity has one step (pick a name and a look); Enter Capy makes the identity (the worker makes and
// seals its 24 words) and the rooms open with the guided tour (onboarding/tour.js). The words aren't shown here:
// the sidebar asks to save them once there is a room (views/chat/nudges.js, js/reminders.js), and Settings →
// Recovery words shows them and checks three. Words typed here (a restore, Recovery) start that path as done, and
// a linked device's has no words.
//
// "I already use Capy" asks how to sign in. Link to my account, the usual way, has three quests (paste the link
// from the device that keeps your words, accept there, your rooms come over: onboarding/link.js); Recovery has
// three too (read its warning, type the 24 words or open the saved file, your other devices). A quest only counts
// as done when it really is. A device its account removed, or a computer whose sealed words its keychain didn't
// open (onboarding/locked.js, which offers Recovery), starts on a screen that says so.
import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import * as settings from '../settings.js'
import * as reminders from '../reminders.js'
import { onMe, getMe, getState, tagOf, wordsLocked } from '../me.js'
import { h, stepper, actions, primaryButton } from './onboarding/dom.js'
import { createPanel } from './onboarding/panel.js'
import { welcome } from './onboarding/create.js'
import { nameStep } from './onboarding/name.js'
import { restore } from './onboarding/restore.js'
import { pairing } from './onboarding/pairing.js'
import { lockedStep } from './onboarding/locked.js'
import {
  signIn,
  linkStep,
  linkWait,
  removedStep,
  recoveryWarning,
  isolated
} from './onboarding/link.js'
import { deviceLinkOf } from '../invite.js'
import { deviceLabel, labelPartsOf } from '../device-label.js'
import { cleanDevice } from './settings/device-list.js'
import { icon } from '../ui/icons.js'
import { showComeOver } from './onboarding/come-over.js'
import { initTour } from './onboarding/tour.js'
import { t, onLanguage } from '../i18n.js'

// The quest log, in English: the panel draws each in the page's language, with the room of its
// longest translation (onboarding/panel.js)
const QUESTS = {
  // only the name; the words, the lock and a second device come later, in the sidebar
  create: [{ title: 'Pick your name', detail: 'How others see you' }],
  // Link to my account, and Recovery
  link: [
    { title: 'Link to my account', detail: 'Paste the link from your other device' },
    { title: 'Accept on your other device', detail: 'Capy asks there: Add this device?' },
    { title: 'Your rooms come over', detail: 'Keep both devices open a while' }
  ],
  recovery: [
    { title: 'Read the warning', detail: 'What Recovery does and doesn’t' },
    { title: 'Type your 24 words', detail: 'Or open the saved file' },
    { title: 'Your other devices', detail: 'Your rooms come from one of them' }
  ]
}

// Which quest each step belongs to, in its flow
const QUEST_OF = {
  create: { name: 0 },
  link: { 'sign-in': 0, link: 0, 'link-wait': 1 },
  recovery: { recovery: 0, restore: 1, pairing: 2 }
}
// The steps of the link flow: a window the worker says is 'linking' stays on them
const LINK_STEPS = new Set(['link', 'link-wait'])

let ctx = null

export function mount(root) {
  const panel = createPanel()
  const stage = h('main', { class: 'ob__stage' })
  root.replaceChildren(h('div', { class: 'ob' }, panel.element, stage))

  ctx = {
    state: fresh(),
    panel,
    current: null, // the step on screen: { element, cleanup, onIdentity, fill }
    go,
    say,
    quest,
    dots,
    startCreate,
    startSignIn,
    showRemoved,
    startRecovery,
    startLink,
    linkWith,
    stopLinking,
    enterLinked,
    restoreIdentity,
    restoreFromFile,
    openWords,
    startLockedRecovery
  }
  let visible = false // the onboarding is on screen

  // Another device of yours removed this one: it erased what it kept of the
  // account, and the first screen says so and who did it, over the waiting screen too
  bus.on('device-removed', (message) => {
    const at = Number(message?.at)
    // By its label (device-label.js), or as an older worker said it
    const parts = labelPartsOf(message?.byLabel)
    const by = parts
      ? deviceLabel(parts)
      : typeof message?.by === 'string'
        ? message.by.slice(0, 80)
        : null
    ctx.state.removed = { by: by || null, at: Number.isFinite(at) ? at : Date.now() }
    ctx.state.erased = message?.erased === true
    if (!visible) return
    if (['welcome', 'sign-in'].includes(ctx.state.step) || LINK_STEPS.has(ctx.state.step)) {
      showRemoved()
    }
  })

  // A capy://device link the system opened Capy with (electron/link.js): while nobody is signed
  // in it fills "Link to my account", and Link is the next step. While someone is, the chats
  // say this computer is signed in already (chat.js)
  events.on('invite-link', () => takeDeviceLink())

  // The account came: a step that waits for it (the link's) hears so
  onMe((me) => ctx.current?.onIdentity?.(me))

  // A new language, in place. The first screen (nothing on it to keep) is drawn again in it,
  // its language select keeping the focus; on the other steps the words are written again where
  // they are (js/i18n.js), and the quest log is painted again
  onLanguage(() => {
    if (router.currentView() !== 'onboarding' || !ctx.current) return
    if (ctx.state.step !== 'welcome') return paintPanel(ctx.current.say)
    const picking = !!document.activeElement?.closest?.('.ob-lang')
    go('welcome')
    if (picking) {
      requestAnimationFrame(() =>
        stage.querySelector('.ob-lang [role="combobox"]')?.focus({ preventScroll: true })
      )
    }
  })

  initTour()
  router.register('onboarding', {
    // Every visit starts over: first run, or after a log out. A device still waiting for your other ones (it restarted
    // while it waited), or to be accepted on the device that keeps the words, goes on waiting. A visit while it's on
    // screen already (the worker said nobody is signed in again: a link that ended) changes nothing
    show() {
      const again = visible
      visible = true
      const { removed, erased, otherWords } = ctx.state
      if (getState() === 'pairing') {
        ctx.state = fresh('recovery')
        ctx.state.states[0] = ctx.state.states[1] = 'done'
        go('pairing')
        return
      }
      if (getState() === 'linking') {
        if (again && ctx.state.flow === 'link' && LINK_STEPS.has(ctx.state.step)) return
        ctx.state = fresh('link')
        ctx.state.states[0] = 'done'
        go('link-wait')
        bus.send('get-link-status') // where it stands, for a window that loaded again
        return
      }
      if (again && !otherWords && ctx.state.step !== 'welcome') return
      // "Use other words" while waiting: the log out lands here, back on the words
      ctx.state = fresh(otherWords ? 'recovery' : null)
      ctx.state.removed = removed
      ctx.state.erased = erased
      if (otherWords) {
        ctx.state.states[0] = 'done'
        go('restore')
      } else if (removed && erased) {
        showRemoved()
      } else {
        go('welcome')
      }
      takeDeviceLink()
    },
    hide() {
      visible = false
      ctx.current?.cleanup?.()
      ctx.current = null
    }
  })

  function go(step) {
    // While the words sealed here don't open, the first screen is the one that says so
    if (step === 'welcome' && wordsLocked()) step = 'locked'
    ctx.current?.cleanup?.()
    // The quest on screen is Now, unless it's already settled; set before the card is drawn
    // so its stepper shows it
    const { states } = ctx.state
    states.forEach((value, i) => {
      if (value === 'now') states[i] = 'todo'
    })
    const index = QUEST_OF[ctx.state.flow || 'create']?.[step]
    if (Number.isInteger(index) && states[index] === 'todo') states[index] = 'now'
    const view = STEPS[step](ctx)
    ctx.current = view
    ctx.state.step = step
    paintPanel(view.say)
    stage.replaceChildren(view.element)
    stage.scrollTop = 0
    // Focus the step's field, or its title so a screen reader starts there
    const target = view.focus || view.element.querySelector('.ob-card__title')
    requestAnimationFrame(() => target?.focus({ preventScroll: true }))
  }

  // A new identity's log is the one step it has now, with no count; Link and Recovery keep
  // theirs
  function paintPanel(text) {
    const { flow, states } = ctx.state
    const now = !flow || flow === 'create'
    panel.update({ quests: QUESTS[flow || 'create'], states, text, now })
  }

  function say(text) {
    paintPanel(text)
  }

  function quest(i, value) {
    ctx.state.states[i] = value
    paintPanel()
  }

  // One stepper dot per quest of the current flow
  function dots() {
    return ctx.state.states.map((value) =>
      value === 'done' || value === 'skipped' ? 'past' : value === 'now' ? 'now' : ''
    )
  }
}

function fresh(flow = null) {
  return {
    step: 'welcome',
    flow,
    states: (QUESTS[flow || 'create'] || []).map(() => 'todo'),
    name: '',
    look: 0,
    typed: null,
    me: null,
    fresh: false, // this device went on without waiting for your other ones
    removed: null, // another device of yours removed this one: { by, at }
    erased: false, // ...and it erased what it kept of the account
    otherWords: false, // left the wait to type other words
    locked: false, // Recovery from the screen that says the words here didn't open
    link: '', // The device link in "Link to my account"
    linkStatus: null, // the worker's last link-status while it waits
    devices: null // Recovery's end: your other devices, as the worker lists them
  }
}

// The device was removed (and erased what it kept): the link flow's quests, none started
function showRemoved() {
  ctx.state = { ...fresh('link'), removed: ctx.state.removed, erased: ctx.state.erased }
  ctx.go('removed')
}

// "I already use Capy", and Link to my account
function startSignIn() {
  Object.assign(ctx.state, fresh('link'), { removed: ctx.state.removed, erased: ctx.state.erased })
  ctx.go('sign-in')
}

function startLink() {
  const { removed, erased, link } = ctx.state
  if (ctx.state.flow !== 'link') Object.assign(ctx.state, fresh('link'))
  Object.assign(ctx.state, { removed, erased, link })
  ctx.go('link')
}

// The link opened from the system, once nobody is signed in: into the field, or the field's step
async function takeDeviceLink() {
  if (getState() !== 'none' || !window.bridge?.takeInviteLink) return
  const link = await window.bridge.takeInviteLink('device').catch(() => null)
  if (typeof link !== 'string' || !deviceLinkOf(link)) return
  if (getState() !== 'none') return
  ctx.state.link = deviceLinkOf(link)
  if (ctx.state.step === 'link' && ctx.current?.fill) ctx.current.fill(ctx.state.link)
  else if (['welcome', 'sign-in', 'removed'].includes(ctx.state.step)) startLink()
}

// Link: the worker asks with the link (link.js). Resolves with { error } when it refuses it, else
// once the request is out, on the waiting card
function linkWith(link) {
  return new Promise((resolve) => {
    const offError = bus.on('error', (message) => {
      if (message?.request !== 'link-device') return
      done({ error: linkError(String(message.message || '')) })
    })
    const offStatus = bus.on('link-status', (message) => {
      if (!message || typeof message.state !== 'string') return
      ctx.state.linkStatus = message
      ctx.quest(0, 'done')
      ctx.go('link-wait')
      done({})
    })
    function done(result) {
      offError()
      offStatus()
      resolve(result)
    }
    bus.send('link-device', { link })
  })
}

// What the worker says of a link it won't ask with, in the window's language
function linkError(message) {
  if (message.startsWith('That isn’t a device link')) return t('That isn’t a device link.')
  if (message.startsWith('This computer is already signed in')) {
    return t('This computer is already signed in.')
  }
  return t(message || 'Something went wrong. Try again.')
}

// Cancel, Back or a new link: the ask leaves the DHT, nothing of the account came
function stopLinking() {
  ctx.state.linkStatus = null
  bus.send('stop-linking')
}

// Open Capy, linked: into the rooms (the account's profile is the one the words device has). A
// linked device has no words: its path has only the lock (js/reminders.js)
function enterLinked() {
  ctx.quest(2, 'done')
  const key = getMe()?.key
  if (key) reminders.start(key, { words: null })
  enter()
}

// Get started: the name and a look, the one step; Enter Capy makes the identity
function startCreate() {
  const { state } = ctx
  if (state.flow !== 'create') {
    const { name, look } = state
    Object.assign(state, fresh('create'), { name, look })
  }
  ctx.go('name')
}

// Recovery: the warning first
function startRecovery() {
  const { removed, erased } = ctx.state
  if (ctx.state.flow !== 'recovery') Object.assign(ctx.state, fresh('recovery'))
  Object.assign(ctx.state, { removed, erased })
  ctx.go('recovery')
}

// The words sealed here, opened again (the keychain may answer now). Signed in, on to the
// rooms (or to the wait for your other devices); else resolves { still: true } for the card to say
function openWords() {
  return new Promise((resolve) => {
    const offIdentity = bus.on('identity', (message) => {
      if (message?.state === 'none' || message?.state === 'linking') return done({ still: true })
      done({})
      if (message.state === 'pairing') {
        ctx.state = fresh('recovery')
        ctx.state.states[0] = ctx.state.states[1] = 'done'
        ctx.go('pairing')
      } else if (message.state === 'ready') {
        ctx.state.me = message.me
        enter()
      }
    })
    const offError = bus.on('error', (message) => {
      if (message?.request === 'open-words') done({ still: true })
    })
    function done(result) {
      offIdentity()
      offError()
      resolve(result)
    }
    bus.send('open-words')
  })
}

// Recovery from that card: its words at once (the card said what Recovery does), Back to it
function startLockedRecovery() {
  Object.assign(ctx.state, fresh('recovery'), { locked: true })
  ctx.state.states[0] = 'done'
  ctx.go('restore')
}

// Resolves with { me } once the worker says who we are, { pairing: true } if it waits for
// another device of yours first, or { error, message } if it refuses `request` (`error` in the
// window's language, `message` the worker's own words, for restore.js to tell words it refused)
function awaitIdentity(request) {
  return new Promise((resolve) => {
    const offMe = onMe((me) => {
      if (me) done({ me })
      else if (getState() === 'pairing') done({ pairing: true })
    })
    const offError = bus.on('error', (message) => {
      if (message.request === request) {
        done({
          error: t(message.message || 'Something went wrong. Try again.'),
          message: String(message.message || '')
        })
      }
    })
    function done(result) {
      offMe()
      offError()
      resolve(result)
    }
  })
}

// Enter Capy: the worker makes the 24 words (new-words) and then the identity from them, sealed on this computer.
// Its answer carries the words, which this window drops: they are shown only in Settings → Recovery words.
async function createIdentity({ name, look }, skipped = false) {
  const made = bus.once('new-words')
  bus.send('new-words')
  await made // (nothing of it is kept)
  const answer = awaitIdentity('create-identity')
  bus.send('create-identity', { name, look })
  const result = await answer
  if (result.me) {
    ctx.state.me = result.me
    ctx.quest(0, skipped ? 'skipped' : 'done')
    reminders.start(result.me.key, { words: 'new' })
    enter()
  }
  return result
}

async function restoreIdentity(list) {
  const answer = awaitIdentity('restore-identity')
  bus.send('restore-identity', { words: list })
  return restored(await answer)
}

// The words from the saved file, which the worker reads (never this window)
async function restoreFromFile(path) {
  const answer = awaitIdentity('restore-from-file')
  bus.send('restore-from-file', { path })
  return restored(await answer)
}

function restored(result) {
  if (result.error) return result
  ctx.quest(1, 'done')
  if (result.pairing) ctx.go('pairing')
  else arrived(result.me)
  return result
}

// The account is open, from this device's disk or from your other devices: on to the name
// when nobody named this identity yet (or it went on here with nothing), else straight in
function arrived(me) {
  ctx.state.me = me
  // The words were typed here (or their file read): nothing to remind of them
  if (me?.key) reminders.start(me.key, { words: 'done' })
  ctx.quest(2, ctx.state.fresh ? 'skipped' : 'done')
  if (me.name) {
    ctx.go('restored')
  } else {
    ctx.go('restore-name')
  }
}

async function saveProfile({ name, look }, skipped = false) {
  const answer = awaitIdentity('set-profile')
  bus.send('set-profile', { name, look, status: '' })
  const result = await answer
  if (result.me) {
    ctx.state.me = result.me
    ctx.go('restored')
  }
  return result
}

function tagOfMe() {
  const me = ctx.state.me
  return me ? me.tag || tagOf(me.key) : null
}

// Into the rooms, with the tour the first time this device gets there (after a sign-up or
// a first login here: tourDone is kept per device)
function enter() {
  // A device that went on without your other devices says once how the rooms come
  // over, after the tour if there is one
  const note = ctx.state.flow === 'recovery' && ctx.state.fresh
  router.go('main')
  // The tour waits for the rooms view to draw its sidebar
  if (!settings.get('tourDone')) {
    if (note) {
      const off = events.on('tour-ended', () => {
        off()
        showComeOver()
      })
    }
    setTimeout(() => events.emit('start-tour'), 450)
  } else if (note) showComeOver()
}

const STEPS = {
  welcome,
  'sign-in': signIn,
  link: linkStep,
  'link-wait': linkWait,
  removed: removedStep,
  locked: lockedStep,
  recovery: recoveryWarning,
  name(c) {
    return {
      say: t('Almost there. How should people in your rooms see you?'),
      ...nameStep(c, {
        head: stepper(t('Step 2 of 2 · Your name'), { dots: ['past', 'now'] }),
        tag: null,
        subtitle: t(
          'This is how people see you in your rooms. You can change it later in Settings.'
        ),
        submitLabel: () => t('Enter Capy'),
        busyLabel: () => t('Making your identity…'),
        onBack: () => c.go('welcome'),
        onSubmit: (profile) => createIdentity(profile),
        onSkip: (profile) => createIdentity(profile, true)
      })
    }
  },
  restore,
  pairing(c) {
    const view = pairing(c)
    // The account came over (or went on here without your other devices)
    const offMe = onMe((me) => {
      if (me) arrived(me)
    })
    return {
      ...view,
      cleanup() {
        offMe()
        view.cleanup()
      }
    }
  },
  'restore-name'(c) {
    return {
      say: t('Found you! This device needs a name for you.'),
      ...nameStep(c, {
        head: stepper(t('Recovery · One last thing'), { dots: c.dots() }),
        tag: tagOfMe(),
        subtitle: t('This device doesn’t know your name yet. People see it in your rooms.'),
        submitLabel: () => t('Continue'),
        busyLabel: () => t('Saving…'),
        onBack: null,
        onSubmit: (profile) => saveProfile(profile),
        onSkip: (profile) => saveProfile(profile, true)
      })
    }
  },
  // Recovery's end: you're in, this device keeps the words now, and where the rooms come
  // from. When another device on the list keeps the words too, a row says so (once the worker
  // lists them: the row keeps its place until then)
  restored(c) {
    const me = c.state.me
    const subtitle = h('p', { class: 'ob-card__subtitle ob-card__subtitle--2' })
    const noteTitle = h('strong', {})
    const noteDetail = h('span', {})
    const note = h(
      'div',
      { class: 'ob-row ob-row--top' },
      h('span', { class: 'ob-row__icon ob-row__icon--accent' }, icon('key')),
      h('div', { class: 'ob-row__copy ob-row__copy--2' }, noteTitle, noteDetail)
    )
    note.style.visibility = 'hidden'
    const enterButton = primaryButton(t('Open Capy'), () => enter())
    function paint() {
      const others = (c.state.devices || []).filter((device) => !device.me)
      const from = others.slice().sort((a, b) => (b.seen || 0) - (a.seen || 0))[0]
      if (from) {
        subtitle.replaceChildren(
          ...isolated(
            t(
              'This device keeps your 24 words now. Your rooms come from {name} as soon as it is open.'
            ),
            { name: from.name }
          )
        )
      } else if (c.state.fresh) {
        subtitle.textContent = t(
          'You went on without your other devices. When one of them comes online, its rooms join you here.'
        )
      } else {
        subtitle.textContent = t(
          'This device keeps your 24 words now. Your rooms come from your other devices as soon as one is open.'
        )
      }
      const words = others.find((device) => device.words)
      note.style.visibility = words ? '' : 'hidden'
      if (!words) return
      noteTitle.replaceChildren(
        ...isolated(t('Your 24 words are on 2 devices: this one and {name}.'), { name: words.name })
      )
      noteDetail.textContent = t(
        'Keep them on one? Settings → Recovery words → Forget the words on this device, on either.'
      )
    }
    const offDevices = bus.on('devices', (message) => {
      if (!Array.isArray(message?.devices)) return
      // Each by its label, as Settings → Devices reads them
      c.state.devices = message.devices
        .filter((device) => device && typeof device === 'object')
        .map((device) => cleanDevice(device))
      paint()
    })
    bus.send('get-devices')
    paint()
    const element = h(
      'section',
      { class: 'ob-card' },
      stepper(t('Recovery · Done'), { dots: c.dots(), tone: 'ok' }),
      h(
        'h1',
        { class: 'ob-card__title', tabindex: '-1' },
        me.name ? t('You’re in, {name}', { name: me.name }) : t('You’re in')
      ),
      subtitle,
      h('div', { class: 'ob-card__body' }, note),
      actions({ primary: enterButton })
    )
    return {
      say: c.state.fresh
        ? t('All set! You’re in on this device.')
        : t('You’re in! This device keeps your 24 words now.'),
      focus: enterButton,
      cleanup: offDevices,
      element
    }
  }
}
