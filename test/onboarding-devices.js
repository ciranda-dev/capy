// the first screens of a device that already uses Capy. "I already use Capy" asks how to sign in;
// Link to my account takes a capy://device link, asks with it and waits for the device that keeps
// the words to accept it, saying each step in one card; a device its account removed says who did
// it; Recovery warns first, and reads the saved words file through the worker. The whole renderer,
// booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')
const z32 = require('z32')
const BlindPairing = require('blind-pairing')

// A frame the window wrote, as JSON (its hello is a plain string)
function jsonOf(data) {
  try {
    return JSON.parse(data)
  } catch {
    return null
  }
}

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
// the device that keeps the words, as the worker says it: its label, from its code
const DESK = { name: 'Mac · ybndrf', platform: 'darwin', code: 'ybndrf' }

const randomKey = () => {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < 32; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Buffer.from(bytes)
}

test(
  'should link this device with a link, and say each step on one card',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never in Bare
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    const sent = (type) =>
      app.ipc.sent.map(({ data }) => jsonOf(data)).filter((message) => message?.type === type)
    const title = () => document.querySelector('.ob-card__title').textContent
    const button = (text) =>
      [...document.querySelectorAll('button')].find((one) => one.textContent.includes(text))

    app.frame({ type: 'identity', state: 'none' })
    await app.settle(1300)
    t.ok(button('I already use Capy'), 'the welcome asks if you already use Capy')
    button('I already use Capy').click()
    await app.settle(20)
    t.is(title(), 'How do you want to sign in?')
    const rows = document.querySelectorAll('.ob-choice-row')
    t.is(rows.length, 2, 'two ways in, each a button')
    t.ok(rows[0].className.includes('ob-choice-row--usual'), 'linking is the usual one')
    t.ok(rows[0].textContent.includes('Usual'))
    t.ok(rows[1].textContent.includes('Recovery'))

    rows[0].click()
    await app.settle(20)
    t.is(title(), 'Link to my account')
    const input = document.querySelector('#ob-link')
    t.is(input.getAttribute('dir'), 'ltr', 'a link reads left to right in Arabic too')
    t.is(input.getAttribute('spellcheck'), 'false')
    const link = button('Link')
    t.ok([...document.querySelectorAll('.ob-card .actions--wizard button')].includes(link))
    const feedback = document.querySelector('.ob-card__body > .input-hint')

    // A room invite is no device link, and Link stays off
    const room = z32.encode(BlindPairing.createInvite(randomKey()).invite)
    input.value = 'capy://join/' + room
    input.dispatchEvent(new Event('paste'))
    await app.settle(20)
    t.is(feedback.textContent, 'That’s a room invite. Open it once you’re signed in.')
    input.value = 'hello there'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new Event('paste'))
    await app.settle(20)
    t.is(feedback.textContent, 'That isn’t a device link.')

    const invite = z32.encode(
      BlindPairing.createInvite(randomKey(), { expires: Date.now() + 600000 }).invite
    )
    const deviceLink = 'capy://device/' + invite
    input.value = deviceLink
    input.dispatchEvent(new Event('input'))
    await app.settle(20)
    t.is(feedback.textContent, '', 'a device link')
    t.absent(link.disabled, 'Link is on')
    link.click()
    await app.settle(20)
    t.is(
      sent('link-device')
        .map((message) => message.link)
        .join(' '),
      deviceLink,
      'the worker asks with it'
    )

    // The worker said no (its own words, in the window's): said under the field
    app.frame({ type: 'error', request: 'link-device', message: 'That isn’t a device link' })
    await app.settle(20)
    t.is(feedback.textContent, 'That isn’t a device link.')
    link.click()
    await app.settle(20)
    app.frame({
      type: 'link-status',
      state: 'asking',
      expires: Date.now() + 600000,
      device: { name: 'Linux', platform: 'linux', code: '' },
      other: null
    })
    await app.settle(20)
    t.is(title(), 'Looking for your other device…')
    const card = document.querySelector('.ob-card')
    t.ok(card.querySelector('.stage .ob-seek'), 'the stage tile waits')
    const primary = card.querySelector('.actions--wizard .btn--primary')
    t.is(primary.style.visibility, 'hidden', 'no main action while it waits, its place kept')
    t.ok(
      document.querySelector('.ob-card__title').className.includes('ob-card__title--2'),
      'the title keeps two lines'
    )
    t.ok(card.textContent.includes('Nothing of your account travels yet.'))
    // nobody answered for a while (the worker's slow): what to try, still looking
    app.frame({
      type: 'link-status',
      state: 'asking',
      slow: true,
      expires: Date.now() + 600000,
      device: { name: 'Linux', platform: 'linux', code: '' },
      other: null
    })
    await app.settle(20)
    t.is(title(), 'Looking for your other device…')
    t.ok(card.textContent.includes('Not found yet.'), 'it says what to try')
    t.ok(card.textContent.includes('Add a device open there'))
    // Found: the other device answered, and the two connect
    app.frame({
      type: 'link-status',
      state: 'connecting',
      slow: false,
      expires: Date.now() + 600000,
      device: { name: 'Linux', platform: 'linux', code: '' },
      other: DESK
    })
    await app.settle(20)
    t.is(title(), 'Found Mac · ybndrf', 'found it, by its label')
    t.ok(card.textContent.includes('Connecting…'))

    // The device that keeps the words has the request: accept it there
    app.frame({
      type: 'link-status',
      state: 'asked',
      expires: Date.now() + 600000,
      device: { name: 'Linux', platform: 'linux', code: '' },
      other: DESK
    })
    await app.settle(20)
    t.is(document.querySelector('.ob-card'), card, 'the same card, its words swapped')
    // the other device by its label, this one by its type (no code before it's in)
    t.is(title(), 'Accept it on Mac · ybndrf')
    t.ok(card.querySelector('.ob-card__title .dev-name'), 'the name is isolated')
    t.ok(card.textContent.includes('This device says it is “Linux”.'))
    t.ok(card.querySelector('.stage--asked'))
    t.ok(
      /has your request · (9:5\d|10:00) left/.test(card.querySelector('.stage').textContent),
      'with the time the link has left, as the invite says'
    )

    // Declined there
    app.frame({
      type: 'link-status',
      state: 'declined',
      expires: Date.now() + 600000,
      device: { name: 'Linux', platform: 'linux', code: '' },
      other: DESK
    })
    await app.settle(20)
    t.is(title(), 'Not linked')
    t.ok(card.textContent.includes('Mac · ybndrf didn’t add this device.'))
    t.is(primary.style.visibility, '', 'Paste a new link')
    t.ok(primary.textContent.includes('Paste a new link'))
    for (const state of ['expired', 'used', 'two', 'cancelled', 'failed', 'cantreach']) {
      app.frame({ type: 'link-status', state, device: {}, other: DESK })
      await app.settle(5)
      t.is(document.querySelector('.ob-card'), card, state + ': the same card')
    }
    t.is(title(), 'Not linked yet', 'can’t reach')
    t.ok(primary.textContent.includes('Try again'))
    primary.click()
    await app.settle(20)
    t.is(sent('retry-link').length, 1, 'Try again asks again')

    // Accepted: the account comes, and the card says you're in
    app.frame({
      type: 'link-status',
      state: 'accepted',
      device: { name: 'Linux', platform: 'linux', code: '' },
      other: DESK
    })
    await app.settle(20)
    t.is(title(), 'Accepted on Mac · ybndrf', '1.0.15: accepted, said as such')
    t.ok(card.textContent.includes('Your account is coming over to this device…'))
    const back = card.querySelector('.actions--wizard .btn--quiet')
    t.is(back.style.visibility, 'hidden', 'no Cancel while the account comes')
    app.frame({
      type: 'link-status',
      state: 'joining',
      slow: true,
      device: { name: 'Linux', platform: 'linux', code: 'cpqxot' },
      other: DESK
    })
    await app.settle(20)
    t.ok(card.textContent.includes('This is taking longer than it should.'), 'slow: what to try')
    t.is(back.style.visibility, '', 'and Cancel, for a new link')
    app.frame({
      type: 'link-status',
      state: 'joining',
      slow: false,
      device: { name: 'Linux', platform: 'linux', code: 'cpqxot' },
      other: DESK
    })
    app.frame({ type: 'identity', state: 'linking' })
    await app.settle(20)
    t.is(document.querySelector('.ob-card'), card, 'a window still linking stays on the card')
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '', words: false }
    })
    await app.settle(20)
    t.is(title(), 'You’re in, Ana')
    t.absent(title().includes('#'), 'no tag')
    t.ok(card.textContent.includes('Your rooms and messages are coming over from Mac · ybndrf.'))
    t.ok(card.textContent.includes('Linux · cpqxot'), 'and this one by its label, once it’s in')
    t.ok(primary.textContent.includes('Open Capy'))
    // the rooms as they come over, counted from the worker's list
    app.frame({ type: 'rooms', rooms: [{ id: 'r'.repeat(64), name: 'Team' }] })
    await app.settle(20)
    t.ok(card.textContent.includes('1 room here so far.'))
    app.frame({
      type: 'rooms',
      rooms: [
        { id: 'r'.repeat(64), name: 'Team' },
        { id: 's'.repeat(64), name: 'Family', waiting: true }
      ]
    })
    await app.settle(20)
    t.ok(card.textContent.includes('2 rooms here so far.'))
  }
)

