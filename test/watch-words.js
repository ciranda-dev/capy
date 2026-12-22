const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const PHONE = 'c'.repeat(64)
const OLD = 'd'.repeat(64)
const WATCH = 'e'.repeat(64)
const NOW = Date.now()
const DAY = 24 * 60 * 60 * 1000
const DESK = 'Mac · ybndrf'
const PHONE_NAME = 'iPhone · kmcpqx'

function devicesList(me = ME) {
  const one = (key, platform, code, words, extra = {}) => ({
    key,
    name: '',
    platform,
    code,
    nickname: '',
    at: NOW - DAY,
    seen: NOW,
    opened: true,
    me: key === me,
    words,
    linked: !words,
    by: null,
    current: true,
    since: NOW - DAY,
    ...extra
  })
  return [
    one(ME, 'darwin', 'ybndrf', true),
    one(PHONE, 'ios', 'kmcpqx', false),
    one(OLD, 'win32', 'ot1uwi', true),
    one(WATCH, 'watchos', 'i1hp55', false)
  ]
}

async function booted(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const proto = Object.getPrototypeOf(document.createElement('dialog'))
  const close = proto.close
  proto.close = function () {
    const was = this.open
    close.call(this)
    if (was) this.dispatchEvent(new Event('close'))
  }
  t.teardown(() => (proto.close = close))
  return app
}

function sentOf(app, type) {
  return app.ipc.sent
    .map(({ data }) => {
      try {
        return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
      } catch {
        return null
      }
    })
    .filter((message) => message?.type === type)
}

async function signIn(app, words = true) {
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words }
  })
  await app.settle(1300)
}

const RIGHT = '246810'

function lockOf({ touch = null, pin = false, status } = {}) {
  const bridge = globalThis.bridge
  const asked = { touch: [], pins: [] }
  bridge.canPromptTouchID = () => Promise.resolve(touch !== null)
  bridge.promptTouchID = (reason) => {
    asked.touch.push(reason)
    const next = touch && touch.length ? touch.shift() : true
    const answer = (ok) =>
      ok === 'error' ? { ok: false, cancelled: false } : { ok: ok === true, cancelled: ok !== true }
    if (next === 'hold') {
      return new Promise((resolve) => (asked.release = (ok) => resolve(answer(ok))))
    }
    return next === 'reject'
      ? Promise.reject(new Error('no sensor'))
      : Promise.resolve(answer(next))
  }
  bridge.pinStatus = status || (() => Promise.resolve({ set: pin, waitMs: 0, left: 5 }))
  bridge.pinVerify = (value) => {
    asked.pins.push(value)
    return Promise.resolve(value === RIGHT ? { ok: true } : { ok: false, left: 4, waitMs: 0 })
  }
  return asked
}

const byText = (root, text) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === text)

const type = (input, value) => {
  input.value = value
  input.dispatchEvent(new Event('input'))
}

const confirmOf = () =>
  [...document.querySelectorAll('dialog')].filter((d) => d.className === 'set-modal').pop() || null

async function enterPin(app, value) {
  await app.settle(20)
  const dialog = document.querySelector('dialog.pin-dialog')
  if (!dialog) return null
  type(dialog.querySelector('.pin__input'), value)
  await app.settle(30)
  return dialog
}

const CLEAN = /^([0-9a-f]{16}|[0-9a-f]{64})$/
function onlyClean(t, app) {
  const types = ['device-link-answer', 'words-send-start', 'words-send-cancel', 'get-words-send']
  types.push('words-offer-accept', 'words-offer-decline', 'get-words-offer')
  for (const type of types) {
    for (const message of sentOf(app, type)) {
      for (const [key, value] of Object.entries(message)) {
        if (key === 'type') continue
        if (typeof value !== 'boolean' && !CLEAN.test(String(value))) {
          t.fail(type + ' carries ' + key)
        }
      }
    }
  }
}

