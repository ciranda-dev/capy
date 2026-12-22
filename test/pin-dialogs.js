const test = require('brittle')
const crypto = require('crypto')
const path = require('path')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const RIGHT = '482915'
const WRONG = '111111'

function fakeKdf() {
  return (value, salt, { keylen }) =>
    Promise.resolve(
      crypto.createHash('sha256').update(salt).update(value).digest().subarray(0, keylen)
    )
}

async function fakeMain(t, { touch = false } = {}) {
  const pin = require('../electron/pin')
  const dir = await t.tmp()
  const file = path.join(dir, 'pin-lock.json')
  const store = pin.createPinLock({
    file,
    kdf: fakeKdf(),
    params: { N: 16, r: 1, p: 1, keylen: 32 }
  })
  const main = { store, file, locked: false, tries: [], set: [], removed: 0 }
  const bridge = globalThis.bridge
  bridge.canPromptTouchID = () => Promise.resolve(touch)
  bridge.promptTouchID = () => Promise.resolve({ ok: false, cancelled: true })
  bridge.lock = () => {
    main.locked = true
    return Promise.resolve(true)
  }
  bridge.pinStatus = () => store.status()
  bridge.pinSet = (value) => {
    main.set.push(value)
    return store.set(value)
  }
  bridge.pinVerify = async (value) => {
    main.tries.push(value)
    const answer = await store.verify(value)
    if (answer.ok) main.locked = false
    return answer
  }
  bridge.pinChange = (current, next) => store.change(current, next)
  globalThis.bridge.pinOpenDamaged = async () => {
    if ((await store.damaged()) !== true) return false
    main.locked = false
    return true
  }
  bridge.pinRemove = async (current) => {
    const answer = await store.remove(current)
    if (answer.ok) main.removed++
    return answer
  }
  bridge.promptTouchID = () => {
    main.touched = (main.touched || 0) + 1
    const ok = main.finger === true
    return Promise.resolve({ ok, cancelled: !ok })
  }
  return main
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

async function type(app, input, text) {
  input.value = text
  input.dispatchEvent(new Event('input'))
  await app.settle(30)
}

const lineOf = (root) => root.querySelector('.pin__line').textContent

test(
  'the lock screen: covers the window, a wrong PIN, a wait, then the right one',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const main = await fakeMain(t, { touch: true })
    await main.store.set(RIGHT)

    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(60)
    const lock = document.querySelector('.lock')
    t.ok(lock, 'the lock screen is up')
    t.ok(main.locked, 'main was told the window is locked first')
    t.not(document.getElementById('app').dataset.view, 'main', 'the rooms are not shown')
    t.is(lock.querySelector('.lock__title').textContent, 'Capy is locked')
    t.is(main.touched, 1, 'the system asked for the finger by itself')
    t.is(lock.querySelector('.lock__sub').textContent, 'Touch ID to open')
    t.is(lock.querySelectorAll('.pin__cell').length, 0, 'no PIN cells beside Touch ID')
    t.is(lock.querySelector('.lock__finger--failed span').textContent, 'Touch ID didn’t open Capy')
    t.is(lineOf(lock), 'Cancelled or not recognised. The PIN’s tries aren’t touched.')
    const buttons = [...lock.querySelectorAll('.lock__alt button')]
    t.alike(
      buttons.map((b) => b.textContent),
      ['Try Touch ID again', 'Use PIN instead'],
      'a failed finger: again, or the PIN'
    )
    t.alike(main.tries, [], 'a failed finger is no PIN try')
    buttons[0].click()
    await app.settle(20)
    t.is(main.touched, 2, 'asked again only on a click')
    lock.querySelector('.lock__alt .btn--quiet').click()
    await app.settle(20)
    t.is(lock.querySelector('.lock__sub').textContent, 'Enter your PIN')
    t.alike(
      [...lock.querySelectorAll('.lock__alt button')].map((b) => b.textContent),
      ['Forgot your PIN?'],
      'the PIN, and Forgot, never a Touch ID button beside it'
    )
    t.is(lock.querySelectorAll('.pin__cell').length, 6)
    const input = lock.querySelector('.pin__input')
    t.is(input.type, 'password')
    t.is(input.inputMode, 'numeric')

    await type(app, input, '11a1')
    t.is(input.value, '111', 'digits only')
    t.is(lock.querySelectorAll('.pin__cell.is-filled').length, 3, 'a dot per digit')
    await type(app, input, WRONG)
    t.alike(main.tries, [WRONG], 'the sixth digit hands it to main')
    t.ok(lock.querySelector('.pin').classList.contains('is-wrong'))
    t.is(lineOf(lock), 'That’s not the PIN. 4 tries left.')
    t.is(input.value, '', 'the field is emptied')
    t.is(lock.querySelectorAll('.pin__cell.is-filled').length, 6, 'the six red dots stay drawn')
    await type(app, input, '1')
    t.absent(lock.querySelector('.pin').classList.contains('is-wrong'), 'until the next key')
    for (let i = 0; i < 3; i++) await type(app, input, WRONG)
    t.is(lineOf(lock), 'That’s not the PIN. 1 try left.')
    await type(app, input, WRONG)
    t.ok(
      lock.querySelector('.pin').classList.contains('is-off'),
      'the fifth: a wait, the cells dim'
    )
    t.ok(input.disabled, 'the field takes nothing meanwhile')
    t.is(lineOf(lock), 'Try again in 30 seconds')
    t.is(lock.querySelector('.pin__line b').textContent, '30 seconds', 'the time in bold')

    await main.store.forget()
    await main.store.set(RIGHT)
    input.disabled = false
    await type(app, input, RIGHT)
    await app.settle(1300)
    t.absent(document.querySelector('.lock'), 'the lock screen is gone')
    t.absent(main.locked, 'and main opened its lock')
    t.is(document.getElementById('app').dataset.view, 'main', 'the rooms show')
  }
)

