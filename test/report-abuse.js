// Reporting a message or a person to the room's owner and admins (mobile 0.0.4, D2), from the
// desktop: a message's More menu and a person's card open one dialog (ui/report-abuse.js), the
// phone's ReportScreen: a reason, a note under its limit, who can read it, and Send report, which
// goes to the worker's `report` and waits for its answer. Never in a secure room. The whole
// renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const SECURE = 'f'.repeat(64)

test(
  'should report a message or a person, and nothing in a secure room',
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
    const bo = { key: BO, name: 'Bo', tag: 'bbbb', look: 2 }
    app.frame({
      type: 'members',
      roomId: ROOM,
      members: [{ key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true }, bo]
    })
    const now = Date.now()
    const said = {
      id: now + '-1',
      at: now,
      from: BO,
      mine: false,
      verified: true,
      text: 'buy `now`'
    }
    const mine = { id: now + '-2', at: now + 1, from: ME, mine: true, verified: true, text: 'no' }
    app.frame({ type: 'messages', roomId: ROOM, messages: [said, mine] })
    await app.settle(30)

    const menu = await app.load('js/views/chat/messagemenu.js')
    const labels = (message) => menu.menuItems(message).map((item) => item.label)
    t.ok(labels(said).includes('Report'), 'someone else’s message has Report')
    t.absent(labels(mine).includes('Report'), 'yours has none')
    t.absent(labels({ ...said, verified: false }).includes('Report'), 'nor one nobody signed')
    t.absent(labels({ ...said, deleted: true }).includes('Report'), 'nor a deleted one')

    const dialog = () => [...document.querySelectorAll('dialog.report-abuse')].at(-1)
    const $ = (selector) => dialog().querySelector(selector)
    const reasons = () => [...dialog().querySelectorAll('.report-abuse__reason')]
    const send = () => $('.report-abuse__send')
    const submit = () => $('form').dispatchEvent(new window.Event('submit'))

    // From the message's More menu: the message quoted, six reasons, nothing picked
    menu
      .menuItems(said)
      .find((item) => item.label === 'Report')
      .run()
    await app.settle(20)
    t.ok(dialog()?.open, 'the dialog opens')
    t.is($('.report-abuse__title').textContent, 'Report message')
    t.is($('.report-abuse__who').textContent, 'Bo')
    t.is($('.report-abuse__text').textContent, 'buy now', 'its words, code as a chip')
    t.ok($('.report-abuse__text .code'))
    t.alike(
      reasons().map((row) => row.textContent),
      [
        'Spam or ads',
        'Harassment or bullying',
        'Hate speech',
        'Violence or threats',
        'Sexual content',
        'Something else'
      ]
    )
    t.is($('[role="radiogroup"]').getAttribute('aria-labelledby'), 'report-abuse-why')
    t.ok(
      $('.report-abuse__read').textContent.startsWith(
        'Only the room’s owner and admins can open this report, on their own devices; Bo can’t'
      )
    )
    t.ok(send().disabled, 'nothing to send before a reason')
    t.is(document.activeElement, reasons()[0], 'the focus on the first reason')

    // The arrows pick, and wrap
    reasons()[0].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp' }))
    await app.settle(5)
    t.is(reasons()[5].getAttribute('aria-checked'), 'true', 'up from the first is the last')
    reasons()[5].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown' }))
    await app.settle(5)
    t.is(reasons()[0].getAttribute('aria-checked'), 'true')
    t.is(reasons()[0].tabIndex, 0)
    t.is(reasons()[1].tabIndex, -1, 'one stop in the tab order')
    t.absent(send().disabled, 'a reason: it may go')

    // A note past its limit holds it, and is never cut
    const note = $('textarea')
    note.value = 'a'.repeat(501)
    note.dispatchEvent(new window.Event('input'))
    await app.settle(5)
    t.ok(send().disabled, 'too long: it waits')
    t.is(note.value.length, 501, 'nothing cut')
    note.value = '  ads again  '
    note.dispatchEvent(new window.Event('input'))
    await app.settle(5)
    t.absent(send().disabled)

    // Send: everything still until the worker answers; its refusal says why, and it may go again
    submit()
    await app.settle(10)
    t.alike(
      sentOf('report').map(({ roomId, key, messageId, reason, note }) => ({
        roomId,
        key,
        messageId,
        reason,
        note
      })),
      [{ roomId: ROOM, key: BO, messageId: said.id, reason: 'spam', note: 'ads again' }]
    )
    t.ok(send().classList.contains('is-busy'))
    t.is(send().getAttribute('aria-label'), 'Sending…')
    t.ok(reasons().every((row) => row.disabled))
    t.ok(note.readOnly)
    submit()
    await app.settle(5)
    t.is(sentOf('report').length, 1, 'once')
    app.frame({
      type: 'error',
      request: 'report',
      roomId: ROOM,
      message:
        'Nobody who runs this room, besides the person you’re reporting, can receive a report. Ask the owner to name an admin.'
    })
    await app.settle(10)
    t.is(
      $('.report-abuse__status').textContent,
      'Nobody who runs this room, besides the person you’re reporting, can receive a report. Ask the owner to name an admin.'
    )
    t.ok($('.report-abuse__status').classList.contains('is-invalid'))
    t.absent(send().classList.contains('is-busy'))
    t.absent(send().disabled, 'try again')
    t.absent(note.readOnly)

    // …and it went: said, the dialog closes by itself
    submit()
    await app.settle(10)
    t.is(sentOf('report').length, 2)
    app.frame({ type: 'reported', roomId: ROOM, id: 'x', key: BO, messageId: 'another' })
    await app.settle(10)
    t.ok(send().classList.contains('is-busy'), 'another report’s answer isn’t this one’s')
    app.frame({ type: 'reported', roomId: ROOM, id: 'x', key: BO, messageId: said.id })
    await app.settle(10)
    t.is($('.report-abuse__status').textContent, 'Report sent to the room’s owner and admins')
    t.absent($('.report-abuse__status').classList.contains('is-invalid'))
    t.is(send().textContent, 'Sent')
    t.ok(send().disabled)
    await app.settle(1600)
    t.absent(dialog()?.open, 'closed')

    // From a person's card: the dialog over it, about them
    const trust = await app.load('js/ui/trust.js')
    trust.showPerson(bo, { roomId: ROOM, roomName: 'Room' })
    await app.settle(20)
    const card = [...document.querySelectorAll('dialog.trust-modal--person')].at(-1)
    card.querySelector('.trust-person__report').click()
    await app.settle(20)
    t.is($('.report-abuse__title').textContent, 'Report Bo')
    t.absent($('.report-abuse__quote'), 'no message to quote')
    reasons()[1].click()
    await app.settle(5)
    t.is(reasons()[1].getAttribute('aria-checked'), 'true')
    $('textarea').dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Enter', metaKey: true })
    )
    await app.settle(10)
    t.alike(sentOf('report').at(-1), {
      type: 'report',
      roomId: ROOM,
      key: BO,
      messageId: null,
      reason: 'harassment',
      note: ''
    })
    // Cancel closes it, the card under it stays
    app.frame({
      type: 'error',
      request: 'report',
      roomId: ROOM,
      message: 'They aren’t in this room'
    })
    await app.settle(10)
    t.is($('.report-abuse__status').textContent, 'They aren’t in this room')
    ;[...dialog().querySelectorAll('.actions button')]
      .find((b) => b.textContent === 'Cancel')
      .click()
    await app.settle(10)
    t.absent(dialog()?.open)
    t.ok(card.open, 'the card is still there')

    // A room that removed you, or a secure one, has no Report anywhere
    trust.showPerson(bo, { roomId: ROOM, roomName: 'Room', banned: true })
    await app.settle(20)
    const removed = [...document.querySelectorAll('dialog.trust-modal--person')].at(-1)
    t.absent(removed.querySelector('.trust-person__report'), 'not from a room that removed you')
    trust.showPerson(bo, { roomId: SECURE, roomName: 'Cabinet', secure: true })
    await app.settle(20)
    const secure = [...document.querySelectorAll('dialog.trust-modal--person')].at(-1)
    t.absent(secure.querySelector('.trust-person__report'), 'nor in a secure room')
    t.is(app.uncaught.length, 0)
  }
)