test(
  'should read a watch code, its states and who may take the words',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const watch = await app.load('js/views/settings/watch-link.js')
    t.alike(watch.splitCode('4821 · qk7m3x'), { nameplate: '4821', secret: 'QK7M3X' })
    t.alike(watch.splitCode(' 4821QK7M3X '), { nameplate: '4821', secret: 'QK7M3X' })
    t.alike(watch.splitCode('4821 - QK7M3X'), { nameplate: '4821', secret: 'QK7M3X' })
    t.is(watch.splitCode('482 · QK7M3X'), null, 'three digits are not a code')
    t.is(watch.splitCode('4821 · QK7M3'), null)
    t.is(watch.nameplateOf('48a21 9'), '4821')
    t.is(watch.secretOf('qk-7m 3x9'), 'QK7M3X')
    t.alike(
      ['connecting', 'asking', 'accepting', 'adding', 'added', 'declined', 'cancelled', 'none'].map(
        watch.watchPhaseOf
      ),
      ['waiting', 'asked', 'busy', 'busy', 'done', 'declined', 'idle', 'idle']
    )
    t.alike(['wrong', 'nocode', 'expired', 'failed'].map(watch.watchPhaseOf), [
      'failed',
      'failed',
      'failed',
      'failed'
    ])
    const read = watch.watchStateOf({
      state: 'failed',
      reason: 'rm -rf',
      code: 'NOPE!!',
      added: -1,
      expires: NOW + 10 * DAY
    })
    t.is(read.reason, '', 'an unknown reason is dropped')
    t.is(read.code, '')
    t.is(read.added, 0)
    t.ok(read.expires <= Date.now() + 60 * 60 * 1000, 'never more than an hour out')
    t.is(
      watch.watchFailureOf({ state: 'failed', reason: 'network' })[0],
      'The connection to the watch dropped.'
    )
    t.is(watch.watchFailureOf({ state: 'nocode' })[0], 'The watch didn’t take the code.')
    t.is(watch.watchNameOf({ platform: 'watchos', code: 'i1hp55' }), 'Watch · i1hp55')

    const facts = await app.load('js/views/settings/device-facts.js')
    const { cleanDevice } = await app.load('js/views/settings/device-list.js')
    const list = devicesList().map(cleanDevice)
    t.alike(
      facts.wordsTargetsOf(list).map((d) => d.key),
      [PHONE],
      'not this one, not one with the words, not a watch'
    )
    t.alike(facts.wordsTargetsOf([{ ...list[1], broken: true }]), [])
    t.is(facts.iconOf('watchos'), 'watch')
    t.is(facts.platformName('watchos11'), 'watchOS')
    t.is(list[3].name, 'Watch · i1hp55')

    const send = await app.load('js/views/settings/words-send.js')
    const state = send.sendStateOf({
      state: 'waiting',
      device: PHONE,
      name: 'iPhone',
      platform: 'ios',
      code: 'kmcpqx',
      expires: NOW + 1000,
      slow: true
    })
    t.alike([state.device, state.name, state.slow], [PHONE, PHONE_NAME, true])
    t.is(send.sendStateOf({ device: 'not a key' }).device, '')
    t.is(send.sendStateOf({}).state, 'none')
    t.ok(send.isSending(state))
    t.absent(send.isSending({ state: 'sent' }))
    t.is(send.sendViewOf(state, PHONE_NAME).tone, 'warn', 'slow: said')
    t.is(
      send.sendViewOf({ state: 'sent' }, PHONE_NAME).lines[0][0],
      PHONE_NAME + ' keeps your 24 words now.'
    )
    t.absent(send.sendViewOf({ state: 'sent' }, PHONE_NAME).busy)
    t.is(send.sendViewOf({ state: 'none' }, PHONE_NAME), null)
    t.is(send.sendViewOf({ state: 'waiting' }, 'x', 'It broke').lines[0][0], 'It broke')
    t.is(
      send.sendViewOf({ state: 'exploded' }, 'x').lines[0][0],
      'Something went wrong. Try again.',
      'a state it doesn’t know is a failure'
    )

    const offer = await app.load('js/views/words-offer.js')
    const soon = Date.now() + 60000
    const offered = offer.offerStateOf({
      state: 'offered',
      id: '0123456789abcdef',
      from: { name: 'Lia’s MacBook', platform: 'darwin', code: 'ybndrf' },
      expires: soon
    })
    t.is(offered.name, DESK, 'the sender by its label, never the name it gave')
    t.is(offered.id, '0123456789abcdef')
    t.is(offer.offerKeyOf(offered), '0123456789abcdef', 'known by the worker’s id')
    t.is(offer.offerStateOf({ id: 'nope' }).id, '')
    t.is(offer.offerStateOf({ state: 'offered', from: 'x' }).name, 'Unnamed device')
    t.ok(offer.shouldAsk(offered, { words: false }))
    t.absent(offer.shouldAsk(offered, { words: true }), 'a device with the words is never asked')
    t.absent(offer.shouldAsk(offered, { words: false }, offer.offerKeyOf(offered)), 'once closed')
    t.absent(offer.shouldAsk({ ...offered, state: 'taking' }, { words: false }))
    t.ok(offer.lapsed(offered, soon))
    t.absent(offer.shouldAsk({ ...offered, expires: NOW - 1 }, { words: false }), 'not once lapsed')
  }
)