test('Touch ID opens Capy, and only Touch ID: no PIN, no Forgot', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const main = await fakeMain(t, { touch: true })
  const settings = await app.load('js/settings.js')
  settings.setLock('touchid')
  main.finger = false
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
  })
  await app.settle(60)
  const lock = document.querySelector('.lock')
  t.ok(lock, 'locked by Touch ID')
  t.alike(
    [...lock.querySelectorAll('.lock__alt button')].map((b) => b.textContent),
    ['Try Touch ID again'],
    'no PIN set: no Use PIN instead, no Forgot'
  )
  main.finger = true
  lock.querySelector('.lock__alt .btn:not(.btn--quiet)').click()
  await app.settle(1300)
  t.absent(document.querySelector('.lock'), 'the finger opened it')
  t.is(document.getElementById('app').dataset.view, 'main')
})

test(
  'a damaged PIN: the lock screen opens without it, then offers a new one',
  { skip: isBare },
  async (t) => {
    const fs = require('fs')
    const app = await booted(t)
    const main = await fakeMain(t)
    await main.store.set(RIGHT)
    fs.writeFileSync(main.file, 'not a record')
    const opens = globalThis.bridge.pinOpenDamaged
    globalThis.bridge.pinOpenDamaged = () => Promise.resolve(false)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(60)
    const lock = document.querySelector('.lock')
    t.ok(main.locked, 'main holds the lock')
    t.is(lock.querySelector('.lock__sub').textContent, 'Your PIN couldn’t be read')
    t.is(lock.querySelectorAll('.pin__cell').length, 0, 'no PIN to type')
    t.alike(
      [...lock.querySelectorAll('button')].map((b) => b.textContent),
      ['Open Capy'],
      'one button, and no Forgot your PIN?'
    )
    lock.querySelector('.lock__way button').click()
    await app.settle(30)
    t.ok(document.querySelector('.lock'), 'main said no: still locked')
    t.is(lineOf(lock), 'Capy couldn’t check the PIN. Try again.')
    globalThis.bridge.pinOpenDamaged = opens
    lock.querySelector('.lock__way button').click()
    await app.settle(60)
    t.absent(document.querySelector('.lock'), 'opened')
    t.absent(main.locked, 'by main, which saw the damaged record')
    t.alike(main.tries, [], 'no PIN tried')
    const notice = [...document.querySelectorAll('dialog')].find((d) => d.className === 'set-modal')
    t.is(notice?.querySelector('.set-modal__title').textContent, 'Your PIN couldn’t be read')
    ;[...notice.querySelectorAll('button')].find((b) => b.textContent === 'Set a new PIN').click()
    await app.settle(30)
    const dialog = document.querySelector('dialog.pin-dialog')
    t.is(dialog.querySelector('.set-modal__title').textContent, 'Set a PIN')
    await type(app, dialog.querySelector('.pin__input'), '222222')
    await type(app, dialog.querySelector('.pin__input'), '222222')
    t.alike(main.set, ['222222'], 'set over the damaged record')
    const status = await main.store.status()
    t.ok(status.set && !status.damaged, 'a working PIN again')
  }
)

