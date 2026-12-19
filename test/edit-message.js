// Edit a message: the author's More menu (and E, and Up arrow in an empty composer) opens the edit
// in the composer, in the reply bar's slot; Save asks the worker (edit-message) and the bar closes
// on its answer, with what was being written before back in the field; a refusal stays with its
// reason; Edited shows on both sides, its time in the tooltip; ten edits keep the row, off; a voice
// message, a sticker and someone else's message have no Edit; the edit is a draft of its own; a
// message deleted meanwhile leaves the text as a plain draft; the Reports panel says "Edited
// since". The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const ROOM = '7'.repeat(64)
const NOW = Date.now()
const id = (n) => '00176000000000' + n + '-0a0b0c0d'

// A storage as the window's sessionStorage, where the drafts are kept (drafts.js)
function memoryStorage() {
  const values = new Map()
  return {
    values,
    get length() {
      return values.size
    },
    key: (i) => [...values.keys()][i] ?? null,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear()
  }
}

async function start(t) {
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
  const store = memoryStorage()
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: store,
    configurable: true,
    writable: true
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({
    type: 'rooms',
    rooms: [{ id: ROOM, name: 'Team', invite: 'i'.repeat(106), info: { at: 2 } }]
  })
  const members = (me = {}) =>
    app.frame({
      type: 'members',
      roomId: ROOM,
      members: [
        { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true, ...me },
        { key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true },
        { key: CY, name: 'Cy', tag: 'cccc', look: 3, online: true }
      ]
    })
  members()
  await app.settle(40)
  const sentOf = (type) =>
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(Buffer.from(data).toString())
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === type)
  const q = (selector) => document.querySelector(selector)
  const form = q('#pane-chat form.composer:not(.composer--thread)')
  const input = form.querySelector('.composer__input')
  const type = (value) => {
    input.value = value
    input.dispatchEvent(new window.Event('input'))
  }
  const key = (name) => {
    const event = new window.Event('keydown', { cancelable: true })
    event.key = name
    input.dispatchEvent(event)
    return event
  }
  const submit = () => form.dispatchEvent(new window.Event('submit', { cancelable: true }))
  const bubble = (n) =>
    [...document.querySelectorAll('#pane-chat .bubble')].find((b) => b.dataset.id === id(n))
  // The More menu of a bubble, as the pointer over it opens it: its rows
  const more = async (n) => {
    const list = q('#pane-chat .messages')
    list.dispatchEvent({ type: 'mouseover', target: bubble(n) })
    q('#pane-chat .bubble-actions [aria-label="More"]').click()
    await app.settle(10)
    return [...document.querySelectorAll('.menu .menu__item')]
  }
  const close = async () => {
    const event = new window.Event('keydown')
    event.key = 'Escape'
    window.dispatchEvent(event)
    await app.settle(5)
  }
  const label = (row) => row.querySelector('.menu__label')?.textContent
  return {
    app,
    store,
    sentOf,
    q,
    form,
    input,
    type,
    key,
    submit,
    bubble,
    more,
    close,
    label,
    members
  }
}

const history = () => [
  {
    id: id(1),
    from: ME,
    mine: true,
    at: NOW - 60000,
    text: 'Ship it on Friday',
    sealed: true,
    editable: true
  },
  {
    id: id(2),
    from: BO,
    at: NOW - 50000,
    text: 'Can we wait?',
    sealed: true,
    edited: { at: NOW - 1000, n: 1 }
  },
  {
    id: id(3),
    from: ME,
    mine: true,
    at: NOW - 40000,
    text: 'Voice message',
    voice: { ms: 2000 },
    sealed: true
  },
  {
    id: id(4),
    from: ME,
    mine: true,
    at: NOW - 30000,
    text: 'Wave',
    sticker: 'capy-wave',
    sealed: true,
    editable: true
  },
  {
    id: id(5),
    from: ME,
    mine: true,
    at: NOW - 20000,
    text: 'Ten times',
    sealed: true,
    edited: { at: NOW - 2000, n: 10 }
  },
  {
    id: id(6),
    from: ME,
    mine: true,
    at: NOW - 10000,
    text: 'Newest of mine',
    sealed: true,
    editable: true
  }
]