test(
  'should ask Capy’s lock, else Touch ID, else a plain question',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app)
    const { askLock, lockReasonOf } = await app.load('js/views/settings/lock.js')
    const why = {
      touch: 'do it',
      pin: 'Enter your PIN to do it.',
      confirm: { title: 'Do it now?', body: 'This is what happens.' }
    }

    let asked = lockOf({ pin: true, touch: [] })
    let answer = askLock(why)
    await app.settle(20)
    const dialog = document.querySelector('dialog.pin-dialog')
    t.ok(dialog, 'Capy’s PIN first, even with Touch ID here')
    t.is(asked.touch.length, 0)
    t.is(
      dialog.querySelector('.set-modal__sub').textContent,
      'Enter your PIN to do it.',
      'it says why'
    )
    byText(dialog, 'Cancel').click()
    t.is(await answer, 'cancelled')
    t.is(lockReasonOf('cancelled'), 'Cancelled or not recognised.')
    answer = askLock(why)
    await enterPin(app, '111111')
    t.ok(document.querySelector('dialog.pin-dialog'), 'a wrong PIN keeps asking')
    await enterPin(app, RIGHT)
    t.is(await answer, 'ok')
    t.alike(asked.pins, ['111111', RIGHT])

    asked = lockOf({ touch: [] })
    t.is(await askLock(why), 'ok', 'no Capy lock: Touch ID')
    t.alike(asked.touch, ['do it'])
    lockOf({ touch: [false] })
    t.is(await askLock(why), 'cancelled', 'Touch ID failed or cancelled: nothing')
    t.absent(document.querySelector('dialog.set-modal'), 'and no question to slip past it')

    lockOf()
    answer = askLock(why)
    await app.settle(20)
    const question = confirmOf()
    t.ok(question, 'no lock and no Touch ID: a question')
    t.is(question.querySelector('.set-modal__title').textContent, 'Do it now?')
    t.ok(question.textContent.includes('This is what happens.'))
    byText(question, 'Cancel').click()
    t.is(await answer, 'cancelled')
    answer = askLock(why)
    await app.settle(20)
    byText(confirmOf(), 'Continue').click()
    t.is(await answer, 'ok')

    lockOf({ touch: ['reject'] })
    answer = askLock(why)
    await app.settle(20)
    t.ok(confirmOf(), 'a Touch ID that throws: the question')
    byText(confirmOf(), 'Continue').click()
    t.is(await answer, 'ok')

    for (const status of [
      () => Promise.resolve(null),
      () => Promise.reject(new Error('main is gone')),
      () => {
        throw new Error('no ipc')
      }
    ]) {
      lockOf({ status })
      answer = askLock(why)
      await app.settle(20)
      t.ok(confirmOf(), 'a PIN state it can’t read: the next step, never a refusal')
      byText(confirmOf(), 'Cancel').click()
      t.is(await answer, 'cancelled')
    }
    lockOf({ status: () => Promise.resolve(null) })
    globalThis.bridge.canPromptTouchID = () => Promise.reject(new Error('no'))
    answer = askLock(why)
    await app.settle(20)
    t.ok(confirmOf(), 'a Touch ID check that throws: the question')
    byText(confirmOf(), 'Continue').click()
    t.is(await answer, 'ok')

    lockOf({ touch: ['error'] })
    answer = askLock(why)
    await app.settle(20)
    t.ok(confirmOf(), 'a Touch ID error that isn’t a cancel: the question')
    byText(confirmOf(), 'Continue').click()
    t.is(await answer, 'ok')

    const unread = {
      set: true,
      broken: true,
      failed: true,
      waitMs: 0,
      left: 0,
      keychain: false
    }
    asked = lockOf({ touch: [], status: () => Promise.resolve(unread) })
    t.is(await askLock(why), 'ok', 'main couldn’t read the PIN: Touch ID instead')
    t.is(asked.touch.length, 1)
    t.absent(document.querySelector('dialog.pin-dialog'))
    await app.settle(20)
    t.absent(confirmOf(), 'no new PIN offered over a record main can’t read')

    const damaged = { set: true, broken: true, damaged: true, waitMs: 0, left: 0, keychain: true }
    lockOf({ touch: [false], status: () => Promise.resolve(damaged) })
    t.is(await askLock(why), 'cancelled', 'a damaged PIN: Touch ID, and its cancel holds')
    await app.settle(20)
    t.absent(confirmOf(), 'no notice when nothing passed')

    lockOf({ status: () => Promise.resolve(damaged) })
    answer = askLock(why)
    await app.settle(20)
    t.absent(document.querySelector('dialog.pin-dialog'), 'a damaged PIN is skipped')
    t.is(confirmOf().querySelector('.set-modal__title').textContent, 'Do it now?')
    byText(confirmOf(), 'Continue').click()
    t.is(await answer, 'ok', 'no Touch ID: the question opens it')
    await app.settle(20)
    let notice = confirmOf()
    t.is(notice?.querySelector('.set-modal__title').textContent, 'Your PIN couldn’t be read')
    byText(notice, 'Set a new PIN').click()
    await app.settle(20)
    const setting = document.querySelector('dialog.pin-dialog')
    t.is(setting?.querySelector('.set-modal__title').textContent, 'Set a PIN', 'a new PIN here')
    byText(setting, 'Cancel').click()
    await app.settle(20)

    lockOf({ status: () => Promise.reject(new Error('main is gone')) })
    answer = askLock(why)
    await app.settle(20)
    byText(confirmOf(), 'Continue').click()
    t.is(await answer, 'ok', 'a PIN state it can’t read: skipped')
    await app.settle(20)
    t.absent(confirmOf(), 'and no offer it couldn’t keep')

    lockOf({ status: () => Promise.resolve(damaged) })
    answer = askLock(why)
    await app.settle(20)
    byText(confirmOf(), 'Continue').click()
    await answer
    await app.settle(20)
    notice = confirmOf()
    byText(notice, 'Not now').click()
    await app.settle(20)
    t.absent(confirmOf(), 'Not now leaves it as it is')

    const spent = { set: true, broken: true, waitMs: 0, left: 0, keychain: true }
    lockOf({ touch: [], status: () => Promise.resolve(spent) })
    answer = askLock(why)
    await app.settle(20)
    let held = document.querySelector('dialog.pin-dialog')
    t.ok(
      held.querySelector('.pin__line').textContent.includes('can’t be checked'),
      'a spent PIN refuses'
    )
    byText(held, 'Cancel').click()
    t.is(await answer, 'cancelled')

    const waiting = { set: true, broken: false, waitMs: 30000, left: 0, keychain: true }
    lockOf({ status: () => Promise.resolve(waiting) })
    answer = askLock(why)
    await app.settle(20)
    held = document.querySelector('dialog.pin-dialog')
    t.ok(held.querySelector('.pin__line').textContent.includes('Try again in'), 'with the wait')
    byText(held, 'Cancel').click()
    t.is(await answer, 'cancelled')

    for (const verify of [
      () => Promise.resolve({ ok: false, waitMs: 0, left: 0, failed: true }),
      () => Promise.reject(new Error('main is gone'))
    ]) {
      lockOf({ pin: true })
      globalThis.bridge.pinVerify = verify
      answer = askLock(why)
      await enterPin(app, RIGHT)
      t.absent(document.querySelector('dialog.pin-dialog'), 'a PIN that can’t be checked closes')
      t.ok(confirmOf(), 'and the question comes next')
      byText(confirmOf(), 'Cancel').click()
      t.is(await answer, 'cancelled')
    }
  }
)

