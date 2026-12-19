// Polls in the room: ana owns the room, bruno and cris joined. Ana sends a poll from the composer's
// Attach → Poll (the dialog says before it goes that everyone in the room, now and later, sees who
// voted for what); it shows on all three apps as a card in her bubble. Bruno and cris vote; bruno
// changes his vote (his newest counts) and everyone sees the counts move and who voted for what.
// Ana mutes cris: his vote leaves the count on every app, his card's options are off and a vote he
// sends on the pipe anyway is refused. Ana closes the poll from its card, after a confirm: the
// close lists the votes her device had, and all three show the same closed count; a vote after the
// close is refused. Nothing of it in a secure room.
const ROOM = (h) => `Polls ${h.tag}`
const QUESTION = 'What do we ship first?'
const OPTIONS = ['The onboarding', 'Search & ask', 'Both']
const WORKER = '/workers/main.js'
const CARD = `#pane-chat .poll-msg[aria-label="Poll: ${QUESTION}"]`

module.exports = {
  order: 134,
  simple: true,
  plan: [['a', 'b', 'c']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      const roomId = await roomIdOf(h)
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.length === 3,
        240000,
        'bruno and cris in the members list'
      )
      // Attach → Poll, after File and before the Code block's line
      await h.clickSelector('#pane-chat form.composer .composer__icon[aria-label="Attach"]')
      await h.click('Poll', { within: '.menu' })
      const sub = await h.expect(
        () => document.querySelector('.modal-dialog.poll-dialog .modal__sub')?.textContent,
        'the New poll dialog'
      )
      h.check(
        sub === 'Everyone in the room, now and later, will see who voted for what.',
        'it says votes are named, before anything is sent'
      )
      await h.type('.poll-dialog .poll-form__q', QUESTION)
      await h.type('.poll-dialog .poll-form__opt:nth-child(1) input', OPTIONS[0])
      await h.type('.poll-dialog .poll-form__opt:nth-child(2) input', OPTIONS[1])
      await h.clickSelector('.poll-dialog .poll-form__add')
      await h.type('.poll-dialog .poll-form__opt:nth-child(3) input', OPTIONS[2])
      await h.shot('new-poll')
      const from = h.worker.messages.length
      await h.clickSelector('.poll-dialog .poll-form__send')
      const added = await since(h, from, 'room-poll-added', 'the room took the poll')
      await h.until(() => !document.querySelector('.poll-dialog'), 'the dialog closes')
      await h.expect((sel) => !!document.querySelector(sel), 'the poll in ana’s bubble', {
        args: [CARD]
      })
      h.signal('poll', added.messageId)

      // Bruno and cris voted, and bruno changed his vote: Search & ask 1, Both 1
      await h.untilFile('b-changed', 300000)
      await h.untilFile('c-voted', 300000)
      await h.expect(countsAre, 'ana sees 0 · 1 · 1, and 2 voted', {
        args: [CARD, [0, 1, 1], 'POLL · 2 voted · open'],
        ms: 120000
      })
      await h.clickSelector(`${CARD} .poll-msg__row:nth-child(2) .poll-msg__who`)
      await h.expect(
        (name) =>
          [...document.querySelectorAll('.menu.voters .voters__name')].some(
            (row) => row.textContent === name
          ),
        'who voted is named: bruno for Search & ask',
        { args: [`Bruno ${h.tag}`] }
      )
      await h.key('.menu.voters', 'Escape')

      // Mute cris: his vote leaves the count on every app
      await send(h, 'set-muted', {
        roomId,
        key: await keyOf(h, roomId, `Cris ${h.tag}`),
        muted: true
      })
      await h.expect(countsAre, 'cris muted: his vote leaves the count', {
        args: [CARD, [0, 1, 0], 'POLL · 1 voted · open'],
        ms: 120000
      })
      h.signal('muted')
      await h.untilFile('c-refused', 240000)

      // Close it, after the confirm: the counts are final, the same on every app
      await h.clickSelector(`${CARD} .poll-msg__close`)
      await h.expect(
        () =>
          document.querySelector('.modal-dialog .modal__title')?.textContent === 'Close this poll?',
        'Close asks first'
      )
      await h.click('Close poll', { within: '.modal-dialog' })
      await h.expect(countsAre, 'closed: 0 · 1 · 0', {
        args: [CARD, [0, 1, 0], 'POLL · 1 voted · closed'],
        ms: 60000
      })
      h.check(
        /Closed by you/.test(
          await h.js((sel) => document.querySelector(sel + ' .poll-msg__foot')?.textContent, CARD)
        ),
        'the foot says ana closed it'
      )
      h.check(
        /1 vote counted/.test(
          await h.js((sel) => document.querySelector(sel + ' .poll-msg__reach')?.textContent, CARD)
        ),
        'and how many votes the close counts'
      )
      await h.shot('closed')
      h.signal('closed')
      await h.untilFile('b-done', 240000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      const roomId = await roomIdOf(h)
      const messageId = await h.untilFile('poll', 300000)
      await h.expect((sel) => !!document.querySelector(sel), 'the poll reaches bruno', {
        args: [CARD],
        ms: 120000
      })
      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .poll-msg__opt')?.getAttribute('aria-disabled') !== 'true',
        'its options take a vote',
        { args: [CARD], ms: 60000 }
      )
      await h.clickSelector(`${CARD} .poll-msg__row:nth-child(1) .poll-msg__opt`)
      await h.expect(
        (sel) =>
          document
            .querySelector(sel + ' .poll-msg__row:nth-child(1) .poll-msg__opt')
            ?.getAttribute('aria-pressed') === 'true',
        'bruno’s vote is his pressed answer',
        { args: [CARD], ms: 30000 }
      )
      // a change of vote is a new vote: the newest counts
      await h.clickSelector(`${CARD} .poll-msg__row:nth-child(2) .poll-msg__opt`)
      await h.expect(
        (sel) =>
          document
            .querySelector(sel + ' .poll-msg__row:nth-child(2) .poll-msg__opt')
            ?.getAttribute('aria-pressed') === 'true' &&
          document
            .querySelector(sel + ' .poll-msg__row:nth-child(1) .poll-msg__opt')
            ?.getAttribute('aria-pressed') === 'false',
        'his change moved his vote',
        { args: [CARD], ms: 30000 }
      )
      h.signal('b-changed')
      await h.untilFile('closed', 300000)
      await h.expect(countsAre, 'bruno sees the same close: 0 · 1 · 0', {
        args: [CARD, [0, 1, 0], 'POLL · 1 voted · closed'],
        ms: 120000
      })
      // after the close, nothing takes a vote
      const from = h.worker.messages.length
      await send(h, 'vote-room-poll', { roomId, messageId, choices: [0] })
      const refused = await since(
        h,
        from,
        'error',
        'a vote after the close is refused',
        (m) => m.request === 'vote-room-poll'
      )
      h.check(refused.message === 'This is closed', 'refused: ' + refused.message)
      h.signal('b-done')
    },

    async c(h) {
      await h.signUp(`Cris ${h.tag}`, { look: 3 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      const roomId = await roomIdOf(h)
      const messageId = await h.untilFile('poll', 300000)
      await h.expect((sel) => !!document.querySelector(sel), 'the poll reaches cris', {
        args: [CARD],
        ms: 120000
      })
      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .poll-msg__opt')?.getAttribute('aria-disabled') !== 'true',
        'its options take a vote',
        { args: [CARD], ms: 60000 }
      )
      await h.clickSelector(`${CARD} .poll-msg__row:nth-child(3) .poll-msg__opt`)
      await h.expect(
        (sel) =>
          document
            .querySelector(sel + ' .poll-msg__row:nth-child(3) .poll-msg__opt')
            ?.getAttribute('aria-pressed') === 'true',
        'cris voted Both',
        { args: [CARD], ms: 30000 }
      )
      h.signal('c-voted')
      await h.untilFile('muted', 300000)
      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .poll-msg__opt')?.title ===
          'You can’t vote while you’re muted in this room',
        'muted: his options say why they are off',
        { args: [CARD], ms: 120000 }
      )
      const from = h.worker.messages.length
      await send(h, 'vote-room-poll', { roomId, messageId, choices: [0] })
      const refused = await since(
        h,
        from,
        'error',
        'a vote while muted is refused',
        (m) => m.request === 'vote-room-poll'
      )
      h.check(refused.message === 'You’re muted in this room', 'refused: ' + refused.message)
      h.signal('c-refused')
    }
  }
}

