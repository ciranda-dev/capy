// the 24 words at rest and on screen. The first run doesn't show the words at all (two steps, the
// name last); a computer whose sealed words its keychain didn't open says so and offers Recovery,
// Try again and a new identity; Settings → Recovery words copies through main (which clears the
// clipboard a minute later), says so, and says how the words are kept here. The whole renderer,
// booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const WORDS = Array.from({ length: 24 }, (_, i) => 'word' + String.fromCharCode(97 + i))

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
const title = () => document.querySelector('#view-onboarding .ob-card__title')?.textContent

test(
  'the first run is two steps and never shows or keeps the words (1.0.17)',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const shields = []
    globalThis.bridge.setSecure = (on) => {
      shields.push(on)
      return Promise.resolve(on)
    }
    app.frame({ type: 'identity', state: 'none' })
    await app.settle(1300)
    const first = document.querySelector('#view-onboarding .ob-card')
    t.ok(first.textContent.includes('Welcome · 2 short steps'))
    t.ok(first.textContent.includes('Pick the name people see'))
    t.ok(first.textContent.includes('Open your first room'))
    t.absent(first.textContent.includes('24 words'), 'nothing of the words before the rooms')
    t.is(
      document.querySelector('#view-onboarding .ob__log-title')?.textContent,
      'Now',
      'the log: the one step there is now'
    )
    t.is(document.querySelectorAll('#view-onboarding .ob-quest').length, 1)
    button('Get started').click()
    await app.settle(20)
    t.is(title(), 'Pick a name and a look')
    t.ok(
      document
        .querySelector('#view-onboarding .ob-stepper__count')
        .textContent.includes('Step 2 of 2')
    )
    t.is(sentOf(app, 'new-words').length, 0, 'no words are made before Enter Capy')
    const nick = document.getElementById('ob-nick')
    nick.value = 'Lia'
    nick.dispatchEvent(new Event('input'))
    await app.settle(20)
    button('Enter Capy').click()
    await app.settle(20)
    t.is(sentOf(app, 'new-words').length, 1, 'Enter Capy: the worker makes the words')
    t.is(sentOf(app, 'create-identity').length, 0, 'and the identity once it has them')
    app.frame({ type: 'new-words', words: WORDS })
    await app.settle(20)
    t.alike(
      sentOf(app, 'create-identity').map((m) => m.name),
      ['Lia']
    )
    t.absent(document.body.textContent.includes('worda'), 'the words are never on screen')
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 0, status: '', words: true }
    })
    await app.settle(600)
    t.is(document.getElementById('app').dataset.view, 'main', 'straight into the rooms')
    t.absent(JSON.stringify(localStorage).includes('worda'), 'nothing of them is kept')
    const record = JSON.parse(localStorage.getItem('capy:settings')).nudges[ME]
    t.is(record.words.state, 'new', 'the reminder waits for the first room')
    t.alike(shields, [], 'no step asks to be kept out of screenshots: no words on screen')
    t.alike(app.uncaught, [])
  }
)

test(
  'words the keychain didn’t open: say so, Try again, Recovery, a new identity',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    app.frame({ type: 'identity', state: 'none', wordsLocked: true })
    await app.settle(1300)
    t.is(document.getElementById('app').dataset.view, 'onboarding')
    t.is(title(), 'Your words didn’t open on this computer')
    const card = () => document.querySelector('#view-onboarding .ob-card')
    t.ok(card().textContent.includes('sealed by this computer’s keychain'))
    t.absent(button('Link to my account', card()), 'no link: the words are this computer’s')
    t.absent(document.querySelector('#view-onboarding .ob-first .ob-card + .ob-card'))

    // Try again, while the keychain still won't: it says so, and stays
    button('Try again', card()).click()
    await app.settle(10)
    t.is(sentOf(app, 'open-words').length, 1)
    app.frame({ type: 'identity', state: 'none', wordsLocked: true })
    await app.settle(20)
    t.is(title(), 'Your words didn’t open on this computer')
    t.ok(
      card().textContent.includes(
        'The keychain still didn’t open them. Use Recovery with your 24 words.'
      )
    )

    // Recovery: the 24 words at once, and Back to this card
    const recovery = [...card().querySelectorAll('.ob-choice-row')].find((row) =>
      row.textContent.includes('Recovery')
    )
    recovery.click()
    await app.settle(20)
    t.is(title(), 'Type your 24 words')
    button('Back').click()
    await app.settle(20)
    t.is(title(), 'Your words didn’t open on this computer', 'back where it said so')

    // A new identity: its first step (the name), whose Back comes here too
    button('Create a new identity', card()).click()
    await app.settle(20)
    t.is(title(), 'Pick a name and a look')
    button('Back').click()
    await app.settle(20)
    t.is(title(), 'Your words didn’t open on this computer')

    // Try again once the keychain answers: in, to the rooms
    button('Try again', card()).click()
    await app.settle(10)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
    })
    await app.settle(30)
    t.is(document.getElementById('app').dataset.view, 'main')
    t.alike(app.uncaught, [])
  }
)