test('should add a watch from its code, behind the lock', { skip: isBare }, async (t) => {
  const app = await booted(t)
  await signIn(app)
  const asked = lockOf({ touch: [] })
  const events = await app.load('js/events.js')
  events.emit('open-settings', { tab: 'devices' })
  await app.settle(50)
  app.frame({ type: 'devices', devices: devicesList() })
  await app.settle(20)
  const add = byText(document, 'Add a watch')
  t.ok(add, 'a row for the watch')
  t.absent(add.disabled, 'the words device adds a watch')
  add.click()
  await app.settle(20)
  const dialog = document.querySelector('dialog.watch-link')
  t.ok(dialog && dialog.open)
  t.is(dialog.querySelector('.set-modal__title').textContent, 'Add an Apple Watch')
  const [digits, letters] = dialog.querySelectorAll('input')
  const go = byText(dialog, 'Add watch')
  t.ok(go.disabled, 'off until the code is whole')
  type(digits, '4821 · qk7m3x')
  t.is(digits.value, '4821', 'a pasted code fills both')
  t.is(letters.value, 'QK7M3X')
  t.absent(go.disabled)
  go.click()
  await app.settle(20)
  t.is(asked.touch.length, 1, 'the lock first')
  t.alike(sentOf(app, 'watch-link-start').pop(), {
    type: 'watch-link-start',
    nameplate: '4821',
    secret: 'QK7M3X'
  })
  const text = () => dialog.querySelector('.dlink__stage').textContent
  app.frame({ type: 'watch-link-state', state: 'connecting', expires: Date.now() + 600000 })
  await app.settle(10)
  t.ok(text().includes('Looking for your watch…'))
  t.ok(/The code works for \d+:\d\d more\./.test(dialog.querySelector('.dlink__foot').textContent))
  app.frame({
    type: 'watch-link-state',
    state: 'connecting',
    slow: true,
    expires: Date.now() + 500000
  })
  await app.settle(10)
  t.ok(text().includes('Your watch hasn’t answered yet.'))
  const asking = {
    type: 'watch-link-state',
    state: 'asking',
    expires: Date.now() + 400000,
    name: 'Watch',
    platform: 'watchos',
    code: 'i1hp55'
  }
  app.frame(asking)
  await app.settle(10)
  t.is(dialog.querySelector('.set-modal__title').textContent, 'Add this watch?')
  t.is(dialog.querySelector('.dlink__says-name').textContent, 'Watch · i1hp55')
  const buttons = [...dialog.querySelectorAll('.actions button')].map((b) => b.textContent)
  t.alike(buttons, ['Decline', 'Accept'], 'Decline first')
  byText(dialog, 'Decline').click()
  app.frame({
    type: 'error',
    request: 'watch-link-decline',
    message: 'No watch is waiting to be added'
  })
  await app.settle(10)
  t.ok(text().includes('No watch is waiting to be added'), 'a refused answer is said')
  t.absent(byText(dialog, 'Accept').disabled, 'and the buttons work again')
  lockOf({ touch: [false] })
  byText(dialog, 'Accept').click()
  await app.settle(20)
  t.is(sentOf(app, 'watch-link-accept').length, 0, 'no lock, no accept')
  t.ok(text().includes('Cancelled or not recognised.'), 'why, beside the buttons')
  lockOf({ touch: [] })
  byText(dialog, 'Accept').click()
  await app.settle(20)
  t.is(sentOf(app, 'watch-link-accept').length, 1)
  app.frame({ ...asking, state: 'adding' })
  await app.settle(10)
  t.ok(text().includes('Adding the watch to your rooms…'))
  app.frame({ ...asking, state: 'added', added: 3 })
  await app.settle(10)
  t.ok(text().includes('Watch · i1hp55 is added.'))
  t.ok(text().includes('Rooms on it: 3'))
  byText(dialog, 'Close').click()
  await app.settle(10)
  t.is(sentOf(app, 'watch-link-cancel').length, 0, 'nothing to cancel once added')

  byText(document, 'Add a watch').click()
  await app.settle(20)
  const next = document.querySelector('dialog.watch-link')
  t.ok(next.querySelector('form.watch-code'), 'a new code to type')
  const [d2, l2] = next.querySelectorAll('input')
  type(d2, '1234')
  type(l2, 'ab12cd')
  lockOf({ status: () => Promise.resolve(null) })
  byText(next, 'Add watch').click()
  await app.settle(20)
  t.is(
    confirmOf().querySelector('.set-modal__title').textContent,
    'Add this watch?',
    'no lock here: asked plainly'
  )
  byText(confirmOf(), 'Cancel').click()
  await app.settle(20)
  t.is(sentOf(app, 'watch-link-start').length, 1, 'Cancel starts nothing')
  t.ok(next.querySelector('.watch-code__hint').textContent.includes('Cancelled or not recognised.'))
  lockOf()
  byText(next, 'Add watch').click()
  await app.settle(20)
  byText(confirmOf(), 'Continue').click()
  await app.settle(20)
  t.is(sentOf(app, 'watch-link-start').length, 2, 'Continue starts it once')
  app.frame({
    type: 'error',
    request: 'watch-link-start',
    message: 'Type the six letters and digits your watch shows'
  })
  await app.settle(10)
  t.ok(next.querySelector('.watch-code__hint').textContent.includes('Type the six letters'))
  byText(next, 'Add watch').click()
  await app.settle(20)
  byText(confirmOf(), 'Continue').click()
  await app.settle(20)
  app.frame({ type: 'watch-link-state', state: 'connecting', expires: Date.now() + 600000 })
  await app.settle(10)
  byText(next, 'Cancel').click()
  app.frame({
    type: 'error',
    request: 'watch-link-cancel',
    message: 'Something went wrong. Try again.'
  })
  await app.settle(10)
  t.absent(byText(next, 'Cancel').disabled, 'a cancel that failed can be pressed again')
  next.querySelector('.set-modal__close').click()
  await app.settle(10)
  t.is(sentOf(app, 'watch-link-cancel').length, 2, 'closing it while waiting ends the link')

  app.frame({ type: 'devices', devices: devicesList(PHONE) })
  await app.settle(20)
  const off = byText(document, 'Add a watch')
  t.ok(off.disabled, 'a linked device adds no watch')
  t.ok(
    document
      .getElementById(off.getAttribute('aria-describedby'))
      .textContent.startsWith(
        'Add it from ' + DESK + ', the device that keeps your 24 words, or send the words here'
      )
  )
})