test('a damaged PIN with Touch ID: the finger opens it', { skip: isBare }, async (t) => {
  const fs = require('fs')
  const app = await booted(t)
  const main = await fakeMain(t, { touch: true })
  await main.store.set(RIGHT)
  fs.writeFileSync(main.file, 'not a record')
  main.finger = false
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
  })
  await app.settle(60)
  const lock = document.querySelector('.lock')
  t.is(main.touched, 1, 'Touch ID first')
  t.alike(
    [...lock.querySelectorAll('.lock__alt button')].map((b) => b.textContent),
    ['Try Touch ID again'],
    'a cancel: Touch ID again, no PIN and no way around it'
  )
  main.finger = true
  lock.querySelector('.lock__alt .btn').click()
  await app.settle(60)
  t.absent(document.querySelector('.lock'), 'the finger opened it')
  const notice = [...document.querySelectorAll('dialog')].find((d) => d.className === 'set-modal')
  t.is(notice?.querySelector('.set-modal__title').textContent, 'Your PIN couldn’t be read')
  ;[...notice.querySelectorAll('button')].find((b) => b.textContent === 'Not now').click()
  await app.settle(30)
  t.ok((await main.store.status()).damaged, 'Not now leaves it as it is')
})

test(
  'a wait whose record can’t be saved: the gate still asks the PIN',
  { skip: isBare },
  async (t) => {
    const fs = require('fs')
    const app = await booted(t)
    const main = await fakeMain(t)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(1300)
    await main.store.set(RIGHT)
    for (let i = 0; i < 5; i++) await main.store.verify(WRONG)
    const outer = JSON.parse(fs.readFileSync(main.file, 'utf8'))
    outer.record.waitFrom = Date.now() + 24 * 3600e3
    fs.writeFileSync(main.file, JSON.stringify(outer))
    const rename = fs.renameSync
    fs.renameSync = () => {
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    }
    t.teardown(() => (fs.renameSync = rename))
    const { askLock } = await app.load('js/views/settings/lock.js')
    const answer = askLock({
      touch: 'do it',
      pin: 'Enter your PIN to do it.',
      confirm: { title: 'Do it now?', body: 'This is what happens.' }
    })
    await app.settle(60)
    const dialog = document.querySelector('dialog.pin-dialog')
    t.ok(dialog, 'the PIN is asked, not skipped')
    t.ok(lineOf(dialog).includes('Try again in'), 'with the wait')
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click()
    t.is(await answer, 'cancelled')
    t.absent(main.touched, 'no Touch ID or question past it')
  }
)

