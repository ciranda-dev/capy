// After the two-step first run, the sidebar asks to save the 24 words once there is a room (Later:
// 7 days, then 30; at once when a second device is added; Don't remind me), then "Checked your
// paper?" once Settings showed them; Lock Capy and Add a device come after, one at a time. Recovery
// words says where the person is (Not saved yet, Shown, Checked) and its Check 3 words says what's
// missing. Log out offers "Save my words first" while the words were never checked here, and holds
// the window under a cover until the worker answers, with a card when it fails. The whole renderer,
// booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const DAY = 24 * 60 * 60 * 1000
const ME_FRAME = {
  type: 'identity',
  state: 'ready',
  me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true, wordsSealed: true }
}

async function booted(t) {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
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

const button = (text, root = document) =>
  [...root.querySelectorAll('button')].find((one) => one.textContent.trim() === text)
const nudge = () => document.querySelector('.side__update--nudge')
const stored = () => JSON.parse(localStorage.getItem('capy:settings') || '{}')

test('the reminders’ rules, one card at a time', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const { nextNudge } = await app.load('js/reminders.js')
  const now = 100 * DAY
  const fresh = { since: now, words: { state: 'new', until: 0, first: null } }
  t.is(nextNudge({ record: null, now, hasRoom: true }), null, 'no record: no card')
  t.is(nextNudge({ record: fresh, now }), null, 'no room yet: nothing to keep')
  t.is(nextNudge({ record: fresh, now, hasRoom: true }), 'save')
  t.is(nextNudge({ record: fresh, now, hasRoom: true, shown: true }), 'check')
  t.is(nextNudge({ record: fresh, now, hasRoom: true, checked: true }), null, 'checked: done')
  t.is(nextNudge({ record: fresh, now, hasRoom: true, linked: true }), null, 'no words here')
  const later = { since: now, words: { state: 'later', until: now + 7 * DAY, first: now } }
  t.is(nextNudge({ record: later, now: now + DAY, hasRoom: true }), null, 'put off')
  t.is(nextNudge({ record: later, now: now + 7 * DAY, hasRoom: true }), 'save', 'back in 7 days')
  // the later cards: 3 days after the first run, once the words are settled, the lock first
  const never = { since: now, words: { state: 'never', until: 0, first: null } }
  t.is(nextNudge({ record: never, now: now + DAY, devices: 1 }), null, 'not in the first 3 days')
  t.is(nextNudge({ record: never, now: now + 3 * DAY, devices: 1 }), 'lock')
  t.is(
    nextNudge({ record: never, now: now + 3 * DAY, devices: 1, lockSet: true }),
    'device',
    'a lock set: the device card'
  )
  t.is(
    nextNudge({ record: never, now: now + 3 * DAY, devices: 2, lockSet: true }),
    null,
    'two devices already'
  )
  const lockLater = {
    ...never,
    lock: { state: 'later', until: now + 33 * DAY, first: now + 3 * DAY }
  }
  t.is(nextNudge({ record: lockLater, now: now + 4 * DAY, devices: 1 }), null, 'one card a while')
  t.is(
    nextNudge({ record: lockLater, now: now + 4 * DAY, devices: 1, linked: true }),
    null,
    'a linked device never gets the device card'
  )
  t.is(nextNudge({ record: lockLater, now: now + 33 * DAY, devices: 1 }), 'lock', 'every 30 days')
  t.alike(app.uncaught, [])
})

test(
  'the words card comes with the first room, and Later, Don’t remind me and a second device move it',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const settings = await app.load('js/settings.js')
    const reminders = await app.load('js/reminders.js')
    globalThis.bridge.pinStatus = () => Promise.resolve({ set: false, keychain: true })
    app.frame(ME_FRAME)
    await app.settle(1300)
    reminders.start(ME, { words: 'new' })
    await app.settle(20)
    t.ok(nudge().hidden, 'no room yet: no card')

    app.frame({
      type: 'rooms',
      rooms: [{ id: 'r1', name: 'Team', invite: 'one', info: { at: 1 } }]
    })
    await app.settle(50)
    t.absent(nudge().hidden, 'the first room: the card')
    t.ok(nudge().textContent.includes('Save your 24 words'))
    t.ok(nudge().textContent.includes('Nobody can reset them, not even us.'))

    // Later: back in 7 days
    const before = Date.now()
    button('Later', nudge()).click()
    await app.settle(30)
    t.ok(nudge().hidden)
    const put = stored().nudges[ME].words
    t.is(put.state, 'later')
    t.ok(put.until >= before + 7 * DAY && put.until <= Date.now() + 7 * DAY, '7 days')

    // A second device added while it is put off: back at once
    app.frame({ type: 'devices', devices: [{ key: 'd1', me: true, platform: 'darwin' }] })
    await app.settle(30)
    t.ok(nudge().hidden)
    app.frame({
      type: 'devices',
      devices: [
        { key: 'd1', me: true, platform: 'darwin' },
        { key: 'd2', platform: 'ios' }
      ]
    })
    await app.settle(50)
    t.absent(nudge().hidden, 'a second device: the card again')

    // The words showed in Settings: the second form, which opens the check
    reminders.markShown(ME)
    await app.settle(50)
    t.ok(nudge().textContent.includes('Checked your paper?'))
    button('Later', nudge()).click()
    await app.settle(30)
    const again = stored().nudges[ME].words
    t.ok(again.until >= Date.now() + 29 * DAY, 'every 30 days after the first Later')

    // Don't remind me: for good on this device
    settings.set('nudges', {
      ...stored().nudges,
      [ME]: { ...stored().nudges[ME], words: { state: 'later', until: 0, first: 1 } }
    })
    await app.settle(50)
    t.absent(nudge().hidden)
    button('Don’t remind me', nudge()).click()
    await app.settle(30)
    t.is(stored().nudges[ME].words.state, 'never')
    t.ok(nudge().hidden)
    t.alike(app.uncaught, [])
  }
)