test(
  'editing your message: the menu, the bar, Save, the answer and the marks',
  { skip: isBare },
  async (t) => {
    const c = await start(t)
    const { app, q, form, input } = c
    app.frame({ type: 'messages', roomId: ROOM, messages: history() })
    await app.settle(40)

    t.is(
      c.bubble(1).getAttribute('aria-keyshortcuts'),
      'p r t e',
      'E on a message, beside P, R and T'
    )
    const theirs = c.bubble(2).querySelector('.bubble__edited')
    t.ok(theirs, 'theirs: Edited after the time')
    t.ok(theirs.textContent.includes('Edited'))
    t.ok(
      theirs.getAttribute('title').startsWith('Edited Today, '),
      'its tooltip, the last edit’s time'
    )
    t.ok(theirs.textContent.includes(', edited'), 'a screen reader hears it')

    let rows = await c.more(1)
    t.is(c.label(rows[0]), 'Edit', 'Edit is the first row of your own')
    t.is(rows[0].querySelector('.menu__hint').textContent, 'E')
    t.absent(rows[0].getAttribute('aria-disabled'))
    await c.close()
    rows = await c.more(5)
    t.is(c.label(rows[0]), 'Edit', 'ten edits: the row stays')
    t.is(rows[0].getAttribute('aria-disabled'), 'true', 'off')
    t.is(rows[0].getAttribute('title'), "Edited 10 times: that's the most for one message")
    await c.close()
    for (const n of [2, 3, 4]) {
      rows = await c.more(n)
      t.absent(
        rows.some((row) => c.label(row) === 'Edit'),
        'no Edit on message ' + n
      )
      await c.close()
    }

    // What was being written stays a draft of its own
    c.type('a half-written line')
    rows = await c.more(1)
    rows[0].click()
    await app.settle(10)
    const bar = form.querySelector('.edit-bar')
    t.absent(bar.hidden, 'the edit bar in the reply bar’s slot')
    t.is(bar.getAttribute('role'), 'status')
    t.is(bar.querySelector('.edit-bar__label').textContent, 'Editing your message')
    t.ok(bar.textContent.includes('Someone on a Capy before 1.0.21 keeps seeing the first text.'))
    t.ok(bar.textContent.includes('Enter saves · Shift+Enter adds a line · Esc cancels.'))
    t.is(bar.querySelector('.edit-bar__cancel').getAttribute('aria-label'), 'Cancel editing')
    t.is(input.value, 'Ship it on Friday', 'the message’s text in the field')
    t.ok(form.classList.contains('composer--editing'))
    const action = form.querySelector('.composer__action')
    t.is(action.getAttribute('aria-label'), 'Save')
    t.is(action.getAttribute('title'), 'Save (↩)')
    t.ok(action.classList.contains('composer__action--save'), 'Save, never the mic')
    const attach = form.querySelector('[aria-label="Attach"]')
    t.is(attach.getAttribute('aria-disabled'), 'true')
    t.is(attach.getAttribute('title'), 'Finish editing first')
    t.is(
      q('#pane-chat .composer-edit').textContent,
      'Editing · ↩ saves · ⇧↩ adds a line · esc cancels'
    )
    t.ok(q('#pane-chat .composer-note').classList.contains('composer-note--editing'))
    t.is(c.store.getItem('capy:edit:' + ROOM), null, 'nothing kept of an edit until it changes')
    t.is(c.store.getItem('capy:draft:' + ROOM), 'a half-written line', 'and the draft as it was')

    // Esc cancels: the field gets the draft back
    c.key('Escape')
    await app.settle(5)
    t.ok(bar.hidden, 'Esc cancels')
    t.is(input.value, 'a half-written line', 'what was being written comes back')
    t.is(c.store.getItem('capy:edit:' + ROOM), null, 'the edit’s draft goes')
    t.absent(attach.getAttribute('aria-disabled'), 'Attach is back')
    t.is(attach.getAttribute('title'), 'Attach')

    // Nothing changed: Enter closes the bar and writes nothing
    ;(await c.more(1))[0].click()
    await app.settle(5)
    c.submit()
    await app.settle(5)
    t.ok(bar.hidden, 'Enter with nothing changed closes it')
    t.is(c.sentOf('edit-message').length, 0, 'and writes nothing')

    // An empty text message: Save is off, and the line says what to do instead
    ;(await c.more(1))[0].click()
    await app.settle(5)
    c.type('')
    t.is(action.getAttribute('aria-disabled'), 'true', 'Save is off')
    t.is(q('#pane-chat .composer-edit').textContent, 'To remove the message, delete it')
    c.submit()
    await app.settle(5)
    t.is(c.sentOf('edit-message').length, 0, 'an empty message is deleted, not emptied')

    // Save: the edit goes to the worker, the bar waits for its answer
    const typing = c.sentOf('typing').length
    c.type('Ship it on Monday')
    t.absent(action.getAttribute('aria-disabled'))
    t.ok(c.store.getItem('capy:edit:' + ROOM).includes('Ship it on Monday'), 'typed into its draft')
    const added = c.sentOf('add-message').length
    c.submit()
    await app.settle(10)
    t.alike(c.sentOf('edit-message'), [
      { type: 'edit-message', roomId: ROOM, messageId: id(1), text: 'Ship it on Monday' }
    ])
    t.is(c.sentOf('add-message').length, added, 'nothing is sent as a new message')
    t.is(c.sentOf('typing').length, typing, 'an edit is quiet: nobody sees you typing it')
    t.absent(bar.hidden, 'until the worker says it’s in')
    app.frame({ type: 'message-edited', roomId: ROOM, messageId: id(1), n: 1, at: NOW })
    await app.settle(10)
    t.ok(bar.hidden, 'the bar closes')
    t.is(input.value, 'a half-written line', 'and the draft is back')
    t.absent(form.classList.contains('composer--editing'))
    t.is(action.getAttribute('aria-label'), 'Send')

    // The room's log has it: the bubble says what it says now, Edited under the group
    const edited = history()
    edited[0] = { ...edited[0], text: 'Ship it on Monday', edited: { at: NOW, n: 1 } }
    app.frame({ type: 'messages-changed', roomId: ROOM, messages: [edited[0]] })
    await app.settle(10)
    t.ok(c.bubble(1).textContent.includes('Ship it on Monday'))
    t.ok(c.bubble(1).textContent.includes(', edited'), 'a screen reader hears it on yours too')
    const group = c.bubble(1).closest('.group')
    const mark = group.querySelector('.group__edited')
    t.ok(mark, 'yours: Edited under the group, by the time')
    t.ok(mark.getAttribute('title').startsWith('Edited Today, '))

    // A refusal: the bar stays, with the worker's reason
    c.type('')
    const up = c.key('ArrowUp')
    await app.settle(5)
    t.ok(up.defaultPrevented, 'Up arrow in the empty field is the edit’s')
    t.absent(bar.hidden)
    t.is(input.value, 'Newest of mine', 'your newest message that may be edited')
    c.type('Newest, edited')
    c.submit()
    await app.settle(5)
    app.frame({
      type: 'error',
      request: 'edit-message',
      roomId: ROOM,
      message: 'You’re muted in this room'
    })
    await app.settle(10)
    t.absent(bar.hidden, 'a refusal keeps the bar')
    t.is(
      bar.querySelector('.edit-bar__error').textContent,
      "Couldn't save the edit: You’re muted in this room"
    )
    t.is(input.value, 'Newest, edited', 'and the text')
    c.submit()
    await app.settle(5)
    t.is(c.sentOf('edit-message').length, 3, 'Enter tries again')

    // Deleted meanwhile: the bar closes, the field keeps the text as a plain draft
    app.frame({
      type: 'messages-changed',
      roomId: ROOM,
      messages: [{ id: id(6), from: ME, mine: true, at: NOW - 10000, deleted: true, text: '' }]
    })
    await app.settle(10)
    t.ok(bar.hidden, 'the message was deleted: the bar closes')
    t.is(input.value, 'Newest, edited', 'what was written stays')
    t.is(c.store.getItem('capy:draft:' + ROOM), 'Newest, edited', 'as the room’s draft')
    t.is(c.store.getItem('capy:edit:' + ROOM), null)

    // A reply closes an edit
    c.type('')
    c.key('ArrowUp')
    await app.settle(5)
    t.absent(bar.hidden)
    c.bubble(2).dispatchEvent({
      type: 'keydown',
      key: 'r',
      target: c.bubble(2),
      preventDefault() {}
    })
    q('#pane-chat .messages').dispatchEvent({
      type: 'keydown',
      key: 'r',
      target: c.bubble(2),
      preventDefault() {}
    })
    await app.settle(5)
    t.ok(bar.hidden, 'a reply started: the edit goes')
    t.absent(form.querySelector('.reply-bar').hidden, 'and the reply bar shows')

    // E on your message opens its edit
    q('#pane-chat .messages').dispatchEvent({
      type: 'keydown',
      key: 'e',
      target: c.bubble(1),
      preventDefault() {}
    })
    await app.settle(5)
    t.absent(bar.hidden, 'E edits')
    t.is(input.value, 'Ship it on Monday', 'the text as it reads now')
    t.ok(form.querySelector('.reply-bar').hidden, 'the reply it held goes')
    t.is(app.uncaught.length, 0, 'nothing thrown')
  }
)