test('tries used up: the lock screen still refuses', { skip: isBare }, async (t) => {
  const fs = require('fs')
  const app = await booted(t)
  const main = await fakeMain(t)
  await main.store.set(RIGHT)
  const outer = JSON.parse(fs.readFileSync(main.file, 'utf8'))
  outer.record.fails = 100
  fs.writeFileSync(main.file, JSON.stringify(outer))
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
  })
  await app.settle(60)
  const lock = document.querySelector('.lock')
  t.is(lock.querySelector('.lock__sub').textContent, 'Enter your PIN')
  t.ok(lineOf(lock).includes('can’t be checked'))
  t.alike(
    [...lock.querySelectorAll('.lock__alt button')].map((b) => b.textContent),
    ['Forgot your PIN?']
  )
  t.alike(await globalThis.bridge.pinOpenDamaged(), false, 'main opens nothing for it')
  t.ok(document.querySelector('.lock'))
})

test(
  'Forgot your PIN? needs proof: the words, checked in the worker',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const main = await fakeMain(t)
    await main.store.set(RIGHT)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(60)
    const lock = document.querySelector('.lock')
    const forgot = [...lock.querySelectorAll('.lock__alt button')].find(
      (b) => b.textContent === 'Forgot your PIN?'
    )
    forgot.click()
    await app.settle(20)
    const dialog = document.querySelector('dialog.reset-dialog')
    t.ok(dialog.open, 'Reset your PIN')
    t.absent(
      [...dialog.querySelectorAll('button')].some((b) => /erase/i.test(b.textContent)),
      'no erase is offered from the lock screen'
    )
    const ways = [...dialog.querySelectorAll('.ob-choice-row strong')].map((s) => s.textContent)
    t.alike(ways, ['Approve on another device', 'Type your 24 words'])
    dialog.querySelectorAll('.ob-choice-row')[1].click()
    await app.settle(20)
    const inputs = [...dialog.querySelectorAll('.ob-restore__cell input')]
    t.is(inputs.length, 24, 'the 24 boxes')
    const check = [...dialog.querySelectorAll('button')].find((b) => /Check/.test(b.textContent))
    t.ok(check.disabled, 'Check waits for 24 words')
    const words = Array.from({ length: 24 }, (_, i) => 'word' + 'abcdefghijklmnopqrstuvwx'[i])
    inputs[0].value = words.join(' ')
    inputs[0].dispatchEvent(new Event('input'))
    await app.settle(20)
    t.absent(check.disabled)
    const before = app.ipc.sent.length
    check.click()
    await app.settle(20)
    const sent = app.ipc.sent.slice(before).map(({ data }) => JSON.parse(String(data)))
    const asked = sent.find((message) => message.type === 'pin-reset-words')
    t.alike(asked.words, words, 'the words go to the worker')
    t.ok(
      inputs.every((input) => input.value === ''),
      'and leave the page at once'
    )
    app.frame({
      type: 'error',
      request: 'pin-reset-words',
      message: 'Those words don’t open this account'
    })
    await app.settle(20)
    t.is(
      dialog.querySelector('.input-hint.is-invalid').textContent,
      'Those words don’t open this account. Check the order and the spelling.'
    )
    t.ok(document.querySelector('.lock'), 'still locked: the window alone can’t open it')
    app.ipc.command({ type: 'pin-reset', why: 'proof' })
    await app.settle(60)
    t.absent(document.querySelector('.lock'), 'the lock is gone')
    const next = document.querySelector('dialog.pin-dialog')
    t.is(next.querySelector('.set-modal__title').textContent, 'Choose a new PIN')
    ;[...next.querySelectorAll('button')].find((b) => b.textContent === 'Skip').click()
    await app.settle(1300)
    t.is(document.getElementById('app').dataset.view, 'main', 'Skip leaves Capy open')
  }
)

