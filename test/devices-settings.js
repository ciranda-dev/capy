// Settings → Devices, the Add-a-device dialog and the cards that ask in the room list: what each
// says from the worker's lists, only what is truly known, and what each control sends. The whole
// renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const PHONE = 'c'.repeat(64)
const OLD = 'd'.repeat(64)
const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()
// each device by its type and the code from its writer key, or the name you gave it
const DESK = 'Mac · ybndrf'
const PHONE_NAME = 'Lia’s Phone · kmcpqx' // a name you gave it, with its code
const OLD_NAME = 'Windows · ot1uwi'

function devicesList() {
  return [
    // this device keeps the words, and came in first
    {
      key: ME,
      name: DESK,
      platform: 'darwin',
      code: 'ybndrf',
      nickname: '',
      at: NOW - 30 * DAY,
      seen: NOW,
      opened: true,
      me: true,
      words: true,
      linked: false,
      by: null,
      current: true,
      since: NOW - 30 * DAY
    },
    // a phone it linked
    {
      key: PHONE,
      name: PHONE_NAME,
      platform: 'ios',
      code: 'kmcpqx',
      nickname: 'Lia’s Phone',
      at: NOW - 2 * DAY,
      seen: NOW - 10 * 60 * 1000,
      opened: true,
      me: false,
      words: false,
      linked: true,
      by: DESK,
      byLabel: { platform: 'darwin', code: 'ybndrf', nickname: '' },
      current: true,
      since: NOW - 2 * DAY
    },
    // an older device: it has the words by construction
    {
      key: OLD,
      name: OLD_NAME, // its entry still holds the name an older app gave it: never sent
      platform: 'win32',
      code: 'ot1uwi',
      nickname: '',
      at: NOW - 20 * DAY,
      seen: NOW - 3 * DAY,
      opened: true,
      me: false,
      words: true,
      linked: false,
      by: null,
      current: false,
      since: null
    }
  ]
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

test('should say what is known of each device, and nothing else', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const facts = await app.load('js/views/settings/device-facts.js')
  const [desk, phone, old] = devicesList()
  t.is(
    facts.lineOf(desk, NOW, 'en'),
    'macOS · Added ' + facts.dateOf(desk.at, 'en') + ' · Open now'
  )
  t.is(
    facts.lineOf(phone, NOW, 'en'),
    'iOS · Added ' + facts.dateOf(phone.at, 'en') + ' from ' + DESK + ' · Open in the last hour'
  )
  t.is(
    facts.lineOf(old, NOW, 'en'),
    'Windows · Added ' + facts.dateOf(old.at, 'en') + ' · Last open 3 days ago'
  )
  t.is(facts.openText({ opened: false, me: false }), '', 'not opened yet: its pill says so')
  t.is(facts.iconOf('android'), 'smartphone')
  t.is(facts.iconOf('linux'), 'laptop')
  t.is(facts.platformName('plan9'), 'plan9', 'an unknown system by its own name')
  t.is(facts.platformName(''), '')
  t.is(facts.dateOf('nope'), '—')
  t.alike(
    facts.ordered([old, phone, desk]).map((d) => d.name),
    [DESK, OLD_NAME, PHONE_NAME],
    'this device first, then oldest first'
  )
  t.is(facts.addStateOf([desk, phone]), 'words')
  t.is(
    facts.addStateOf([
      { ...phone, me: true },
      { ...desk, me: false }
    ]),
    'linked'
  )
  t.is(facts.addStateOf([{ ...phone, me: true }]), 'none')
  // Remove: a current device erases itself, an older one forgets the words; words mean a tick
  const linked = facts.removeTextOf(phone)
  t.ok(linked.body.startsWith(PHONE_NAME + ' is signed out of your account.'))
  t.is(linked.check, null)
  const older = facts.removeTextOf(old)
  t.ok(older.body.startsWith(OLD_NAME + ' stops writing to your account'))
  t.ok(older.warning.startsWith(OLD_NAME + ' keeps your 24 words.'))
  t.is(older.check, 'I have my 24 words on paper')
  t.ok(facts.REMOVE_FOOT().startsWith('A room’s key can’t be changed'))
  // The notices: another words device that signed in after this one, until dismissed
  const recovered = { ...old, current: true, since: NOW - DAY }
  t.alike(facts.signInsOf([desk, phone, recovered]), [recovered])
  t.alike(facts.signInsOf([desk, recovered], { [OLD + ':' + recovered.since]: 1 }), [])
  t.alike(facts.signInsOf([desk, old]), [], 'a 1.0.11 device says nothing of when')
  t.is(facts.twoWordsOf([desk, old]).key, OLD, 'the words on two devices')
  t.is(facts.twoWordsOf([desk, old], { [OLD]: 1 }), null)
  t.is(facts.twoWordsOf([{ ...phone, me: true }, desk]), null, 'only a words device is asked')
  t.alike(
    ['open', 'taken', 'asked', 'accepting', 'adding', 'added', undefined].map(facts.phaseOf),
    ['live', 'live', 'asked', 'busy', 'busy', 'added', 'none']
  )
})