test('an edit kept as a draft opens again when its room shows', { skip: isBare }, async (t) => {
  const c = await start(t)
  const { app, form, input } = c
  c.store.setItem('capy:edit:' + ROOM, JSON.stringify({ id: id(1), n: 0, text: 'Kept edit' }))
  app.frame({ type: 'messages', roomId: ROOM, messages: history() })
  await app.settle(40)
  const bar = form.querySelector('.edit-bar')
  t.absent(bar.hidden, 'its message came: the edit opens again')
  t.is(input.value, 'Kept edit', 'with its text')
})

test('the Reports panel says a reported message was edited since', { skip: isBare }, async (t) => {
  const c = await start(t)
  const { app, q } = c
  c.members({ owner: true, role: 'owner' })
  await app.settle(50)
  q('.chat-header__room').click()
  await app.settle(20)
  ;[...document.querySelectorAll('.menu__item')]
    .find((row) => row.classList.contains('chat-header__room-reports'))
    .click()
  await app.settle(20)
  const report = (n, message) => ({
    id: id(n),
    at: NOW - 60000,
    reason: 'spam',
    note: '',
    from: { key: CY, name: 'Cy' },
    target: { key: BO, name: 'Bo', muted: false, banned: false },
    message
  })
  app.frame({
    type: 'reports',
    roomId: ROOM,
    reports: [
      report(7, {
        id: id(2),
        text: 'as it was',
        deleted: false,
        snapshot: 'checked',
        edited: NOW,
        editedSince: true,
        now: 'as it is'
      }),
      report(8, {
        id: id(3),
        text: 'an older copy',
        deleted: false,
        snapshot: 'unchecked',
        edited: NOW
      }),
      report(9, { id: id(4), text: 'now', deleted: false, snapshot: 'refused' })
    ]
  })
  await app.settle(20)
  const cards = [...document.querySelectorAll('aside.reports .report')]
  t.is(cards.length, 3)
  const chip = cards.map((card) => card.querySelector('.report__edited')).find(Boolean)
  t.ok(chip, 'Edited since, by the text as it was reported')
  t.is(chip.textContent, 'Edited since')
  t.is(
    chip.getAttribute('title'),
    'The message was edited after this report. The report keeps the text as it was.'
  )
  const said = cards.map((card) => card.querySelector('.report__snapshot')?.textContent || '')
  t.ok(said.includes('As the reporter’s Capy saw it; edited again since'))
  t.ok(said.includes('The reported text didn’t match the message'))
})