test(
  'Approve on another device says which ones, by their labels (1.0.12)',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const main = await fakeMain(t)
    await main.store.set(RIGHT)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(60)
    const lock = document.querySelector('.lock')
    ;[...lock.querySelectorAll('.lock__alt button')]
      .find((b) => b.textContent === 'Forgot your PIN?')
      .click()
    await app.settle(20)
    const dialog = document.querySelector('dialog.reset-dialog')
    dialog.querySelectorAll('.ob-choice-row')[0].click()
    await app.settle(20)
    const asked = app.ipc.sent
      .map(({ data }) => String(data))
      .filter((d) => d.includes('pin-reset-ask'))
    t.is(asked.length, 1, 'it asks the worker')
    app.frame({
      type: 'pin-reset-asked',
      expires: Date.now() + 600000,
      devices: ['Mac · ybndrf', 'Work phone · kmcpqx'],
      labels: [
        { platform: 'darwin', code: 'ybndrf', nickname: '' },
        { platform: 'ios', code: 'kmcpqx', nickname: 'Work phone' }
      ],
      name: 'Windows · ot1uwi',
      label: { platform: 'win32', code: 'ot1uwi', nickname: '' }
    })
    await app.settle(20)
    t.ok(
      dialog.textContent.includes(
        'Capy on Mac · ybndrf, Work phone · kmcpqx shows “Reset the PIN on Windows · ot1uwi?”'
      ),
      'each by its type or the name you gave it, and its code'
    )
  }
)

test(
  'the rooms that come while locked stay behind the lock: not shown, not read',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const main = await fakeMain(t)
    await main.store.set(RIGHT)
    const settings = await app.load('js/settings.js')
    const ROOM = '7'.repeat(32)
    settings.set('lastRoom', ROOM)
    const reads = () =>
      app.ipc.sent
        .filter(({ data }) => typeof data === 'string' && data.startsWith('{'))
        .map(({ data }) => JSON.parse(data))
        .filter((message) => message.type === 'read')
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(60)
    const lock = document.querySelector('.lock')
    const input = lock.querySelector('.pin__input')
    app.frame({
      type: 'rooms',
      rooms: [{ id: ROOM, name: 'Locked room', invite: 'i'.repeat(106), info: { at: 1 } }]
    })
    const now = Date.now()
    app.frame({
      type: 'messages',
      roomId: ROOM,
      messages: [{ id: now + '-1', at: now, from: 'b'.repeat(64), mine: false, text: 'secret' }]
    })
    await app.settle(60)
    t.ok(document.querySelector('.lock'), 'still locked')
    t.not(document.getElementById('app').dataset.view, 'main', 'the rooms are not shown')
    t.alike(reads(), [], 'nothing was read while locked')

    await type(app, input, RIGHT)
    await app.settle(1300)
    t.absent(document.querySelector('.lock'), 'the right PIN opens Capy')
    t.is(document.getElementById('app').dataset.view, 'main', 'the rooms show')
    t.is(
      document.querySelector('#pane-chat .chat-header__name')?.textContent,
      'Locked room',
      'on the room that got ready behind the lock'
    )
    t.is(reads().length, 1, 'read once it shows')
  }
)

test('the lock screen starts in a wait main kept', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const main = await fakeMain(t)
  await main.store.set(RIGHT)
  for (let i = 0; i < 5; i++) await main.store.verify(WRONG)
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
  })
  await app.settle(60)
  const lock = document.querySelector('.lock')
  t.ok(lock.querySelector('.pin').classList.contains('is-off'))
  t.ok(/^Try again in (30|29) seconds$/.test(lineOf(lock)), lineOf(lock))
  t.alike(
    [...lock.querySelectorAll('.lock__alt > *')].map((e) => e.className),
    ['lock__spacer', 'btn btn--quiet'],
    'no Touch ID: its place is kept'
  )
})

test(
  'no PIN and no Touch ID lock: Capy opens straight to the rooms',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const main = await fakeMain(t)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(1300)
    t.absent(document.querySelector('.lock'))
    t.absent(main.locked)
    t.is(document.getElementById('app').dataset.view, 'main')
  }
)