test(
  'should send the words with a new device only when ticked, behind one lock at Accept',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app)
    app.frame({ type: 'devices', devices: devicesList() })
    app.frame({
      type: 'words-send-state',
      state: 'sent',
      device: OLD,
      name: 'Windows',
      platform: 'win32',
      code: 'ot1uwi',
      expires: 0
    })
    let asked = lockOf({ touch: [] })
    const link = await app.load('js/views/settings/device-link.js')
    const ask = (expires) =>
      app.frame({
        type: 'device-link-state',
        state: 'asked',
        expires,
        name: 'iPhone',
        platform: 'ios',
        code: ''
      })
    link.openDeviceLink()
    await app.settle(10)
    ask(Date.now() + 500000)
    await app.settle(10)
    const dialog = document.querySelector('dialog.dlink')
    const box = dialog.querySelector('#dlink-words')
    t.ok(box, 'the option')
    t.absent(box.checked, 'off by default')
    box.checked = true
    box.dispatchEvent(new Event('change'))
    await app.settle(20)
    t.is(asked.touch.length, 0, 'ticking it asks nothing yet')
    box.checked = false
    box.dispatchEvent(new Event('change'))
    byText(dialog, 'Accept').click()
    await app.settle(20)
    t.is(asked.touch.length, 1, 'unticked: the same gate')
    t.alike(
      sentOf(app, 'device-link-answer'),
      [{ type: 'device-link-answer', accept: true }],
      'exactly as before'
    )

    link.openDeviceLink({ fresh: true })
    await app.settle(10)
    const second = document.querySelector('dialog.dlink')
    ask(Date.now() + 400000)
    await app.settle(10)
    const tick = () => {
      const now = second.querySelector('#dlink-words')
      now.checked = true
      now.dispatchEvent(new Event('change'))
      return now
    }
    tick()
    asked = lockOf({ touch: ['hold'] })
    byText(second, 'Accept').click()
    await app.settle(20)
    t.is(asked.touch.length, 1, 'Accept asks the lock once')
    t.ok(
      byText(second, 'Accept').disabled && byText(second, 'Decline').disabled,
      'nothing else while it asks'
    )
    t.ok(second.querySelector('#dlink-words').disabled)
    ask(Date.now() + 300000)
    await app.settle(10)
    asked.release(true)
    await app.settle(20)
    t.is(sentOf(app, 'device-link-answer').length, 1, 'another ask came in meanwhile: nothing sent')
    t.absent(byText(second, 'Accept').disabled, 'and the buttons work again')

    tick()
    asked = lockOf({ touch: [false] })
    byText(second, 'Accept').click()
    await app.settle(20)
    t.is(sentOf(app, 'device-link-answer').length, 1, 'no lock, no answer')
    t.ok(second.querySelector('.dlink__lock').textContent.includes('Cancelled or not recognised.'))
    t.absent(byText(second, 'Accept').disabled)

    asked = lockOf({ touch: [] })
    byText(second, 'Accept').click()
    await app.settle(20)
    t.alike(sentOf(app, 'device-link-answer').pop(), {
      type: 'device-link-answer',
      accept: true,
      words: true
    })
    const ios = { expires: Date.now() + 300000, name: 'iPhone', platform: 'ios' }
    app.frame({ type: 'device-link-state', state: 'accepting', ...ios, code: '' })
    await app.settle(10)
    t.absent(box.checked, 'unticked once it isn’t asking')
    const before = sentOf(app, 'get-words-send').length
    app.frame({ type: 'device-link-state', state: 'added', ...ios, code: 'kmcpqx' })
    await app.settle(10)
    t.is(second.querySelector('.set-modal__title').textContent, PHONE_NAME + ' is added.')
    t.ok(sentOf(app, 'get-words-send').length > before, 'it asks where the send stands')
    const stage = () => second.querySelector('.dlink__stage').textContent
    t.ok(stage().includes('Getting ready…'), 'not the send Recovery made before')
    t.absent(stage().includes('Windows'))
    app.frame({
      type: 'words-send-state',
      state: 'waiting',
      device: OLD,
      name: 'Windows',
      platform: 'win32',
      code: 'ot1uwi',
      expires: Date.now() + 600000
    })
    await app.settle(10)
    t.ok(stage().includes('Getting ready…'), 'nor one for another device')
    await app.settle(3200)
    t.ok(second.open, 'it stays open while the words go')
    const words = {
      device: PHONE,
      name: 'iPhone',
      platform: 'ios',
      code: 'kmcpqx',
      expires: Date.now() + 600000
    }
    app.frame({ type: 'words-send-state', state: 'waiting', ...words })
    await app.settle(10)
    t.ok(stage().includes('Waiting for ' + PHONE_NAME + '…'))
    byText(second, 'Stop sending').click()
    app.frame({
      type: 'error',
      request: 'words-send-cancel',
      message: 'No words are waiting for this device'
    })
    await app.settle(10)
    t.ok(second.querySelector('.dlink__foot').textContent.includes('Couldn’t stop it. Try again.'))
    t.ok(stage().includes('Waiting for ' + PHONE_NAME + '…'), 'the send stays on screen')
    t.absent(byText(second, 'Stop sending').disabled)
    app.frame({ type: 'words-send-state', state: 'failed', device: PHONE, expires: 0, slow: false })
    await app.settle(10)
    t.ok(
      stage().includes('The words didn’t go to ' + PHONE_NAME),
      'a failure with no code, by its key'
    )
    onlyClean(t, app)
  }
)

