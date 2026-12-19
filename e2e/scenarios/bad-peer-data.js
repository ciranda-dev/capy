// Bad peer data never takes a screen with it: ana's room gets, between two good messages,
// records of shapes this app doesn't expect (as a modified or buggy app of another member
// could make them reach the window): one whose every read throws, one with no time, a
// sticker this app doesn't have and a link card with fields of the wrong types. The list
// still draws: the messages after them show, the one that can't be drawn says so, and a view's
// listener that throws doesn't stop the others. Then the room's state itself (reactions, pins,
// a call's recap, tasks, typing, a member) in shapes no app sends: every panel still draws. The
// room list and the composer keep working.
const ROOM = (h) => `Bad data ${h.tag}`
const BEFORE = 'The message before'
const AFTER = 'The message after'
const LATER = 'Still sending after all that'

module.exports = {
  order: 200,
  plan: [['a']],
  timeout: 180000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.sendMessage(BEFORE)
      await h.sendMessage(AFTER)

      // In the page: the chat's own modules (the same instances the window runs), and the
      // malformed records put in the open room between the two messages, as the worker's
      // 'messages' would. Then the list is drawn again
      const drawn = await h.js(async () => {
        const state = await import('./js/views/chat/state.js')
        const messages = await import('./js/views/chat/messages.js')
        const room = state.chat.current
        const at = room.history.findIndex((m) => m.text === 'The message after')
        const base = room.history[at]
        // a record whose text can't be read as text: drawing it throws
        const throwing = { ...base, id: 'bad-throws', mine: false, from: 'nobody' }
        Object.defineProperty(throwing, 'text', {
          enumerable: true,
          get() {
            throw new Error('a peer record of an unexpected shape')
          }
        })
        const odd = [
          { ...base, id: 'bad-no-time', text: 'no time', at: NaN, mine: false, from: 'nobody' },
          { ...base, id: 'bad-sticker', text: 'mystery', sticker: 'not-a-sticker', mine: false },
          {
            ...base,
            id: 'bad-preview',
            text: 'odd card',
            preview: { url: 7, title: { x: 1 }, image: 12, siteName: [] }
          }
        ]
        room.history.splice(at, 0, throwing, ...odd)
        messages.render('bottom')
        return [...document.querySelectorAll('#pane-chat .bubble')].map((b) => b.dataset.id || '')
      })
      h.check(Array.isArray(drawn) && drawn.length >= 5, `the list drew (${drawn.length} bubbles)`)

      await h.expect(
        (after) =>
          [...document.querySelectorAll('#pane-chat .bubble')].some((b) =>
            b.textContent.includes(after)
          ),
        'the message after the bad records still shows',
        { args: [AFTER] }
      )
      await h.expect(
        () => !!document.querySelector('#pane-chat .bubble--gone[data-id="bad-throws"]'),
        'the record that cannot be drawn says so in its place'
      )
      await h.expect(
        () =>
          !!document.querySelector('#pane-chat .bubble[data-id="bad-no-time"]') &&
          !!document.querySelector('#pane-chat .bubble[data-id="bad-sticker"]') &&
          !!document.querySelector('#pane-chat .bubble[data-id="bad-preview"]'),
        'the records with no time, an unknown sticker and an odd link card still draw'
      )

      // The room's own state in shapes no app sends (a modified one, or a bug): reactions that
      // aren't a list, pins with nulls and numbers, a call card with a broken recap, tasks with
      // NaN dates, a member named by an object. Every panel still draws, and the list too
      const panels = await h.js(async () => {
        const state = await import('./js/views/chat/state.js')
        const messages = await import('./js/views/chat/messages.js')
        const tasks = await import('./js/views/chat/tasks.js')
        const members = await import('./js/views/chat/members.js')
        const pins = await import('./js/views/chat/pins.js')
        const header = await import('./js/views/chat/header.js')
        const room = state.chat.current
        const first = room.history.find((m) => m.text === 'The message before')
        room.reactions = { [first.id]: 'oops', other: [null, { emoji: 7, keys: {} }] }
        room.pins = [null, { id: 5, text: { x: 1 }, at: 'yesterday' }]
        room.calls = [
          {
            id: 'bad-call',
            startedAt: NaN,
            endedAt: first.at,
            people: null,
            recap: { decisions: 7 }
          }
        ]
        room.tasks = [
          null,
          { id: 't', title: 9, dueAt: NaN, owner: { k: 1 } },
          { id: 'ok', title: 'A task' }
        ]
        room.typing = { not: 'a list' }
        const bo = 'b'.repeat(64)
        room.members.set(bo, { key: bo, name: { first: 'Bo' }, look: 'x', status: 12 })
        const failed = []
        for (const [name, draw] of Object.entries({
          messages: () => messages.render('keep'),
          typing: () => messages.renderTyping(),
          tasks: () => tasks.renderTasks(room),
          members: () => members.renderMembers(room),
          pins: () => pins.renderPins(room),
          header: () => header.renderHeader(room)
        })) {
          try {
            draw()
          } catch (err) {
            failed.push(name + ': ' + err.message)
          }
        }
        // what the room had goes back, as a restart would read it again
        room.reactions = {}
        room.pins = []
        room.calls = []
        room.tasks = []
        room.typing = []
        room.members.delete(bo)
        messages.render('keep')
        return failed
      })
      h.check(
        panels.length === 0,
        `every panel drew from the odd state (${panels.join('; ') || 'none threw'})`
      )
      await h.expect(
        (after) =>
          [...document.querySelectorAll('#pane-chat .bubble')].some((b) =>
            b.textContent.includes(after)
          ),
        'the list still shows its messages after the odd state',
        { args: [AFTER] }
      )

      // One view's listener that throws: the others still hear the event
      const heard = await h.js(async () => {
        const events = await import('./js/events.js')
        let other = false
        const offA = events.on('e2e-bad', () => {
          throw new Error('a view that throws')
        })
        const offB = events.on('e2e-bad', () => (other = true))
        events.emit('e2e-bad')
        offA()
        offB()
        return other
      })
      h.check(heard === true, 'a listener that throws does not stop the others')

      // The window goes on: the room list still has the room, and a message still goes
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#sidebar .room-row__name')].some((el) =>
            el.textContent.includes(name)
          ),
        'the room list still draws',
        { args: [ROOM(h)] }
      )
      // The bad records go before the next message comes, as a restart would forget them
      await h.js(async () => {
        const state = await import('./js/views/chat/state.js')
        const room = state.chat.current
        room.history = room.history.filter((m) => !String(m.id).startsWith('bad-'))
      })
      await h.sendMessage(LATER)
      await h.expectMessage(LATER)
      // the errors the bad records caused were reported, as they should be: not a failure here
      h.pageErrors.length = 0
    }
  }
}