test(
  'Set a PIN asks twice, a mismatch starts again; Remove asks for the current one',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const main = await fakeMain(t)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(1300)
    const { pinDialog } = await app.load('js/views/settings/lock.js')

    const set = pinDialog('set')
    await app.settle(10)
    let dialog = document.querySelector('dialog.pin-dialog')
    t.ok(dialog.open, 'the dialog is open')
    t.is(dialog.querySelector('.set-modal__title').textContent, 'Set a PIN')
    t.ok(
      /doesn’t encrypt your files/.test(dialog.querySelector('.set-modal__sub').textContent),
      'it says what it is not'
    )
    t.is(
      dialog.querySelector('.pin-keeper').textContent,
      'Your Mac may ask for your keychain password so Capy can keep the PIN safe. That is normal.',
      'what the keychain may ask, before it asks'
    )
    const step = () => dialog.querySelector('.pin-step').textContent
    let input = dialog.querySelector('.pin__input')
    t.is(step(), 'Enter a PIN')
    await type(app, input, RIGHT)
    t.is(step(), 'Enter it again')
    await type(app, input, '654321')
    t.is(step(), 'Enter a PIN', 'a mismatch starts again')
    t.is(lineOf(dialog), 'The two PINs don’t match. Start again.')
    t.alike(main.set, [], 'nothing was set')
    await type(app, input, RIGHT)
    await type(app, input, RIGHT)
    t.alike(main.set, [RIGHT], 'set in main once both match')
    t.is(lineOf(dialog), 'Your PIN is set.')
    t.ok(dialog.querySelector('.pin').classList.contains('is-ok'))
    const done = dialog.querySelector('.btn--primary')
    t.is(done.textContent, 'Done')
    done.click()
    t.is(await set, true)
    t.ok((await main.store.status()).set, 'main has it')

    const remove = pinDialog('remove')
    await app.settle(10)
    dialog = document.querySelector('dialog.pin-dialog')
    t.ok(dialog.querySelector('.pin-keeper').hidden, 'removing seals nothing: no line')
    input = dialog.querySelector('.pin__input')
    t.is(step(), 'Enter your current PIN')
    await type(app, input, WRONG)
    t.is(lineOf(dialog), 'That’s not your current PIN.')
    t.is(main.removed, 0)
    await type(app, input, RIGHT)
    t.is(await remove, true)
    t.is(main.removed, 1)
    t.absent((await main.store.status()).set, 'gone from main')

    const cancelled = pinDialog('set')
    await app.settle(10)
    dialog = document.querySelector('dialog.pin-dialog')
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click()
    t.is(await cancelled, false)
    t.absent(document.querySelector('dialog.pin-dialog'), 'the dialog left the page')
  }
)

test(
  'Lock Capy in Settings: Touch ID dimmed where there is none, the PIN with its tools',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const main = await fakeMain(t)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(1300)
    const { lockRows } = await app.load('js/views/settings/lock.js')
    const rows = lockRows()
    await app.settle(30)
    const options = [...rows.row.querySelectorAll('.lock-method .seg__item')]
    t.alike(
      options.map((o) => o.textContent),
      ['Off', 'Touch ID', 'PIN']
    )
    t.alike(
      options.map((o) => o.getAttribute('aria-checked')),
      ['true', 'false', 'false']
    )
    t.ok(options[1].disabled, 'no Touch ID here: dimmed, in its place')
    t.is(
      rows.note.querySelector('.lock-line__text').textContent,
      'This computer has no Touch ID. A PIN locks Capy here.'
    )
    t.absent(rows.note.classList.contains('lock-line--pin'), 'Change and Remove are hidden')

    await main.store.set(RIGHT)
    await rows.refresh()
    t.alike(
      options.map((o) => o.getAttribute('aria-checked')),
      ['false', 'false', 'true'],
      'a PIN in main is the method, whatever the window kept'
    )
    t.ok(rows.note.classList.contains('lock-line--pin'))
    t.ok(rows.note.textContent.startsWith('Your PIN is asked when Capy opens'))
  }
)