test(
  'should list the devices and remove one with the true sentence',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app)
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'devices' })
    await app.settle(50)
    t.ok(sentOf(app, 'get-devices').length > 0, 'it asks for the list')
    app.frame({ type: 'devices', devices: devicesList() })
    await app.settle(20)
    const pane = document.querySelector('.set-hero__lede').closest('.set-panel') || document.body
    t.is(document.querySelector('.set-hero__lede').textContent, 'Your account on 3 devices.')
    const names = [...document.querySelectorAll('.set-item__name .dev-name')].map(
      (n) => n.textContent
    )
    t.alike(names.slice(0, 3), [DESK, OLD_NAME, PHONE_NAME])
    const text = pane.textContent
    t.absent(/online/i.test(text), 'never “online”')
    t.absent(text.includes('#'), 'no #tags')
    t.ok(text.includes('Keeps your 24 words'))
    t.ok(text.includes('Your 24 words are on 2 devices. Keep them on one?'), 'the one-time card')
    const add = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Add a device'
    )
    t.absent(add.disabled, 'the words device adds devices')

    // Every row renames; the others remove (never this device)
    const buttons = [...document.querySelectorAll('.set-item__actions button')]
    const kinds = buttons.slice(0, 5).map((b) => (b.textContent === 'Rename' ? 'Rename' : 'Remove'))
    t.alike(kinds, ['Rename', 'Rename', 'Remove', 'Rename', 'Remove'])
    // Remove the old laptop: its words mean a tick before Remove device
    const removes = buttons.filter((b) => b.textContent.includes('Remove'))
    removes[0].click()
    await app.settle(10)
    const dialog = document.querySelector('dialog.set-modal')
    t.ok(dialog.textContent.includes('It still knows your words until then.'))
    t.ok(dialog.querySelector('.set-modal__foot').textContent.startsWith('A room’s key'))
    const confirm = dialog.querySelector('.btn--danger')
    t.ok(confirm.disabled, 'off until the tick')
    const box = dialog.querySelector('.set-modal__check input')
    box.checked = true
    box.dispatchEvent(new Event('change'))
    t.absent(confirm.disabled)
    confirm.click()
    await app.settle(10)
    t.alike(sentOf(app, 'remove-device').pop(), { type: 'remove-device', key: OLD })
    t.ok(removes[0].textContent.includes('Removing…'), 'it says so, at the same width')

    // On a linked device: Add a device is off, and says where devices are added from
    app.frame({
      type: 'devices',
      devices: devicesList().map((d) => ({ ...d, me: d.key === PHONE }))
    })
    await app.settle(20)
    const off = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Add a device'
    )
    t.ok(off.disabled)
    t.is(
      document.getElementById(off.getAttribute('aria-describedby')).textContent,
      'New devices are added from ' + DESK + ', the device that keeps your 24 words.'
    )
  }
)

