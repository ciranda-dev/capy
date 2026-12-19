// Reports (mobile 0.0.4, D2): what the people of a room reported to its owner and admins, in the
// Room menu for them alone, each card with what this computer may still do about it (show or
// delete the message, mute or remove the person, let it go here). The whole renderer, booted on
// the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const ROOM = 'e'.repeat(64)
const SAID = '001760000000000-0a0b0c0d'

test(
  'should list a room’s reports for whoever runs it, and act on them',
  { skip: isBare },
  async (t) => {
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
    const sentOf = (type) =>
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
    const members = (me, bo = {}) =>
      app.frame({
        type: 'members',
        roomId: ROOM,
        members: [
          { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, ...me },
          { key: BO, name: 'Bo', tag: 'bbbb', look: 2, runs: true, ...bo },
          { key: CY, name: 'Cy', tag: 'cccc', look: 3 }
        ]
      })
    members({ role: null })
    await app.settle(50)

    const roomMenu = async () => {
      document.querySelector('.chat-header__room').click()
      await app.settle(20)
      return [...document.querySelectorAll('.menu__item')]
    }
    const closeMenu = async () => {
      document.querySelector('.chat-header__room').click()
      await app.settle(20)
    }
    const reportsRow = (rows) =>
      rows.find((row) => row.classList.contains('chat-header__room-reports'))
    t.absent(reportsRow(await roomMenu()), 'a member has no Reports')
    await closeMenu()
    t.is(sentOf('get-reports').length, 0, 'nor asks for any')

    // The owner: Reports in the Room menu, its count asked for before the panel opens
    members({ owner: true, role: 'owner' })
    await app.settle(50)
    t.alike(
      sentOf('get-reports').map(({ roomId }) => roomId),
      [ROOM],
      'the count is asked for once'
    )
    members({ owner: true, role: 'owner' })
    await app.settle(20)
    t.is(sentOf('get-reports').length, 1, 'and only once')
    let row = reportsRow(await roomMenu())
    t.ok(row, 'whoever runs the room has Reports')
    t.ok(row.textContent.includes('Reports'))
    row.click()
    await app.settle(20)
    const panel = document.querySelector('aside.reports')
    t.absent(panel.hidden, 'the panel opens')
    t.is(sentOf('get-reports').length, 2, 'and asks the worker again')
    t.is(
      panel.querySelector('.members__empty').textContent,
      'Reading the reports…',
      'nothing said before the worker answers'
    )
    t.is(panel.querySelector('.members__count').textContent, '')
    t.ok(panel.textContent.includes('Only the room’s owner and admins see these'))

    const report = {
      id: '001760000000001-0a0b0c0d',
      at: Date.now() - 60000,
      reason: 'spam',
      note: 'ads again',
      from: { key: CY, name: 'Cy' },
      target: { key: BO, name: 'Bo', muted: false, banned: false },
      message: { id: SAID, text: 'buy my stuff', deleted: false }
    }
    const person = {
      ...report,
      id: '001760000000002-0a0b0c0d',
      reason: 'harassment',
      note: '',
      message: null
    }
    app.frame({ type: 'reports', roomId: ROOM, reports: [person, report, { id: 7 }] })
    await app.settle(20)
    t.is(panel.querySelector('.members__count').textContent, '2')
    const cards = () => [...panel.querySelectorAll('.report')]
    t.is(cards().length, 2, 'only what has a report’s shape')
    t.is(cards()[0].querySelector('.report__title').textContent, 'Cy reported Bo')
    t.is(cards()[0].querySelector('.report__reason').textContent, 'Harassment or bullying')
    t.absent(cards()[0].querySelector('.report__message'), 'a person, no message')
    t.absent(cards()[0].querySelector('.report__note'), 'no note, no line')
    const card = () => cards()[1]
    t.is(card().querySelector('.report__title').textContent, 'Cy reported a message by Bo')
    t.ok(card().querySelector('.report__meta').textContent.startsWith('Spam or ads·1 min'))
    t.ok(card().querySelector('.report__when').getAttribute('datetime'), 'its time, as a time')
    t.is(card().querySelector('.report__note').textContent, '“ads again”')
    t.is(card().querySelector('.report__quote').textContent, 'buy my stuff')
    t.ok(card().querySelector('.report__head .avatar'), 'the face of whom it is about')
    const buttons = (node, where) =>
      [...node.querySelectorAll(where + ' button')].map((b) => b.textContent.trim())
    t.alike(buttons(card(), '.report__message-actions'), [
      'Show in the room',
      'Delete for everyone'
    ])
    t.alike(buttons(card(), '.report__actions'), ['Dismiss', 'Mute', 'Remove from room'])
    row = reportsRow(await roomMenu())
    t.ok(row.textContent.includes('2'), 'the Room menu says how many')
    await closeMenu()

    // Delete, after its confirm: the button waits for the worker
    card().querySelector('.report__delete').click()
    await app.settle(20)
    const confirmDelete = [...document.querySelectorAll('.modal__form--delete .btn--danger')].at(-1)
    t.ok(confirmDelete, 'the delete asks first')
    t.ok(
      document.querySelector('.modal__form--delete').textContent.includes('You own this room'),
      'saying why you may'
    )
    confirmDelete.click()
    await app.settle(20)
    t.alike(
      sentOf('delete-message').map(({ roomId, messageId }) => ({ roomId, messageId })),
      [{ roomId: ROOM, messageId: SAID }]
    )
    t.ok(card().querySelector('.report__delete').classList.contains('is-busy'))
    t.ok(card().querySelector('.report__show').disabled)
    app.frame({ type: 'error', request: 'delete-message', roomId: ROOM, message: 'no' })
    await app.settle(20)
    t.absent(card().querySelector('.report__delete').classList.contains('is-busy'), 'refused')

    // Mute, after its confirm (it deletes all they wrote), and Remove, after its own
    card().querySelector('.report__mute').click()
    await app.settle(20)
    document.querySelector('.trust-confirm__mute').click()
    await app.settle(20)
    t.alike(
      sentOf('set-muted').map(({ roomId, key, muted }) => ({ roomId, key, muted })),
      [{ roomId: ROOM, key: BO, muted: true }]
    )
    t.ok(card().querySelector('.report__mute').disabled, 'it waits for the room')
    t.ok(card().querySelector('.report__remove').disabled)
    members({ owner: true, role: 'owner' }, { muted: true })
    await app.settle(20)
    t.absent(card().querySelector('.report__mute'), 'muted since: no Mute')
    t.is(card().querySelector('.member__muted').textContent, 'muted')
    card().querySelector('.report__remove').click()
    await app.settle(20)
    document.querySelector('.trust-confirm__remove').click()
    await app.settle(20)
    t.alike(
      sentOf('set-banned').map(({ roomId, key, banned }) => ({ roomId, key, banned })),
      [{ roomId: ROOM, key: BO, banned: true }]
    )
    t.ok(card().querySelector('.report__remove').disabled)

    // Show in the room
    card().querySelector('.report__show').click()
    await app.settle(20)
    t.absent(panel.hidden, 'the panel stays')

    // Dismiss: busy until the worker's list no longer has it
    card().querySelector('.report__dismiss').click()
    await app.settle(20)
    t.alike(
      sentOf('dismiss-report').map(({ roomId, id }) => ({ roomId, id })),
      [{ roomId: ROOM, id: report.id }]
    )
    t.ok(card().querySelector('.report__dismiss').classList.contains('is-busy'))
    app.frame({ type: 'reports', roomId: ROOM, reports: [person] })
    await app.settle(20)
    t.is(cards().length, 1)
    t.is(panel.querySelector('[role="status"]').textContent, 'Dismissed on this computer.')

    // What the room did since: the message gone, the person out; and nobody to act on (an admin
    // can't mute the owner or another admin, as the members list says)
    members({ owner: true, role: 'owner' })
    app.frame({
      type: 'reports',
      roomId: ROOM,
      reports: [
        {
          ...report,
          target: { key: BO, name: 'Bo', muted: true, banned: true },
          message: { id: SAID, text: '', deleted: true }
        },
        {
          ...report,
          id: '001760000000003-0a0b0c0d',
          message: { id: SAID, text: '', deleted: false }
        },
        { ...person, target: { key: CY, name: '', muted: false, banned: false } }
      ]
    })
    await app.settle(20)
    t.is(cards()[0].querySelector('.report__quote').textContent, 'Message deleted')
    t.absent(cards()[0].querySelector('.report__message-actions'), 'nothing to do to it')
    t.is(cards()[0].querySelector('.member__blocked').textContent, 'removed')
    t.alike(buttons(cards()[0], '.report__actions'), ['Dismiss'])
    t.is(
      cards()[1].querySelector('.report__quote').textContent,
      'This computer doesn’t have this message.'
    )
    t.alike(buttons(cards()[1], '.report__message-actions'), ['Delete for everyone'])
    t.is(cards()[2].querySelector('.report__title').textContent, 'Cy reported Unnamed')
    t.alike(buttons(cards()[2], '.report__actions'), ['Dismiss'], 'Cy isn’t one this may act on')

    // An edit whose key hasn't reached this computer yet
    app.frame({
      type: 'reports',
      roomId: ROOM,
      reports: [
        { ...report, message: { id: SAID, text: '', deleted: false, edited: 1, arriving: true } }
      ]
    })
    await app.settle(20)
    t.is(
      cards()[0].querySelector('.report__quote').textContent,
      'Edited. The new text is still arriving.'
    )

    // A long message shows folded until Show all
    const long = Array.from({ length: 9 }, (_, i) => 'line ' + i).join('\n')
    app.frame({
      type: 'reports',
      roomId: ROOM,
      reports: [{ ...report, message: { id: SAID, text: long, deleted: false } }]
    })
    await app.settle(20)
    const quote = cards()[0].querySelector('.report__quote')
    t.ok(quote.classList.contains('is-clamped'))
    cards()[0].querySelector('.report__fold').click()
    await app.settle(20)
    t.absent(cards()[0].querySelector('.report__quote').classList.contains('is-clamped'))
    t.is(cards()[0].querySelector('.report__fold').textContent, 'Show less')

    app.frame({ type: 'reports', roomId: ROOM, reports: [] })
    await app.settle(20)
    t.is(panel.querySelector('.members__empty').textContent, 'No reports.')
    t.is(panel.querySelector('.members__count').textContent, '0')

    // No longer running the room: the panel closes by itself, and the row goes
    members({ role: null })
    await app.settle(20)
    t.ok(panel.hidden, 'the panel closes')
    t.absent(reportsRow(await roomMenu()), 'and the row goes')
    await closeMenu()

    // its ✕ closes it
    members({ owner: true, role: 'owner' })
    await app.settle(20)
    reportsRow(await roomMenu()).click()
    await app.settle(20)
    t.absent(panel.hidden)
    panel.querySelector('.members__head button').click()
    await app.settle(20)
    t.ok(panel.hidden)
  }
)