// The poll's counts and eyebrow as the card shows them
function countsAre(selector, counts, eyebrow) {
  const card = document.querySelector(selector)
  if (!card) return false
  const shown = [...card.querySelectorAll('.poll-msg__count')].map((el) => Number(el.textContent))
  return (
    JSON.stringify(shown) === JSON.stringify(counts) &&
    card.querySelector('.poll-msg__eyebrow')?.textContent === eyebrow
  )
}

async function roomIdOf(h) {
  const message = await h.waitMessage(
    'rooms',
    (m) => m.rooms.some((room) => room.name === ROOM(h)),
    60000,
    'the room in the list'
  )
  return message.rooms.find((room) => room.name === ROOM(h)).id
}

async function keyOf(h, roomId, name) {
  const message = await h.waitMessage(
    'members',
    (m) => m.roomId === roomId && m.members.some((x) => x.name === name),
    60000,
    `${name} in the members list`
  )
  return message.members.find((x) => x.name === name).key
}

function send(h, type, payload) {
  return h.js(
    (worker, message) => window.bridge.writeWorkerIPC(worker, JSON.stringify(message)),
    WORKER,
    { type, ...payload }
  )
}

// The first worker message of `type` from the `from`th on that passes `pred`
function since(h, from, type, what, pred = () => true, ms = 60000) {
  return h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === type && pred(m)),
    what,
    ms
  )
}