test('Save my words opens Recovery words at its reveal', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const reminders = await app.load('js/reminders.js')
  app.frame(ME_FRAME)
  await app.settle(1300)
  reminders.start(ME, { words: 'new' })
  app.frame({ type: 'rooms', rooms: [{ id: 'r1', name: 'Team', invite: 'one', info: { at: 1 } }] })
  await app.settle(50)
  button('Save my words', nudge()).click()
  await app.settle(100)
  t.is(document.getElementById('app').dataset.view, 'settings')
  const page = document.querySelector('.set-main')
  t.ok(page.textContent.includes('Your 24 words'))
  t.ok(page.textContent.includes('Not saved yet'), 'the pill: not saved yet')
  t.ok(page.textContent.includes('the only way back into it'))
  t.ok(page.textContent.includes('Check 3 words'))
  t.absent(page.textContent.includes('Test my backup'))
  t.alike(app.uncaught, [])
})

test(
  'Check 3 words says what is missing, and the pill says Checked',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const shields = []
    globalThis.bridge.setSecure = (on, room) => {
      shields.push([on, room])
      return Promise.resolve(on)
    }
    app.frame(ME_FRAME)
    await app.settle(1300)
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'recovery', intent: 'check' })
    await app.settle(50)
    t.is(sentOf(app, 'get-words').length, 1, 'the words, for the check only')
    const WORDS = Array.from({ length: 24 }, (_, i) => 'word' + String.fromCharCode(97 + i))
    app.frame({ type: 'words', words: WORDS })
    await app.settle(50)
    // …and no secure room is why, so main still lets Copy words copy them
    t.alike(shields, [[true, false]], 'out of screenshots while three are asked')
    const quiz = document.querySelector('.words-quiz')
    t.absent(quiz.hidden)
    t.absent(quiz.textContent.includes('worda'), 'none of them on screen')
    const submit = quiz.querySelector('.actions .btn--primary')
    t.ok(submit.disabled, 'nothing to check yet')
    t.ok(submit.textContent.includes('Type 3 words'))
    const inputs = [...quiz.querySelectorAll('input')]
    const positions = inputs.map((input) => Number(/\d+/.exec(input.getAttribute('aria-label'))[0]))
    inputs[0].value = WORDS[positions[0] - 1]
    inputs[0].dispatchEvent(new Event('input'))
    await app.settle(10)
    t.ok(submit.disabled)
    t.ok(submit.textContent.includes('Type 2 more'))
    inputs[1].value = WORDS[positions[1] - 1]
    inputs[1].dispatchEvent(new Event('input'))
    inputs[2].value = WORDS[positions[2] - 1]
    inputs[2].dispatchEvent(new Event('input'))
    await app.settle(10)
    t.absent(submit.disabled, 'all three typed: Check')
    quiz.querySelector('form').dispatchEvent(new Event('submit'))
    await app.settle(30)
    t.ok(quiz.textContent.includes('These 3 words match. Check the other 21 too.'))
    t.ok(document.querySelector('.set-main').textContent.includes('Checked'), 'the pill: checked')
    t.ok(stored().backupChecked[ME] > 0)
    t.alike(app.uncaught, [])
  }
)