test(
  'should call each device by its type and code, or the name you gave it',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const label = await app.load('js/device-label.js')
    t.alike(
      ['darwin', 'win32', 'linux', 'ios', 'iossimulator', 'android', '', 'plan9'].map(
        label.typeName
      ),
      ['Mac', 'Windows', 'Linux', 'iPhone', 'iPhone', 'Android', 'Device', 'Device']
    )
    t.is(label.deviceLabel({ platform: 'darwin', code: 'ybndrf' }), 'Mac · ybndrf')
    t.is(
      label.deviceLabel({ platform: 'ios', code: 'kmcpqx', nickname: ' Work ' }),
      'Work · kmcpqx'
    )
    t.is(
      label.deviceLabel({ name: 'Mac · ybndrf', code: 'NOPE!!' }),
      'Mac · ybndrf',
      'no code: as said'
    )
    t.is(label.deviceLabel({ name: '' }), 'Unnamed device')
    t.is(label.deviceLabel(null), 'Unnamed device')
    t.alike(label.labelPartsOf({ platform: 'ios', code: 'kmcpqx', nickname: 'A' }), {
      platform: 'ios',
      code: 'kmcpqx',
      nickname: 'A'
    })
    t.is(label.labelPartsOf({ code: 'x' }), null)
    t.is(label.labelPartsOf('Mac'), null)
    // What the list reads: the label from its parts, never the name an entry held
    const { cleanDevice } = await app.load('js/views/settings/device-list.js')
    const read = cleanDevice({ key: OLD, name: 'Lias PC', platform: 'win32', code: 'ot1uwi' })
    t.alike([read.name, read.code, read.nickname], [OLD_NAME, 'ot1uwi', ''])
    t.is(cleanDevice({ ...devicesList()[1], by: 'Desk' }).by, DESK, 'who added it, by its label')
  }
)