test(
  'should send the words to a device picked in Recovery, behind the lock',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app)
    let asked = lockOf({ pin: true })
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'recovery' })
    await app.settle(50)
    const ANDROID = 'f'.repeat(64)
    const list = [
      ...devicesList(),
      { ...devicesList()[1], key: ANDROID, platform: 'android', code: 'qxqxqx' }
    ]
    app.frame({ type: 'devices', devices: list })
    await app.settle(20)
    const panel = document.querySelector('.words-send-panel')
    t.ok(panel && !panel.hidden, 'on the words device')
    const names = [...panel.querySelectorAll('.dev-name')].map((n) => n.textContent)
    t.alike(names, [PHONE_NAME, 'Android · qxqxqx'], 'only devices that can take them')
    const sends = () =>
      [...panel.querySelectorAll('button')].filter((b) => b.textContent === 'Send the words')

    sends()[0].click()
    await app.settle(20)
    t.ok(
      sends().every((b) => b.disabled),
      'no second send while the lock asks'
    )
    byText(document.querySelector('dialog.pin-dialog'), 'Cancel').click()
    await app.settle(20)
    t.is(sentOf(app, 'words-send-start').length, 0, 'a cancelled PIN sends nothing')
    t.ok(panel.textContent.includes('Cancelled or not recognised.'))
    t.ok(sends().every((b) => !b.disabled))

    sends()[0].click()
    await enterPin(app, RIGHT)
    await app.settle(20)
    t.alike(
      sentOf(app, 'words-send-start'),
      [{ type: 'words-send-start', device: PHONE }],
      'the right PIN sends'
    )
    t.ok(
      sends().every((b) => b.disabled),
      'one send at a time'
    )
    sends()[0]?.click()
    await app.settle(20)
    t.is(sentOf(app, 'words-send-start').length, 1, 'never two')
    const dialog = document.querySelector('dialog.words-send')
    t.ok(dialog && dialog.open, 'the progress')
    app.frame({
      type: 'error',
      request: 'words-send-start',
      message: 'That device keeps your 24 words already'
    })
    await app.settle(10)
    t.ok(
      dialog.textContent.includes('That device keeps your 24 words already'),
      'the worker’s refusal'
    )
    t.ok(panel.textContent.includes('That device keeps your 24 words already'), 'on its row too')
    byText(dialog, 'Close').click()
    await app.settle(10)

    asked = lockOf({ touch: [] })
    sends()[1].click()
    await app.settle(30)
    t.is(asked.touch.length, 1)
    t.alike(sentOf(app, 'words-send-start').pop(), { type: 'words-send-start', device: ANDROID })
    const progress = document.querySelector('dialog.words-send')
    const words = {
      device: ANDROID,
      name: 'Android',
      platform: 'android',
      code: 'qxqxqx',
      expires: Date.now() + 600000
    }
    app.frame({ type: 'words-send-state', state: 'waiting', slow: true, ...words })
    await app.settle(10)
    t.ok(progress.textContent.includes('Android · qxqxqx hasn’t answered yet.'))
    t.ok(/\d+:\d\d left to answer\./.test(progress.querySelector('.dlink__foot').textContent))
    byText(progress, 'Stop sending').click()
    await app.settle(10)
    t.is(sentOf(app, 'words-send-cancel').length, 1)
    app.frame({ type: 'words-send-state', state: 'cancelled', ...words })
    await app.settle(10)
    t.ok(progress.textContent.includes('Stopped. The words didn’t go.'))
    byText(progress, 'Close').click()
    await app.settle(10)

    lockOf({ touch: [false] })
    sends()[0].click()
    await app.settle(30)
    t.is(sentOf(app, 'words-send-start').length, 2, 'no lock, nothing sent')
    onlyClean(t, app)

    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: false }
    })
    await app.settle(20)
    t.ok(panel.hidden, 'a linked device has nothing to send')
  }
)