test('a reply is edited in its thread’s composer', { skip: isBare }, async (t) => {
  const c = await start(t)
  const { app, q } = c
  const reply = {
    id: id(8),
    from: ME,
    mine: true,
    at: NOW - 5000,
    text: 'In the thread',
    thread: id(2),
    reply: id(2),
    sealed: true,
    editable: true
  }
  app.frame({ type: 'messages', roomId: ROOM, messages: [...history(), reply] })
  await app.settle(40)
  const events = await app.load('js/events.js')
  events.emit('open-thread', { roomId: ROOM, id: id(2) })
  await app.settle(20)
  const form = q('form.composer--thread')
  const input = form.querySelector('.composer__input')
  const room = q('#pane-chat form.composer:not(.composer--thread)')
  const key = (name) => {
    const event = new window.Event('keydown', { cancelable: true })
    event.key = name
    input.dispatchEvent(event)
    return event
  }
  key('ArrowUp')
  await app.settle(10)
  const bar = form.querySelector('.edit-bar')
  t.absent(bar.hidden, 'Up arrow in the thread’s empty field edits your newest reply there')
  t.is(bar.querySelector('.edit-bar__label').textContent, 'Editing your reply')
  t.is(input.value, 'In the thread')
  t.ok(room.querySelector('.edit-bar').hidden, 'the room’s composer has no edit')
  t.ok(form.querySelector('.thread-also__box').disabled, 'what it was sent to doesn’t change')
  input.value = ''
  input.dispatchEvent(new window.Event('input'))
  t.ok(bar.querySelector('.edit-bar__empty').textContent === 'To remove the message, delete it')
  t.absent(bar.querySelector('.edit-bar__empty').hidden, 'the bar says why Save is off')
  input.value = 'In the thread, edited'
  input.dispatchEvent(new window.Event('input'))
  form.dispatchEvent(new window.Event('submit', { cancelable: true }))
  await app.settle(10)
  t.alike(c.sentOf('edit-message').at(-1), {
    type: 'edit-message',
    roomId: ROOM,
    messageId: id(8),
    text: 'In the thread, edited'
  })
  const esc = key('Escape')
  t.ok(esc.defaultPrevented, 'Esc is the edit’s, and the thread stays open')
  t.ok(bar.hidden)
  t.absent(q('aside.thread').hidden)
})