test('should give a device a name of its own, and take it off', { skip: isBare }, async (t) => {
  const app = await booted(t)
  await signIn(app)
  const events = await app.load('js/events.js')
  events.emit('open-settings', { tab: 'devices' })
  await app.settle(50)
  app.frame({ type: 'devices', devices: devicesList() })
  await app.settle(20)
  const renames = () =>
    [...document.querySelectorAll('.set-item__actions button')].filter(
      (b) => b.textContent === 'Rename'
    )
  const open = async (at) => {
    renames()[at].click()
    await app.settle(10)
    return document.querySelector('dialog.dev-rename')
  }
  const type = (input, value) => {
    input.value = value
    input.dispatchEvent(new Event('input'))
  }
  const dialog = await open(2) // the phone's (this device, the old laptop, the phone)
  t.ok(dialog && dialog.open, 'a dialog')
  t.is(dialog.querySelector('.set-modal__title').textContent, 'Rename this device')
  const input = dialog.querySelector('input')
  const shows = () => dialog.querySelector('#dev-rename-shows').textContent
  const save = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Save')
  t.is(input.value, 'Lia’s Phone', 'the name it has')
  t.is(input.placeholder, 'iPhone', 'its type, for when it has none')
  t.ok(save.disabled, 'nothing to save yet')
  t.is(shows(), 'Shows as ' + PHONE_NAME)
  type(input, '  Work phone ')
  t.absent(save.disabled)
  t.is(shows(), 'Shows as Work phone · kmcpqx')
  type(input, 'x'.repeat(41))
  t.ok(save.disabled, 'over its 40 characters: not until it fits')
  type(input, '  Work phone ')
  dialog.querySelector('form').dispatchEvent(new Event('submit'))
  await app.settle(10)
  t.alike(sentOf(app, 'rename-device').pop(), {
    type: 'rename-device',
    key: PHONE,
    name: 'Work phone'
  })
  t.absent(document.querySelector('dialog.dev-rename'), 'it closes')

  // Empty: back to its type, with its code
  const again = await open(2)
  type(again.querySelector('input'), '')
  t.is(again.querySelector('#dev-rename-shows').textContent, 'Shows as iPhone · kmcpqx')
  again.querySelector('form').dispatchEvent(new Event('submit'))
  await app.settle(10)
  t.alike(sentOf(app, 'rename-device').pop(), { type: 'rename-device', key: PHONE, name: '' })

  // This device is named the same way; Cancel sends nothing
  const mine = await open(0)
  type(mine.querySelector('input'), 'Desk')
  ;[...mine.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click()
  await app.settle(10)
  t.is(sentOf(app, 'rename-device').length, 2)

  // The list follows the worker's
  app.frame({
    type: 'devices',
    devices: devicesList().map((d) =>
      d.key === PHONE ? { ...d, nickname: 'Work phone', name: 'Work phone · kmcpqx' } : d
    )
  })
  await app.settle(20)
  const names = [...document.querySelectorAll('.set-item__name .dev-name')].map(
    (n) => n.textContent
  )
  t.ok(names.includes('Work phone · kmcpqx'))
})

test('should make a link, ask before adding, and never twice', { skip: isBare }, async (t) => {
  const app = await booted(t)
  await signIn(app)
  const shared = []
  globalThis.bridge.shareLink = (text, at) => {
    shared.push({ text, at })
    return Promise.resolve(true)
  }
  const link = await app.load('js/views/settings/device-link.js')
  link.openDeviceLink()
  await app.settle(10)
  t.is(sentOf(app, 'device-link-start').length, 1, 'a new link')
  app.frame({
    type: 'device-link',
    link: 'capy://device/' + 'y'.repeat(112),
    expires: Date.now() + 10 * 60 * 1000,
    size: 25,
    rows: Array(25).fill('1'.repeat(25))
  })
  app.frame({ type: 'device-link-state', state: 'open', expires: Date.now() + 600000 })
  await app.settle(10)
  const dialog = document.querySelector('dialog.dlink')
  t.ok(dialog.open)
  t.ok(dialog.querySelector('svg[aria-label="QR code of the device link"]'), 'the code, drawn here')
  t.ok(/Works once, for \d+:\d\d more\./.test(dialog.querySelector('.dlink__foot').textContent))
  t.ok(dialog.querySelector('.dlink__foot').textContent.includes('Closing this ends it'))
  t.absent(dialog.querySelector('.pin'), 'no lock is asked first')
  // Copy link and Share side by side, the same size; no Cancel link
  const row = dialog.querySelector('.actions')
  t.alike(
    [...row.querySelectorAll('button')].map((b) => b.textContent),
    ['Copy link', 'Share'],
    'Copy and Share, nothing else'
  )
  t.ok(row.className.includes('actions--fill'), 'one row, each its half')
  row.querySelectorAll('button')[1].click()
  await app.settle(10)
  t.is(shared.length, 1, 'Share opens the system’s sheet')
  t.is(shared[0].text, 'capy://device/' + 'y'.repeat(112), 'with the link, nothing else')

  // A device asks: the dialog asks, Decline first; the room list shows no card meanwhile. It is its
  // type: a name a request gives is never shown, and it has no code before it's in
  app.frame({
    type: 'device-link-state',
    state: 'asked',
    expires: Date.now() + 500000,
    name: 'Lias-iPhone',
    platform: 'ios',
    code: ''
  })
  await app.settle(10)
  t.is(dialog.querySelector('.set-modal__title').textContent, 'Add this device?')
  const says = dialog.querySelector('.dlink__says')
  t.is(says.querySelector('.dlink__says-name').textContent, 'iPhone')
  t.is(says.querySelector('.dlink__says-kind').textContent, 'iOS')
  t.absent(says.textContent.includes('Lias'), 'never the name it gave')
  t.absent(document.querySelector('.ask-cards .ask-card'), 'never twice')
  // Closing the dialog keeps the link: the question moves to the room list
  dialog.querySelector('.set-modal__close').click()
  await app.settle(10)
  t.is(sentOf(app, 'device-link-cancel').length, 0, 'the link lives on')
  const card = document.querySelector('.ask-cards .ask-card')
  t.ok(card, 'the card at the top of the room list')
  t.ok(card.textContent.includes('Says it is'))
  const [decline, accept] = card.querySelectorAll('button')
  t.is(decline.textContent, 'Decline', 'Decline first')
  accept.click()
  await app.settle(10)
  t.alike(sentOf(app, 'device-link-answer').pop(), { type: 'device-link-answer', accept: true })
  // the card says each step after Accept too, and what to try when it lasts
  const cardText = () => document.querySelector('.ask-cards').textContent
  const ios = { expires: Date.now() + 400000, name: 'iPhone', platform: 'ios', code: '' }
  app.frame({ type: 'device-link-state', state: 'accepting', ...ios })
  await app.settle(10)
  t.ok(cardText().includes('Waiting for iPhone to answer…'))
  app.frame({ type: 'device-link-state', state: 'accepting', slow: true, ...ios })
  await app.settle(10)
  t.ok(cardText().includes('iPhone hasn’t answered yet.'))
  t.ok(cardText().includes('Make a new link'))
  app.frame({ type: 'device-link-state', state: 'adding', ...ios })
  await app.settle(10)
  t.ok(cardText().includes('Adding it to your account…'))
  app.frame({
    type: 'device-link-state',
    state: 'added',
    expires: Date.now(),
    name: 'iPhone',
    platform: 'ios',
    code: 'kmcpqx'
  })
  await app.settle(10)
  t.ok(
    document.querySelector('.ask-cards').textContent.includes('iPhone · kmcpqx is added.'),
    'once added, by its label: the list shows the same'
  )
  const dismiss = document.querySelector('.ask-cards button')
  dismiss.click()
  await app.settle(10)
  t.absent(document.querySelector('.ask-cards .ask-card'))

  // each step in the dialog, as the worker's link takes it
  link.openDeviceLink({ fresh: true })
  await app.settle(10)
  const steps = document.querySelector('dialog.dlink')
  const stageText = () => steps.querySelector('.dlink__stage').textContent
  const asking = { expires: Date.now() + 500000, name: 'iPhone', platform: 'ios', code: '' }
  app.frame({ type: 'device-link-state', state: 'taken', ...asking })
  await app.settle(10)
  t.ok(stageText().includes('A device took the link and is connecting…'), 'found: connecting')
  t.ok(steps.querySelector('.dlink__stage .ob-seek'), 'live')
  t.ok(
    [...steps.querySelectorAll('.actions button')].every((b) => b.disabled),
    'Copy and Share off: the link is taken'
  )
  app.frame({ type: 'device-link-state', state: 'taken', slow: true, ...asking })
  await app.settle(10)
  t.ok(stageText().includes('It hasn’t reached this computer yet.'), 'slow: said')
  t.ok(stageText().includes('press Try again there'), 'with what to try')
  app.frame({ type: 'device-link-state', state: 'asked', ...asking })
  await app.settle(10)
  t.is(steps.querySelector('.set-modal__title').textContent, 'Add this device?')
  const acceptButton = [...steps.querySelectorAll('button')].find((b) =>
    b.textContent.includes('Accept')
  )
  acceptButton.click()
  await app.settle(10)
  app.frame({ type: 'device-link-state', state: 'accepting', ...asking })
  await app.settle(10)
  t.is(steps.querySelector('.set-modal__title').textContent, 'Adding iPhone')
  t.ok(stageText().includes('Waiting for iPhone to answer…'), 'accepted: waiting for it')
  app.frame({ type: 'device-link-state', state: 'accepting', slow: true, ...asking })
  await app.settle(10)
  t.ok(stageText().includes('iPhone hasn’t answered yet.'), 'slow: said')
  t.ok(
    [...steps.querySelectorAll('.actions button')].some((b) => b.textContent === 'Make a new link'),
    'and a new link offered'
  )
  app.frame({ type: 'device-link-state', state: 'adding', ...asking })
  await app.settle(10)
  t.ok(stageText().includes('Adding it to your account…'), 'adding it')
  t.is(sentOf(app, 'device-link-cancel').length, 0, 'nothing ended')

  // Two devices on one link: refused, said so, and a new link offered
  app.frame({ type: 'device-link-state', state: 'two', expires: Date.now() + 1000 })
  await app.settle(10)
  const now = document.querySelector('dialog.dlink')
  t.ok(now.textContent.includes('Two devices tried to use this link. Make a new one.'))
  const again = [...now.querySelectorAll('button')].find((b) => b.textContent === 'Make a new link')
  again.click()
  await app.settle(10)
  t.is(sentOf(app, 'device-link-start').length, 3, 'a new one each time it is asked')
  t.absent(
    [...now.querySelectorAll('button')].find((b) => b.textContent === 'Cancel link'),
    'no Cancel link (1.0.15)'
  )
  // Leaving the dialog ends a link nobody used yet, and the next one is new
  now.querySelector('.set-modal__close').click()
  await app.settle(10)
  t.is(sentOf(app, 'device-link-cancel').length, 1, 'closing it ends the unused link')
  // Where the system has no share sheet (Windows, Linux): Copy alone
  globalThis.bridge.platform = 'win32' // (each boot makes its own bridge)
  link.openDeviceLink()
  await app.settle(10)
  t.is(sentOf(app, 'device-link-start').length, 4, 'a new link, not the one that ended')
  const plain = document.querySelector('dialog.dlink')
  t.alike(
    [...plain.querySelectorAll('.actions button')].map((b) => b.textContent),
    ['Copy link'],
    'Copy alone'
  )
  t.absent(plain.querySelector('.actions').className.includes('actions--fill'))
  plain.querySelector('.set-modal__close').click()
  await app.settle(10)
  t.is(sentOf(app, 'device-link-cancel').length, 2)
})

test(
  'should ask to approve another device’s PIN reset, with no lock first',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app)
    const nonce = 'e'.repeat(64)
    app.frame({
      type: 'pin-resets',
      asks: [
        {
          nonce,
          device: PHONE,
          name: PHONE_NAME,
          platform: 'ios',
          code: 'kmcpqx',
          nickname: 'Lia’s Phone',
          at: Date.now() - 5000,
          expires: Date.now() + 590000
        }
      ]
    })
    await app.settle(10)
    const card = document.querySelector('.ask-cards .ask-card')
    t.ok(card.textContent.includes('Reset the PIN on ' + PHONE_NAME + '?'))
    t.ok(card.textContent.includes('Accept only if that someone is you.'))
    card.querySelectorAll('button')[1].click()
    await app.settle(10)
    t.alike(sentOf(app, 'pin-reset-approve').pop(), { type: 'pin-reset-approve', nonce })
    app.frame({ type: 'pin-reset-approved', nonce })
    await app.settle(10)
    t.ok(
      document
        .querySelector('.ask-cards')
        .textContent.includes(PHONE_NAME + ' can choose a new PIN.')
    )
    // Decline only puts it away, here
    const other = 'f'.repeat(64)
    app.frame({
      type: 'pin-resets',
      asks: [
        {
          nonce: other,
          device: PHONE,
          name: PHONE_NAME,
          at: Date.now(),
          expires: Date.now() + 600000
        }
      ]
    })
    await app.settle(10)
    const asking = [...document.querySelectorAll('.ask-cards .ask-card')].pop()
    asking.querySelectorAll('button')[0].click()
    await app.settle(10)
    t.is(sentOf(app, 'pin-reset-approve').length, 1, 'nothing sent for a decline')
  }
)