test(
  'should ask before taking the words, name the sender, and lock first',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app, false)
    t.ok(sentOf(app, 'get-words-offer').length > 0, 'it asks where an offer stands')
    let asked = lockOf({ touch: [false] })
    const from = { name: 'Lia’s MacBook', platform: 'darwin', code: 'ybndrf' }
    const expires = Date.now() + 600000
    const ID = '0123456789abcdef'
    app.frame({ type: 'words-offer', state: 'offered', id: ID, from, expires })
    await app.settle(20)
    const dialog = document.querySelector('dialog.words-offer')
    t.ok(dialog && dialog.open, 'wherever the person is')
    t.ok(dialog.textContent.includes(DESK + ' wants to send your 24 words to this device.'))
    t.ok(dialog.textContent.includes('Sent from'))
    t.absent(dialog.textContent.includes('MacBook'), 'never the name the sender gave')
    t.alike(
      [...dialog.querySelectorAll('.actions button')].map((b) => b.textContent),
      ['Decline', 'Accept']
    )
    const escape = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(escape)
    t.ok(escape.defaultPrevented, 'Escape doesn’t answer for the person')
    byText(dialog, 'Accept').click()
    await app.settle(20)
    t.is(asked.touch.length, 1, 'the lock first')
    t.is(sentOf(app, 'words-offer-accept').length, 0, 'no lock, no words')
    t.ok(dialog.textContent.includes('Cancelled or not recognised.'))

    asked = lockOf({ touch: ['hold'] })
    byText(dialog, 'Accept').click()
    await app.settle(10)
    const OTHER = 'fedcba9876543210'
    app.frame({ type: 'words-offer', state: 'offered', id: OTHER, from, expires })
    await app.settle(10)
    asked.release(true)
    await app.settle(20)
    t.is(
      sentOf(app, 'words-offer-accept').length,
      0,
      'another offer came in during the lock: nothing'
    )

    lockOf({ touch: [] })
    byText(dialog, 'Accept').click()
    await app.settle(20)
    t.alike(
      sentOf(app, 'words-offer-accept'),
      [{ type: 'words-offer-accept', id: OTHER }],
      'by its id'
    )
    app.frame({
      type: 'error',
      request: 'words-offer-accept',
      message: 'Another offer came in. Check who sends it and accept again.'
    })
    await app.settle(10)
    t.ok(dialog.textContent.includes('Another offer came in.'), 'the refusal')
    t.absent(byText(dialog, 'Accept').disabled, 'with Accept and Decline still there')
    t.absent(byText(dialog, 'Decline').disabled)
    byText(dialog, 'Accept').click()
    await app.settle(20)
    t.is(sentOf(app, 'words-offer-accept').length, 2)
    app.frame({ type: 'words-offer', state: 'taking', id: OTHER, from, expires })
    await app.settle(10)
    t.ok(dialog.textContent.includes('Taking your 24 words from ' + DESK + '…'))
    t.ok(byText(dialog, 'Hide'), 'a way out while it takes them')
    app.frame({ type: 'words-offer', state: 'taken', id: OTHER, from, expires })
    await app.settle(10)
    t.ok(dialog.textContent.includes('This device keeps your 24 words now.'))
    byText(dialog, 'Close').click()
    await app.settle(10)
    t.absent(document.querySelector('dialog.words-offer'))

    app.frame({ type: 'words-offer', state: 'offered', id: OTHER, from, expires })
    await app.settle(10)
    t.absent(document.querySelector('dialog.words-offer'), 'not again for the same offer')

    const THIRD = 'aaaaaaaaaaaaaaaa'
    app.frame({ type: 'words-offer', state: 'offered', id: THIRD, from, expires })
    await app.settle(20)
    const again = document.querySelector('dialog.words-offer')
    t.ok(again, 'a new offer asks again')
    byText(again, 'Decline').click()
    await app.settle(10)
    t.is(sentOf(app, 'words-offer-decline').length, 1)
    t.absent(document.querySelector('dialog.words-offer'))

    app.frame({ type: 'words-offer', state: 'offered', id: 'bbbbbbbbbbbbbbbb', from, expires })
    await app.settle(20)
    app.frame({ type: 'words-offer', state: 'failed', id: 'bbbbbbbbbbbbbbbb', from, expires })
    await app.settle(10)
    const failed = document.querySelector('dialog.words-offer')
    t.ok(failed.textContent.includes('Send them again from ' + DESK))
    byText(failed, 'Close').click()
    await app.settle(10)
    t.is(sentOf(app, 'words-offer-decline').length, 2, 'closing a failed offer declines it')

    app.frame({ type: 'words-offer', state: 'offered', id: 'cccccccccccccccc', from, expires })
    await app.settle(20)
    const events = await app.load('js/events.js')
    events.emit('worker-reconnecting')
    await app.settle(10)
    const lost = document.querySelector('dialog.words-offer')
    t.ok(lost.textContent.includes('Capy lost its connection'), 'the worker went away: said')
    t.ok(byText(lost, 'Close'), 'with a way out')
    onlyClean(t, app)
  }
)