test(
  'Log out: Save my words first while never checked, the busy button, the cover and its failure card',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const reminders = await app.load('js/reminders.js')
    const events = await app.load('js/events.js')
    app.frame(ME_FRAME)
    await app.settle(1300)
    reminders.start(ME, { words: 'new' })
    const { confirmLogout } = await app.load('js/views/settings/logout.js')

    // Never shown here: the warning says so, and Save my words first goes to them
    confirmLogout()
    await app.settle(20)
    let dialog = document.querySelector('dialog.set-modal')
    t.ok(dialog.textContent.includes('You haven’t saved your 24 words on this computer.'))
    button('Save my words first', dialog).click()
    t.absent(dialog.open, 'it closes')
    dialog.dispatchEvent(new Event('close')) // as the browser says it (the fake DOM doesn't)
    await app.settle(50)
    t.absent(document.querySelector('dialog.set-modal'), 'the dialog went')
    t.is(document.getElementById('app').dataset.view, 'settings', 'to Recovery words')
    t.is(sentOf(app, 'logout').length, 0, 'nothing logged out')

    // Log out: the button turns busy at once, nothing in the dialog answers, then the cover
    confirmLogout()
    await app.settle(20)
    dialog = document.querySelector('dialog.set-modal')
    const box = dialog.querySelector('input.check')
    box.checked = true
    box.dispatchEvent(new Event('change'))
    const go = button('Log out', dialog)
    let leaving = 0
    events.on('leaving', () => leaving++)
    go.click()
    await app.settle(5)
    t.ok(go.classList.contains('is-busy'), 'busy at once')
    t.is(go.getAttribute('aria-busy'), 'true')
    t.ok(button('Cancel', dialog).disabled && box.disabled, 'Cancel and the tick go off')
    const cancel = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(cancel)
    t.ok(cancel.defaultPrevented, 'Escape closes nothing')
    t.is(sentOf(app, 'logout').length, 1, 'the worker gets it now')
    t.is(leaving, 1, 'the views hear it (a call is left)')
    const splash = document.getElementById('splash')
    await app.settle(400)
    t.absent(document.querySelector('dialog.set-modal'), 'the dialog gives way to the cover')
    t.ok(splash.classList.contains('splash--leaving'))
    t.absent(splash.classList.contains('splash--hidden'), 'the cover is up')
    t.ok(document.getElementById('app').hasAttribute('inert'), 'nothing under it answers')
    t.ok(splash.textContent.includes('Logging out…'))
    t.ok(splash.textContent.includes('Your rooms stay here for when you log in again.'))
    const router = await app.load('js/router.js')
    router.go('main')
    await app.settle(10)
    t.is(document.getElementById('app').dataset.view, 'settings', 'the router goes nowhere')

    // The worker couldn't: the card, Back to Capy
    app.frame({ type: 'error', request: 'logout', message: 'Something went wrong. Try again.' })
    await app.settle(20)
    t.ok(splash.classList.contains('splash--failed'))
    t.ok(splash.textContent.includes('Couldn’t log out'))
    t.ok(splash.textContent.includes('You’re still logged in on this'))
    button('Try again', splash).click()
    await app.settle(10)
    t.is(sentOf(app, 'logout').length, 2, 'Try again sends it again')
    t.absent(splash.classList.contains('splash--failed'))
    app.frame({ type: 'error', request: 'logout', message: 'Something went wrong. Try again.' })
    await app.settle(20)
    button('Back to Capy', splash).click()
    await app.settle(400)
    t.ok(splash.classList.contains('splash--hidden'), 'Back to Capy: the cover goes')
    t.absent(document.getElementById('app').hasAttribute('inert'))
    t.is(stored().nudges?.[ME]?.words?.state, 'new', 'still logged in: the path is as it was')

    // Again, and the worker says nobody is signed in: the cover lifts over the first screen
    confirmLogout()
    await app.settle(20)
    dialog = document.querySelector('dialog.set-modal')
    dialog.querySelector('input.check').checked = true
    dialog.querySelector('input.check').dispatchEvent(new Event('change'))
    button('Log out', dialog).click()
    await app.settle(400)
    t.ok(splash.classList.contains('splash--leaving'))
    app.frame({ type: 'identity', state: 'none' })
    await app.settle(400)
    t.is(document.getElementById('app').dataset.view, 'onboarding')
    t.ok(splash.classList.contains('splash--hidden'), 'the cover lifted')
    t.absent(document.getElementById('app').hasAttribute('inert'))
    t.absent(stored().nudges?.[ME], 'the path went with the words')
    t.alike(app.uncaught, [])
  }
)

test('a slow erase says it finishes at the next start', { skip: isBare }, async (t) => {
  const app = await booted(t)
  app.frame(ME_FRAME)
  await app.settle(1300)
  const leaving = await app.load('js/views/leaving.js')
  t.is(leaving.SLOW_MS, 30000, 'after 30 s')
  const splash = document.getElementById('splash')
  leaving.leave({ kind: 'erase', slowMs: 600 })
  t.alike(sentOf(app, 'logout').at(-1), { type: 'logout', erase: true })
  await app.settle(400)
  t.ok(splash.textContent.includes('Erasing this account’s copy on this'))
  t.ok(splash.textContent.includes('Your rooms stay with the people in them'))
  await app.settle(400)
  t.ok(
    splash.textContent.includes(
      'Taking longer than usual. If Capy is cut short, it finishes this at its next start.'
    ),
    'the slow line'
  )
  app.frame({ type: 'identity', state: 'none' })
  await app.settle(400)
  t.ok(splash.classList.contains('splash--hidden'))
  t.alike(app.uncaught, [])
})
