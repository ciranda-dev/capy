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

const QUESTS = {
  create: [{ title: 'Pick your name', detail: 'How others see you' }],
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

const QUEST_OF = {
  create: { name: 0 },
  link: { 'sign-in': 0, link: 0, 'link-wait': 1 },
  recovery: { recovery: 0, restore: 1, pairing: 2 }
}
const LINK_STEPS = new Set(['link', 'link-wait'])

let ctx = null

export function mount(root) {
  const panel = createPanel()
  const stage = h('main', { class: 'ob__stage' })
  root.replaceChildren(h('div', { class: 'ob' }, panel.element, stage))

  ctx = {
    state: fresh(),
    panel,
    current: null,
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
  let visible = false

  bus.on('device-removed', (message) => {
    const at = Number(message?.at)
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

  events.on('invite-link', () => takeDeviceLink())

  onMe((me) => ctx.current?.onIdentity?.(me))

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
        bus.send('get-link-status')
        return
      }
      if (again && !otherWords && ctx.state.step !== 'welcome') return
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
    if (step === 'welcome' && wordsLocked()) step = 'locked'
    ctx.current?.cleanup?.()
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
    const target = view.focus || view.element.querySelector('.ob-card__title')
    requestAnimationFrame(() => target?.focus({ preventScroll: true }))
  }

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
    fresh: false,
    removed: null,
    erased: false,
    otherWords: false,
    locked: false,
    link: '',
    linkStatus: null,
    devices: null
  }
}

function showRemoved() {
  ctx.state = { ...fresh('link'), removed: ctx.state.removed, erased: ctx.state.erased }
  ctx.go('removed')
}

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

async function takeDeviceLink() {
  if (getState() !== 'none' || !window.bridge?.takeInviteLink) return
  const link = await window.bridge.takeInviteLink('device').catch(() => null)
  if (typeof link !== 'string' || !deviceLinkOf(link)) return
  if (getState() !== 'none') return
  ctx.state.link = deviceLinkOf(link)
  if (ctx.state.step === 'link' && ctx.current?.fill) ctx.current.fill(ctx.state.link)
  else if (['welcome', 'sign-in', 'removed'].includes(ctx.state.step)) startLink()
}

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

function linkError(message) {
  if (message.startsWith('That isn’t a device link')) return t('That isn’t a device link.')
  if (message.startsWith('This computer is already signed in')) {
    return t('This computer is already signed in.')
  }
  return t(message || 'Something went wrong. Try again.')
}

function stopLinking() {
  ctx.state.linkStatus = null
  bus.send('stop-linking')
}

function enterLinked() {
  ctx.quest(2, 'done')
  const key = getMe()?.key
  if (key) reminders.start(key, { words: null })
  enter()
}

function startCreate() {
  const { state } = ctx
  if (state.flow !== 'create') {
    const { name, look } = state
    Object.assign(state, fresh('create'), { name, look })
  }
  ctx.go('name')
}

function startRecovery() {
  const { removed, erased } = ctx.state
  if (ctx.state.flow !== 'recovery') Object.assign(ctx.state, fresh('recovery'))
  Object.assign(ctx.state, { removed, erased })
  ctx.go('recovery')
}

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

function startLockedRecovery() {
  Object.assign(ctx.state, fresh('recovery'), { locked: true })
  ctx.state.states[0] = 'done'
  ctx.go('restore')
}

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

async function createIdentity({ name, look }, skipped = false) {
  const made = bus.once('new-words')
  bus.send('new-words')
  await made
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

// the worker reads the file, so the words never pass through this window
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

function arrived(me) {
  ctx.state.me = me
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

function enter() {
  const note = ctx.state.flow === 'recovery' && ctx.state.fresh
  router.go('main')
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