test(
  'should say where the words are on a linked device, and forget them on a words one',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    await signIn(app, false)
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'recovery' })
    await app.settle(50)
    app.frame({
      type: 'devices',
      devices: devicesList().map((d) => ({ ...d, me: d.key === PHONE }))
    })
    await app.settle(20)
    const text = document.querySelector('.words-linked').textContent
    t.ok(
      text.includes(
        'Your 24 words aren’t on this device. They’re on ' + DESK + ' and on your paper.'
      )
    )
    t.ok(text.includes('This device was linked from ' + DESK + ' on'))
    t.ok(document.querySelector('.words').closest('.set-card').hidden, 'nothing shows the words')
    t.is(sentOf(app, 'get-words').length, 0, 'never asked for')

    // A words device: the row that forgets them, with its confirm
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
    })
    app.frame({ type: 'devices', devices: devicesList() })
    await app.settle(20)
    const forget = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Forget the words here'
    )
    t.ok(forget && !forget.closest('[hidden]'))
    forget.click()
    await app.settle(10)
    const dialog = document.querySelector('dialog.set-modal')
    t.ok(dialog.textContent.includes('Forget the words on this device?'))
    t.absent(
      dialog.querySelector('.set-modal__check input'),
      'the old laptop keeps them too: no tick'
    )
    dialog.querySelector('.btn--danger').click()
    await app.settle(10)
    t.is(sentOf(app, 'forget-words-here').length, 1)
  }
)

