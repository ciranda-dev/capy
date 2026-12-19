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

      const drawn = await h.js(async () => {
        const state = await import('./js/views/chat/state.js')
        const messages = await import('./js/views/chat/messages.js')
        const room = state.chat.current
        const at = room.history.findIndex((m) => m.text === 'The message after')
        const base = room.history[at]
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

      await h.expect(
        (name) =>
          [...document.querySelectorAll('#sidebar .room-row__name')].some((el) =>
            el.textContent.includes(name)
          ),
        'the room list still draws',
        { args: [ROOM(h)] }
      )
      await h.js(async () => {
        const state = await import('./js/views/chat/state.js')
        const room = state.chat.current
        room.history = room.history.filter((m) => !String(m.id).startsWith('bad-'))
      })
      await h.sendMessage(LATER)
      await h.expectMessage(LATER)
      h.pageErrors.length = 0
    }
  }
}