test(
  'Recovery words: Copy goes through main and says the clipboard clears; how they are kept',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const bridge = globalThis.bridge
    const copied = []
    bridge.copyWords = (text) => {
      copied.push(text)
      return Promise.resolve(true)
    }
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true, wordsSealed: true }
    })
    await app.settle(1300)
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'recovery' })
    await app.settle(50)
    const kept = () =>
      [...document.querySelectorAll('.set-card')].find((card) =>
        card.textContent.includes('Kept on this computer')
      )
    t.ok(kept()?.textContent.includes('Sealed by this computer’s keychain'))
    t.ok(kept().textContent.includes('doesn’t open your words without it'))

    // No Touch ID, no PIN: hold to reveal
    const reveal = document.querySelector('.words__reveal')
    reveal.onkeydown({ key: 'Enter', repeat: false, preventDefault() {} })
    await app.settle(800)
    t.is(sentOf(app, 'get-words').length, 1)
    app.frame({ type: 'words', words: WORDS })
    await app.settle(20)
    const line = document.querySelector('.words__copied')
    t.ok(line.classList.contains('is-off'), 'its line waits, unseen, in its place')
    const copy = [...document.querySelectorAll('.words__actions button')].find((b) =>
      b.textContent.includes('Copy words')
    )
    copy.click()
    await app.settle(20)
    t.alike(copied, [WORDS.join(' ')], 'main gets the words as one line')
    t.ok(copy.textContent.includes('Copied ✓'))
    t.absent(line.classList.contains('is-off'))
    t.ok(
      line.textContent.includes(
        'Capy clears the clipboard in a minute if your words are still on it.'
      )
    )
    button('Hide words').click()
    await app.settle(10)
    t.ok(line.classList.contains('is-off'), 'it goes with the words')

    // Main can't copy (a secure room on screen, locked): it says so
    bridge.copyWords = () => Promise.resolve(false)
    reveal.onkeydown({ key: 'Enter', repeat: false, preventDefault() {} })
    await app.settle(800)
    app.frame({ type: 'words', words: WORDS })
    await app.settle(20)
    copy.click()
    await app.settle(20)
    t.ok(copy.textContent.includes("Couldn't copy"))
    t.ok(line.classList.contains('is-off'))

    // Linux's basic_text: the plain file, and the page says so
    bridge.pinStatus = () =>
      Promise.resolve({ set: false, broken: false, waitMs: 0, left: 5, keychain: false })
    app.frame({
      type: 'identity',
      state: 'ready',
      me: {
        key: ME,
        tag: 'aaaa',
        name: 'Lia',
        look: 1,
        status: '',
        words: true,
        wordsSealed: false
      }
    })
    await app.settle(30)
    t.ok(kept().textContent.includes('In a file only you can read here'))
    t.ok(
      kept().textContent.includes(
        'This computer has no keychain Capy can use, so your words are in a file only you can read here.'
      )
    )
    // In a snap whose keychain plug is off: how to connect it (the Snap Store keeps it manual)
    const ident = {
      type: 'identity',
      state: 'ready',
      me: {
        key: ME,
        tag: 'aaaa',
        name: 'Lia',
        look: 1,
        status: '',
        words: true,
        wordsSealed: false
      }
    }
    const note = () => kept().querySelector('.kept-snap')
    const platform = bridge.platform
    bridge.platform = 'linux'
    bridge.snapAccess = () => Promise.resolve({ name: 'capy', connected: ['camera'] })
    app.frame(ident)
    await app.settle(30)
    t.absent(note().hidden, 'a snap with the keychain off says how')
    t.ok(note().textContent.includes('sudo snap connect capy:password-manager-service'))
    t.ok(note().textContent.includes('a snap can’t reach the keychain'))
    bridge.snapAccess = () =>
      Promise.resolve({ name: 'capy', connected: ['camera', 'password-manager-service'] })
    app.frame(ident)
    await app.settle(30)
    t.ok(note().hidden, 'connected: nothing to say')
    bridge.snapAccess = () => Promise.resolve(null)
    app.frame(ident)
    await app.settle(30)
    t.ok(note().hidden, 'not a snap: nothing to say')
    bridge.snapAccess = () => Promise.reject(new Error('no'))
    app.frame(ident)
    await app.settle(30)
    t.ok(note().hidden, 'main fails: nothing to say')
    bridge.platform = platform
    // A linked device has no words here: nothing to say of them
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: false }
    })
    await app.settle(30)
    t.ok(kept().hidden)
    t.alike(app.uncaught, [])
  }
)