test(
  'should ask plainly where there is no lock, and send once on Continue',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app)
    lockOf()
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'recovery' })
    await app.settle(50)
    app.frame({ type: 'devices', devices: devicesList() })
    await app.settle(20)
    const panel = document.querySelector('.words-send-panel')
    byText(panel, 'Send the words').click()
    await app.settle(20)
    t.is(
      confirmOf().querySelector('.set-modal__title').textContent,
      'Send your 24 words to ' + PHONE_NAME + '?'
    )
    byText(confirmOf(), 'Cancel').click()
    await app.settle(20)
    t.is(sentOf(app, 'words-send-start').length, 0, 'Cancel sends nothing')
    byText(panel, 'Send the words').click()
    await app.settle(20)
    byText(confirmOf(), 'Continue').click()
    await app.settle(20)
    t.alike(
      sentOf(app, 'words-send-start'),
      [{ type: 'words-send-start', device: PHONE }],
      'Continue sends once'
    )
    document.querySelector('dialog.words-send')?.close()

    const link = await app.load('js/views/settings/device-link.js')
    link.openDeviceLink()
    await app.settle(10)
    app.frame({
      type: 'device-link-state',
      state: 'asked',
      expires: Date.now() + 500000,
      name: 'iPhone',
      platform: 'ios',
      code: ''
    })
    await app.settle(10)
    const dialog = document.querySelector('dialog.dlink')
    const box = dialog.querySelector('#dlink-words')
    box.checked = true
    box.dispatchEvent(new Event('change'))
    byText(dialog, 'Accept').click()
    await app.settle(20)
    t.is(
      confirmOf().querySelector('.set-modal__title').textContent,
      'Add iPhone and send it your 24 words?'
    )
    byText(confirmOf(), 'Cancel').click()
    await app.settle(20)
    t.is(sentOf(app, 'device-link-answer').length, 0)
    byText(dialog, 'Accept').click()
    await app.settle(20)
    byText(confirmOf(), 'Continue').click()
    await app.settle(20)
    t.alike(sentOf(app, 'device-link-answer'), [
      { type: 'device-link-answer', accept: true, words: true }
    ])
    onlyClean(t, app)
  }
)

test(
  'should ask plainly before taking the words where there is no lock',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app, false)
    lockOf({ status: () => Promise.reject(new Error('main is gone')) })
    const from = { name: 'Mac', platform: 'darwin', code: 'ybndrf' }
    app.frame({
      type: 'words-offer',
      state: 'offered',
      id: '0123456789abcdef',
      from,
      expires: Date.now() + 600000
    })
    await app.settle(20)
    const dialog = document.querySelector('dialog.words-offer')
    byText(dialog, 'Accept').click()
    await app.settle(20)
    t.is(
      confirmOf().querySelector('.set-modal__title').textContent,
      'Take the 24 words from ' + DESK + '?'
    )
    byText(confirmOf(), 'Cancel').click()
    await app.settle(20)
    t.is(sentOf(app, 'words-offer-accept').length, 0, 'Cancel takes nothing')
    t.absent(byText(dialog, 'Accept').disabled)
    byText(dialog, 'Accept').click()
    await app.settle(20)
    byText(confirmOf(), 'Continue').click()
    await app.settle(20)
    t.alike(sentOf(app, 'words-offer-accept'), [
      { type: 'words-offer-accept', id: '0123456789abcdef' }
    ])
  }
)

test(
  'should ask the same gate on the room list’s card, and keep asking when it fails',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app)
    lockOf()
    const link = await app.load('js/views/settings/device-link.js')
    link.openDeviceLink()
    await app.settle(10)
    const asking = { expires: Date.now() + 500000, name: 'iPhone', platform: 'ios', code: '' }
    app.frame({ type: 'device-link-state', state: 'asked', ...asking })
    await app.settle(10)
    document.querySelector('dialog.dlink .set-modal__close').click()
    await app.settle(10)
    const card = () => document.querySelector('.ask-cards .ask-card')
    byText(card(), 'Accept').click()
    await app.settle(20)
    t.is(confirmOf().querySelector('.set-modal__title').textContent, 'Add iPhone?')
    t.ok(confirmOf().textContent.includes('It gets your rooms and messages.'))
    byText(confirmOf(), 'Cancel').click()
    await app.settle(20)
    t.is(sentOf(app, 'device-link-answer').length, 0, 'Cancel adds nothing')
    t.absent(byText(card(), 'Accept').disabled, 'the card asks again')
    byText(card(), 'Accept').click()
    await app.settle(20)
    app.frame({
      type: 'device-link-state',
      state: 'asked',
      ...asking,
      expires: asking.expires + 1000
    })
    await app.settle(10)
    byText(confirmOf(), 'Continue').click()
    await app.settle(20)
    t.is(sentOf(app, 'device-link-answer').length, 0, 'another ask came in meanwhile: nothing')
    byText(card(), 'Accept').click()
    await app.settle(20)
    byText(confirmOf(), 'Continue').click()
    await app.settle(20)
    t.alike(sentOf(app, 'device-link-answer'), [{ type: 'device-link-answer', accept: true }])
    onlyClean(t, app)
  }
)

test(
  'should hide the words option on a device that doesn’t keep them',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app, false)
    const link = await app.load('js/views/settings/device-link.js')
    link.openDeviceLink()
    await app.settle(10)
    app.frame({
      type: 'device-link-state',
      state: 'asked',
      expires: Date.now() + 500000,
      name: 'iPhone',
      platform: 'ios',
      code: ''
    })
    await app.settle(10)
    t.ok(document.querySelector('dialog.dlink #dlink-words').closest('label').hidden)
  }
)