test(
  'leaving the lock in use proves it first, and a cancel leaves it as it was (1.0.15)',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const main = await fakeMain(t, { touch: true })
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(1300)
    const settings = await app.load('js/settings.js')
    const { lockRows } = await app.load('js/views/settings/lock.js')
    settings.setLock('touchid')
    const rows = lockRows()
    await app.settle(30)
    const options = [...rows.row.querySelectorAll('.lock-method .seg__item')]
    const picked = () =>
      options.find((o) => o.getAttribute('aria-checked') === 'true').dataset.method
    t.is(picked(), 'touchid')
    const dialog = () => document.querySelector('dialog.pin-dialog')

    main.touched = 0
    main.finger = false
    options[0].click()
    await app.settle(30)
    t.is(main.touched, 1, 'Touch ID was asked')
    t.is(picked(), 'touchid', 'cancelled: still Touch ID')
    t.is(settings.lock(), 'touchid')
    main.finger = true
    options[0].click()
    await app.settle(30)
    t.is(main.touched, 2)
    t.is(picked(), 'off', 'the finger: off')

    settings.setLock('touchid')
    await rows.refresh()
    main.finger = false
    options[2].click()
    await app.settle(30)
    t.is(main.touched, 3)
    t.absent(dialog(), 'no PIN asked without the finger')
    t.is(picked(), 'touchid')
    main.finger = true
    options[2].click()
    await app.settle(30)
    t.is(main.touched, 4)
    t.ok(dialog(), 'then Set a PIN')
    ;[...dialog().querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click()
    await app.settle(30)
    t.is(picked(), 'touchid', 'cancelled: still Touch ID')
    t.absent((await main.store.status()).set)
    options[2].click()
    await app.settle(30)
    const input = dialog().querySelector('.pin__input')
    await type(app, input, RIGHT)
    await type(app, input, RIGHT)
    dialog().querySelector('.btn--primary').click()
    await app.settle(30)
    t.is(picked(), 'pin', 'the PIN, once set')
    t.alike(main.set, [RIGHT])

    const touched = main.touched
    options[0].click()
    await app.settle(30)
    t.is(dialog().querySelector('.set-modal__title').textContent, 'Remove PIN')
    dialog().querySelector('.set-modal__close').click()
    await app.settle(30)
    t.is(picked(), 'pin')
    options[1].click()
    await app.settle(30)
    t.is(main.touched, touched, 'no Touch ID before the PIN')
    await type(app, dialog().querySelector('.pin__input'), WRONG)
    t.is(lineOf(dialog()), 'That’s not your current PIN.')
    t.alike(main.tries, [WRONG], 'checked in main, where the tries are counted')
    await type(app, dialog().querySelector('.pin__input'), RIGHT)
    await app.settle(30)
    t.is(main.touched, touched + 1, 'then the finger')
    t.is(picked(), 'touchid')
    t.is(main.removed, 1, 'and only then the PIN goes')
  }
)

test(
  'the keychain line says what each system does, before it does it',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await fakeMain(t)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1 }
    })
    await app.settle(1300)
    const { pinDialog, keeperText } = await app.load('js/views/settings/lock.js')
    t.is(
      keeperText('win32', true),
      'Capy keeps the PIN protected by your Windows account. You will not see any prompt.'
    )
    t.is(
      keeperText('linux', true),
      'Your system may ask to unlock the password keyring so Capy can keep the PIN. That is normal.'
    )
    globalThis.bridge.platform = 'linux'
    globalThis.bridge.pinStatus = () =>
      Promise.resolve({ set: false, broken: false, waitMs: 0, left: 5, keychain: false })
    const set = pinDialog('set')
    await app.settle(30)
    const dialog = document.querySelector('dialog.pin-dialog')
    t.is(
      dialog.querySelector('.pin-keeper').textContent,
      'This computer has no keychain Capy can use, so the PIN’s record is a file only you can read here.'
    )
    dialog.querySelector('.set-modal__close').click()
    t.is(await set, false)
  }
)
