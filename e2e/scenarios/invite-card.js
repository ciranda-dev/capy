// Room invite cards: Ana sends the invite of a second room she is in, as its link. Her device puts
// the room's name in the message, so both see its card under the text: Open room for her (she is
// in it), Join room for Bruno. A secure room's card says so, with a lock, and never its name
// (it would outlive the room in this chat). Bruno joins from the card (Joining… while it waits),
// the room opens, and back in the chat the card says Open room, which opens it.
const pair = require('../lib/pair')

const ROOM = (h) => `Chat ${h.tag}`
const TEAM = (h) => `Team ${h.tag}`
const HUSH = (h) => `Hush ${h.tag}`

module.exports = {
  order: 37,
  plan: [['a', 'b']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.createRoom(TEAM(h))
      const invite = await h.inviteOf(TEAM(h))
      await h.newRoomMenu('Create a secure room')
      await h.until(() => document.getElementById('create-name'), 'the secure room dialog')
      await h.type('#create-name', HUSH(h))
      await h.clickSelector('.modal-dialog button[type=submit].btn--primary')
      await h.roomOpen(HUSH(h))
      const secure = `And capy://join/${await h.inviteOf(HUSH(h))}`
      await h.openRoom(ROOM(h))
      await h.sendMessage(secure)
      const text = `Come to capy://join/${invite}`
      await h.sendMessage(text)
      h.signal('secure', secure)
      h.signal('text', text)
      const card = await h.expect(cardOf, 'the card under my message', { args: [text] })
      h.check(card.name === TEAM(h), `the room's name (${card.name})`)
      h.check(card.kind === 'Room invite', `says it is a room invite (${card.kind})`)
      h.check(card.button === 'Open room', `I'm in it: ${card.button}`)
      await shots(h, 'mine')
      await h.untilFile('b-joined', 300000)
    },
    async b(h) {
      await pair.guest(h, ROOM(h))
      const text = await h.untilFile('text', 120000)
      await h.untilMessage(text)
      const card = await h.expect(cardOf, 'the card under Ana’s message', { args: [text] })
      h.check(card.name === TEAM(h), `the name Ana's device put in it (${card.name})`)
      h.check(card.button === 'Join room', `I'm not in it: ${card.button}`)
      const secure = await h.expect(cardOf, 'the secure room’s card', {
        args: [await h.untilFile('secure')]
      })
      h.check(
        secure.name === 'Capy room' && secure.kind === 'Secure room' && secure.lock,
        `a secure room says so with a lock, and its name stays in it (${secure.name})`
      )
      await shots(h, 'theirs')

      await h.js(markButton, text)
      await pair.mouse(h, '#e2e-invite-join', { what: 'Join room on the card' })
      await h.roomOpen(TEAM(h), 180000)
      h.check(
        await h.js(() => window.__inviteLabels.includes('Joining…')),
        'the card said Joining… while the join waited'
      )
      h.check(true, 'joined from the card: the room opened')

      await h.openRoom(ROOM(h))
      const after = await h.expect(cardOf, 'the card again', { args: [text] })
      h.check(after.button === 'Open room', `in it now: ${after.button}`)
      await h.js(markButton, text)
      await pair.mouse(h, '#e2e-invite-join', { what: 'Open room on the card' })
      await h.roomOpen(TEAM(h))
      h.check(true, 'Open room opens it')
      h.signal('b-joined')
    }
  }
}

// In the page: the card under the message with this text, as it reads
function cardOf(text) {
  const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (b) => b.querySelector('.bubble__text')?.textContent.trim() === text
  )
  const card = bubble?.querySelector('.invite-card')
  if (!card) return null
  return {
    name: card.querySelector('.link-card__title').textContent,
    kind: card.querySelector('.invite-card__kind').textContent,
    button: card.querySelector('.invite-card__join').textContent,
    lock: !!card.querySelector('.invite-card__kind .icon')
  }
}

function markButton(text) {
  const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (b) => b.querySelector('.bubble__text')?.textContent.trim() === text
  )
  const button = bubble.querySelector('.invite-card__join')
  button.id = 'e2e-invite-join'
  window.__inviteLabels = []
  new MutationObserver(() => window.__inviteLabels.push(button.textContent)).observe(button, {
    childList: true
  })
  return true
}

async function shots(h, name) {
  for (const theme of ['light', 'dark']) {
    await h.js((want) => {
      document.documentElement.dataset.theme = want
      return true
    }, theme)
    await h.sleep(300)
    await h.shot(`${name}-${theme}`)
  }
}