test('should say a device was removed, and offer the ways back in', { skip: isBare }, async (t) => {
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
  const sent = (type) =>
    app.ipc.sent.map(({ data }) => jsonOf(data)).filter((message) => message?.type === type)
  const title = () => document.querySelector('.ob-card__title').textContent
  const button = (text) =>
    [...document.querySelectorAll('button')].find((one) => one.textContent.includes(text))

  app.frame({ type: 'identity', state: 'none' })
  await app.settle(1300)
  app.frame({
    type: 'device-removed',
    by: 'Mac · ybndrf',
    byLabel: { platform: 'darwin', code: 'ybndrf', nickname: 'Desk' },
    at: Date.UTC(2026, 9, 25),
    erased: true
  })
  await app.settle(20)
  t.is(title(), 'This device was removed from your account')
  const subtitle = document.querySelector('.ob-card__subtitle').textContent
  t.ok(subtitle.startsWith('Desk · ybndrf removed it on'), 'who removed it, by its label')
  t.ok(subtitle.endsWith('Capy erased what it kept of your account here.'))
  t.ok(button('Create a new identity'), 'and a new identity, out of the way')
  const rows = document.querySelectorAll('.ob-choice-row')
  t.is(rows.length, 2)
  t.absent(rows[0].textContent.includes('Usual'))

  // Recovery: the warning first, then the words, or the saved file the worker reads
  rows[1].click()
  await app.settle(20)
  t.is(title(), 'Recovery')
  t.ok(button('Link instead'))
  button('Continue to my 24 words').click()
  await app.settle(20)
  t.is(title(), 'Type your 24 words')
  t.ok(document.querySelector('.ob-aside'), 'with the saved file beside the grid')
  let picked = '/Users/ana/Documents/Capy recovery words.txt'
  globalThis.bridge.openWordsFile = () => Promise.resolve(picked)
  button('Open a saved file…').click()
  await app.settle(20)
  t.alike(sent('restore-from-file'), [{ type: 'restore-from-file', path: picked }])
  const feedback = document.querySelector('.ob-card__body > .input-hint')
  t.is(feedback.textContent, 'Reading Capy recovery words.txt…', 'its name only')
  const boxes = [...document.querySelectorAll('.ob-restore__cell .input')]
  t.ok(
    boxes.length === 24 && boxes.every((box) => box.classList.contains('is-off')),
    'the grid stays off'
  )
  t.ok(
    [...document.querySelectorAll('.ob-restore__cell input')].every((input) => input.value === ''),
    'and empty: the words never come here'
  )
  app.frame({ type: 'error', request: 'restore-from-file', message: 'That file could not be read' })
  await app.settle(20)
  t.is(feedback.textContent, 'Capy couldn’t read that file.')
  picked = '/Users/ana/words.txt'
  button('Open a saved file…').click()
  await app.settle(20)
  app.frame({ type: 'error', request: 'restore-from-file', message: 'Type all 24 words' })
  await app.settle(20)
  t.is(
    feedback.textContent,
    'Those words don’t open an identity. Check the order and the spelling.',
    'one sentence, whatever was wrong'
  )
  globalThis.bridge.openWordsFile = () => Promise.resolve(null)
  const before = sent('restore-from-file').length
  button('Open a saved file…').click()
  await app.settle(20)
  t.is(sent('restore-from-file').length, before, 'a cancelled dialog asks nothing')
})
