// A person's card, opened from a room's member list: what it shows for each state the worker's
// lists give (roles, posting, removed) and what each control sends, and that it builds no #tag,
// safety code or blocking (no screen has them). The whole renderer, booted on the fake DOM
// (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const DESIGN = 'f'.repeat(64)
const OPS = 'd'.repeat(64)
const HIRING = 'c'.repeat(64)
const SAFETY = '68728 61743 48020 54185 84160 94924'

test('should show a person’s card and send what its controls do', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  // the app's own console lines stay out of the test's output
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
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === type)
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
  const me = { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true, role: 'owner' }
  // as the worker's members list gives someone else: their safety code and trust come with it,
  // and the card shows none of them
  const rory = {
    key: BO,
    name: 'Rory',
    tag: 'bbbb',
    look: 0,
    online: true,
    presence: 'active',
    role: null,
    grants: ['admin', 'moderator'],
    runs: true,
    safety: SAFETY,
    verified: true,
    blocked: false
  }
  const members = (bo) => app.frame({ type: 'members', roomId: ROOM, members: [me, bo] })
  const contacts = (fields = {}) =>
    app.frame({
      type: 'contacts',
      contacts: [
        {
          key: BO,
          tag: 'bbbb',
          name: 'Rory',
          look: 0,
          safety: SAFETY,
          verified: true,
          blocked: false,
          rooms: [
            { id: ROOM, name: 'Room' },
            { id: DESIGN, name: 'Design' },
            { id: OPS, name: 'Ops' }
          ],
          ...fields
        }
      ]
    })
  members(rory)
  await app.settle(20)

  const trust = await app.load('js/ui/trust.js')
  trust.showPerson(rory, { roomId: ROOM, roomName: 'Room' })
  await app.settle(20)
  const card = () => [...document.querySelectorAll('dialog.trust-modal--person')].at(-1)
  const $ = (selector) => card().querySelector(selector)
  const texts = (selector) =>
    [...card().querySelectorAll(selector)].map((node) => node.textContent.trim())
  const rowsOf = () =>
    [...card().querySelectorAll('.trust-person__row')].map((node) => node.dataset.row)
  const row = (kind) => $(`.trust-person__row--${kind}`)
  const title = (kind) => row(kind)?.querySelector('.trust-person__title').textContent
  const actions = (kind) =>
    [...(row(kind)?.querySelectorAll('.trust-person__actions button') || [])].map((b) =>
      b.textContent.trim()
    )
  const foot = () => texts('.trust-person__foot button')
  const chips = () => texts('.trust-person__name .member__you')
  const press = (node) => {
    t.ok(node, 'there to press')
    node.click()
  }
  // none of it is built: no #tag, no copy, no safety code, no Verify, no Block
  const nothingOfTrust = (when) => {
    const text = card().textContent
    t.absent(
      $('.copy-btn') ||
        $('.mono') ||
        $('.trust-verify') ||
        $('.trust-block') ||
        $('.trust-code') ||
        $('.member__verified') ||
        text.includes('#bbbb') ||
        text.includes(SAFETY.slice(0, 5)) ||
        /verif|block|safety/i.test(text.replace(/blocked/, '')),
      `no #tag, safety code, Verify or Block (${when})`
    )
  }

  // Who: the name once, no chips for a plain member, the word for how they are
  t.ok(card().open, 'the card opens')
  t.is(document.activeElement, $('.trust-person__name'), 'the focus starts on the name')
  t.is($('.trust-person__who').textContent, 'Rory')
  t.alike(chips(), [], 'a member has no chip, and no verified one')
  t.is($('.trust-person__meta').textContent, 'Online', 'online says so, and nothing else')
  t.absent($('.trust-person__also'), 'no other rooms said before the contacts come')
  nothingOfTrust('a member')

  // The rows as the owner sees a member: role with two changes (a menu), posting, and Report
  // (anyone's card has it, test/report-abuse.js)
  t.alike(rowsOf(), ['role', 'post', 'report'])
  t.is(title('report'), 'Report Rory')
  t.alike(actions('report'), ['Report'])
  t.is(title('role'), 'Member')
  t.is(
    row('role').querySelector('.trust-person__sub').textContent,
    'Reads and posts like everyone here.'
  )
  t.alike(actions('role'), ['Change role'], 'two changes are one Change role button')
  t.is(title('post'), 'Can post')
  t.alike(actions('post'), ['Mute'])
  t.alike(foot(), ['Remove from room', 'Close'], 'Remove apart, then Close')

  // The contacts: the other rooms you share, not this one
  contacts()
  await app.settle(20)
  t.is($('.trust-person__also').textContent, 'Also with you in Design and Ops')
  nothingOfTrust('with the contacts')

  // Change role: a menu of the verbs, the arrows move, Escape closes it alone
  const change = $('.trust-person__change')
  t.is(change.getAttribute('aria-expanded'), 'false')
  press(change)
  t.is(change.getAttribute('aria-expanded'), 'true')
  t.alike(texts('.trust-person__menu .menu__item'), ['Make admin', 'Make moderator'])
  t.is(document.activeElement.textContent, 'Make admin', 'the focus goes to the first verb')
  // a key press as the menu hears it (the fake DOM doesn't bubble: it goes to the menu itself)
  const key = (name) => {
    const event = {
      type: 'keydown',
      key: name,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true
      },
      stopPropagation() {}
    }
    $('.trust-person__menu').dispatchEvent(event)
    return event
  }
  key('ArrowDown')
  t.is(document.activeElement.textContent, 'Make moderator')
  key('ArrowDown')
  t.is(document.activeElement.textContent, 'Make admin', 'and wrap around')
  key('End')
  t.is(document.activeElement.textContent, 'Make moderator', 'End goes to the last')
  const escape = key('Escape')
  t.ok(escape.defaultPrevented, 'Escape is the menu’s, not the card’s')
  t.absent($('.trust-person__menu'), 'the menu closed')
  t.ok(card().open, 'the card stays')
  t.is(document.activeElement, change, 'the focus is back on Change role')
  press(change)
  press([...card().querySelectorAll('.trust-person__menu .menu__item')][1])
  t.alike(
    sent('set-role').map(({ roomId, key, role }) => ({ roomId, key, role })),
    [{ roomId: ROOM, key: BO, role: 'moderator' }]
  )
  t.ok($('.trust-person__change').disabled, 'it waits for the list')

  // The list says moderator: the chip, the row's title and line, the menu's other verbs
  members({ ...rory, role: 'moderator', grants: ['admin', 'member'] })
  await app.settle(20)
  t.alike(chips(), ['moderator'])
  t.is(title('role'), 'Moderator')
  t.is(row('role').querySelector('.trust-person__sub').textContent, 'Can delete anyone’s messages.')
  t.is(card().querySelector('[role=status]').textContent, 'Moderator', 'the change is said')
  t.absent($('.trust-person__change').disabled)
  press($('.trust-person__change'))
  t.alike(texts('.trust-person__menu .menu__item'), ['Make admin', 'Remove role'])
  press($('.trust-person__change'))
  t.absent($('.trust-person__menu'), 'its button closes it again')

  // One change you may make is its verb (an admin over a member)
  members({ ...rory, grants: ['moderator'] })
  await app.settle(20)
  t.alike(actions('role'), ['Make moderator'], 'one change is its verb')
  press(row('role').querySelector('button'))
  t.is(sent('set-role').at(-1).role, 'moderator')

  // Mute asks first (it deletes all they wrote in the room, for everyone), Cancel focused
  // and sending nothing; then the posting row says Muted with Unmute, the chip says muted; a
  // refusal gives it back
  members(rory)
  await app.settle(20)
  const confirm = () => [...document.querySelectorAll('dialog.trust-modal--confirm')].at(-1)
  press(row('post').querySelector('button'))
  t.is(
    confirm().querySelector('.set-modal__title').textContent,
    'Mute Rory and delete all their messages in this room for everyone?'
  )
  t.alike(
    [...confirm().querySelectorAll('.set-modal__sub')].map((line) => line.textContent),
    ['This can’t be undone.', 'People who already saved a copy outside Capy keep it.']
  )
  const answers = [...confirm().querySelectorAll('.trust-modal__actions button')]
  t.alike(
    answers.map((answer) => [answer.textContent, answer.className]),
    [
      ['Cancel', 'btn btn--quiet'],
      ['Mute and delete', 'btn btn--danger trust-confirm__mute']
    ],
    'Cancel quiet first, the act in danger last'
  )
  t.is(document.activeElement, answers[0], 'the focus is on Cancel')
  press(answers[0])
  t.absent(confirm()?.open, 'Cancel closes it')
  t.is(sent('set-muted').length, 0, 'and sends nothing')
  t.absent(row('post').querySelector('button').disabled)
  press(row('post').querySelector('button'))
  press(confirm().querySelector('.trust-confirm__mute'))
  t.alike(
    sent('set-muted').map(({ roomId, key, muted }) => ({ roomId, key, muted })),
    [{ roomId: ROOM, key: BO, muted: true }]
  )
  t.ok(row('post').querySelector('button').disabled)
  members({ ...rory, muted: true })
  await app.settle(20)
  t.is(title('post'), 'Muted')
  t.alike(actions('post'), ['Unmute'])
  t.alike(chips(), ['muted'])
  t.is(card().querySelector('[role=status]').textContent, 'Muted', 'the change is said')
  press(row('post').querySelector('button'))
  t.is(sent('set-muted').at(-1).muted, false)
  app.frame({ type: 'error', request: 'set-muted', roomId: ROOM, message: 'No' })
  await app.settle(20)
  t.absent(row('post').querySelector('button').disabled, 'refused: try again')

  // Someone who doesn't run the room sees the state without the button
  members({ ...rory, muted: true, runs: false, grants: [] })
  await app.settle(20)
  t.alike(actions('role'), [], 'no role change')
  t.is(title('post'), 'Muted', 'muted is worth knowing')
  t.alike(actions('post'), [])
  t.alike(foot(), ['Close'], 'Close alone')
  members({ ...rory, runs: false, grants: [] })
  await app.settle(20)
  t.alike(rowsOf(), ['role', 'report'], 'can post goes without saying')

  // Remove from room asks first
  members(rory)
  await app.settle(20)
  press([...card().querySelectorAll('.trust-person__foot button')][0])
  t.is(confirm().querySelector('.set-modal__title').textContent, 'Remove Rory from Room?')
  t.is(sent('set-banned').length, 0, 'nothing yet')
  press(confirm().querySelector('.trust-confirm__remove'))
  t.alike(
    sent('set-banned').map(({ roomId, key, banned }) => ({ roomId, key, banned })),
    [{ roomId: ROOM, key: BO, banned: true }]
  )

  // Removed: one red row with Let back in, no role, no Remove
  members({ ...rory, banned: true, grants: [] })
  await app.settle(20)
  t.alike(rowsOf(), ['removed'])
  t.is(title('removed'), 'Removed from this room')
  t.is(row('removed').querySelector('.set-tile').dataset.tone, 'danger')
  t.alike(actions('removed'), ['Let back in'])
  t.alike(chips(), ['removed'])
  t.alike(foot(), ['Close'])
  press(row('removed').querySelector('button'))
  t.is(sent('set-banned').at(-1).banned, false)
  members({ ...rory, banned: true, grants: [], runs: false })
  await app.settle(20)
  t.alike(actions('removed'), [], 'the state without the button for someone who doesn’t run it')

  // Blocked by an older app (the block holds): the member list's chip, and still no Block or
  // Unblock
  contacts({ blocked: true })
  members({ ...rory, banned: true, blocked: true, grants: [] })
  await app.settle(20)
  t.alike(chips(), ['blocked'])
  t.alike(rowsOf(), ['removed'])
  nothingOfTrust('blocked')
  t.is(sent('set-contact').length, 0, 'the card sends no set-contact')

  // Away, busy, offline with a status of their own; three other rooms
  contacts({
    rooms: [
      { id: ROOM, name: 'Room' },
      { id: DESIGN, name: 'Design' },
      { id: OPS, name: 'Ops' },
      { id: HIRING, name: 'Hiring' }
    ]
  })
  members({ ...rory, online: false, presence: null, status: 'Back on Monday' })
  await app.settle(20)
  t.is(
    $('.trust-person__presence').textContent,
    'Not connected to you',
    'never "Offline": this device only knows who is connected to it'
  )
  t.is($('.trust-person__status').textContent, 'Back on Monday')
  t.is($('.trust-person__also').textContent, 'Also with you in Design, Ops and 1 more')
  members({ ...rory, presence: 'busy' })
  await app.settle(20)
  t.is($('.trust-person__presence').textContent, 'Busy')
  t.ok($('.avatar__online--busy'), 'the dot says it too')

  // The owner's card: the key tile, the owner chip, nothing to change
  members({ ...rory, role: 'owner', owner: true, grants: [], runs: false })
  await app.settle(20)
  t.is(title('role'), 'Owner')
  t.alike(chips(), ['owner'])
  t.is(
    row('role').querySelector('.trust-person__sub').textContent,
    'Made this room and runs it. Names admins and moderators.'
  )
  nothingOfTrust('the owner')

  // Close
  press([...card().querySelectorAll('.trust-person__foot button')].at(-1))
  t.absent(card().open, 'Close closes it')

  // with the privacy screen on, the card opens with the focus on Close: their name is a decoy, and
  // a focus Capy puts there shows nothing
  const settings = await app.load('js/settings.js')
  settings.set('privacyScreen', true)
  trust.showPerson(rory, { roomId: ROOM, roomName: 'Room' })
  await app.settle(20)
  t.ok(card().open)
  t.is(document.activeElement, [...card().querySelectorAll('.trust-person__foot button')].at(-1))
  t.is(document.activeElement.textContent, 'Close', 'the focus starts on Close')
  press(document.activeElement)
  settings.set('privacyScreen', false)

  // no screen verifies or blocks anyone
  t.absent(trust.showContacts, 'no Verify contacts dialog')
  t.absent(trust.showBlocked, 'no Blocked people dialog')
  t.is(sent('set-contact').length, 0, 'nothing sent a set-contact')

  t.is(app.uncaught.length, 0, 'nothing thrown')
})