test('should log a linked device out for good, and say so', { skip: isBare }, async (t) => {
  const app = await booted(t)
  await signIn(app, false)
  app.frame({ type: 'devices', devices: devicesList().map((d) => ({ ...d, me: d.key === PHONE })) })
  await app.settle(20)
  const { confirmLogout } = await app.load('js/views/settings/logout.js')
  confirmLogout()
  await app.settle(10)
  const dialog = document.querySelector('dialog.set-modal')
  t.ok(dialog.textContent.includes('This device leaves your account and erases what it kept.'))
  t.ok(dialog.textContent.includes('link it from ' + DESK))
  t.absent(dialog.querySelector('.set-modal__check input'), 'no words to have written down')
  dialog.querySelector('.btn--danger').click()
  await app.settle(10)
  t.alike(sentOf(app, 'logout').pop(), { type: 'logout', erase: true })
})

test(
  'should ask Touch ID for the recovery words only on Reveal, the PIN only on request',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const bridge = globalThis.bridge
    let asked = 0
    bridge.canPromptTouchID = () => Promise.resolve(true)
    bridge.promptTouchID = () => {
      asked++
      return Promise.resolve(false)
    }
    bridge.pinStatus = () => Promise.resolve({ set: true, waitMs: 0, left: 5 })
    await signIn(app)
    const events = await app.load('js/events.js')
    asked = 0 // the lock's own ask when Capy opens isn't this page's
    events.emit('open-settings', { tab: 'recovery' })
    await app.settle(50)
    t.is(asked, 0, 'opening the page asks nothing by itself')
    const gate = document.querySelector('.words-gate')
    t.ok(gate, 'the Touch ID gate')
    t.absent(gate.querySelector('.pin'), 'no PIN cells beside it')
    const reveal = [...gate.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Reveal with Touch ID')
    )
    reveal.click()
    await app.settle(20)
    t.is(asked, 1, 'Reveal with Touch ID opens the system’s sheet')
    t.ok(gate.textContent.includes('Cancelled or not recognised.'))
    const usePin = [...gate.querySelectorAll('button')].find(
      (b) => b.textContent === 'Use PIN instead'
    )
    usePin.click()
    await app.settle(10)
    const now = document.querySelector('.words-gate')
    t.ok(now.querySelector('.pin'), 'the PIN, once picked')
    t.absent(now.textContent.includes('Use Touch ID'), 'and no “Use Touch ID” beside the cells')
  }
)
