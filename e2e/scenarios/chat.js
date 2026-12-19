// Chat: two apps sign up; ana creates a room and bruno joins it by invite. Messages both
// ways, "typing…", Seen, a pin and bruno's "You joined"; ana pins a second room to the top of
// her list. The list's order: a third room ana makes comes under the pinned one, then bruno's
// new message moves the first room up above it, its time saying "now" and then, a minute
// later, the time, while the third room stays open with the keyboard focus on its row. Then
// both restart on the same storage and everything is still there, the order too, and a new
// message still goes through.
const ROOM = (h) => `Chat ${h.tag}`
const SECOND = (h) => `Second ${h.tag}`
const THIRD = (h) => `Third ${h.tag}`
const HELLO = 'Hello from Ana, before anyone joined'
const HI = 'Hi Ana, Bruno here'
const SEEN = 'Can you see this one?'
const BACK = 'Back again after the restart'
const BACK2 = 'Me too, still here'
const MOVE = 'This moves the room up'

module.exports = {
  order: 10,
  plan: [
    ['a', 'b'],
    ['a-again', 'b-again']
  ],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.sendMessage(HELLO)
      await h.shareInvite(ROOM(h))

      await h.expectMessage(HI, 180000)
      await h.expect(
        () =>
          /2 members/.test(document.querySelector('#pane-chat .chat-header__meta')?.textContent),
        'the header says 2 members'
      )

      // bruno types without sending: "Bruno … is typing…" here
      await h.untilFile('typing')
      await h.expect(
        () =>
          /is typing/.test(document.querySelector('#pane-chat ol.messages li.typing')?.textContent),
        'bruno is typing… shows'
      )
      h.signal('typing-seen')

      // Seen: bruno reads this one in a focused window
      await h.sendMessage(SEEN)
      await h.expect(
        () =>
          document
            .querySelector('#pane-chat .group--mine .group__status--seen')
            ?.textContent.trim() === 'Seen',
        'my last message says Seen',
        60000
      )

      // A pin, from the bubble's hover toolbar
      await pin(h, HELLO)
      await h.expect(
        (text) => {
          const bar = document.querySelector('#pane-chat div.pinned')
          return (
            bar && !bar.hidden && bar.querySelector('.pinned__text')?.textContent.trim() === text
          )
        },
        'the pinned bar shows the pinned message',
        { args: [HELLO] }
      )
      h.signal('pinned')

      // A second room, listed after the first until its row's menu pins it to the top
      await h.createRoom(SECOND(h))
      await pinRoom(h, SECOND(h))
      await firstRoom(h, SECOND(h), 'the pinned room comes first in the list and the rail')

      // The order: the pinned room, then the others by their latest activity
      await h.createRoom(THIRD(h))
      await order(h, [SECOND(h), THIRD(h), ROOM(h)], 'a new room comes right under the pinned one')
      await h.js((name) => {
        const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
          (el) => el.querySelector('.room-row__name')?.textContent.trim() === name
        )
        row?.focus()
      }, THIRD(h))
      h.signal('order-ready')
      await h.expect(
        (want) => {
          const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
            (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
          )
          return row?.querySelector('time.room-row__time')?.textContent.trim() === 'now'
        },
        'bruno’s new message says "now" in the list',
        { args: [ROOM(h)], ms: 60000 }
      )
      await order(h, [SECOND(h), ROOM(h), THIRD(h)], 'and moves its room up, under the pinned one')
      const stayed = await h.js((name) => {
        const active = document.querySelector('#sidebar button.room-row--active')
        const focused = document.activeElement
        const nameOf = (el) => el?.querySelector('.room-row__name')?.textContent.trim()
        return nameOf(active) === name && nameOf(focused) === name
      }, THIRD(h))
      h.check(stayed, 'the open room and the keyboard focus stay on the third room')
      // A minute later the label is the time (the list writes it again as time passes)
      await h.expect(
        (want) => {
          const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
            (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
          )
          const time = row?.querySelector('time.room-row__time')
          if (!time) return false
          const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
          const label = time.textContent.trim()
          return label === clock.format(Date.parse(time.dateTime)) || label === 'Yesterday'
        },
        'a minute later its time shows instead of "now"',
        { args: [ROOM(h)], ms: 100000 }
      )
      await h.openRoom(ROOM(h)) // the room the restart opens again
      await h.untilFile('b-done')
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      const invite = await h.untilFile('invite')
      await h.joinRoom(invite, ROOM(h))
      await h.expectMessage(HELLO, 60000)
      await h.sendMessage(HI)
      await h.expect(
        () =>
          /^You joined/.test(
            document.querySelector('#pane-chat li.joined-divider')?.textContent.trim()
          ),
        'the "You joined" line shows'
      )

      await h.type('#pane-chat form.composer textarea.composer__input', 'still typ')
      h.signal('typing')
      await h.untilFile('typing-seen')
      await h.type('#pane-chat form.composer textarea.composer__input', '')

      await h.focus()
      await h.expectMessage(SEEN)
      await h.untilFile('pinned')
      await h.expect(
        (text) => {
          const bar = document.querySelector('#pane-chat div.pinned')
          return (
            bar && !bar.hidden && bar.querySelector('.pinned__text')?.textContent.trim() === text
          )
        },
        "ana's pin shows here",
        { args: [HELLO], ms: 60000 }
      )
      // A message that moves the room up ana's list
      await h.untilFile('order-ready', 180000)
      await h.sendMessage(MOVE)
      h.signal('b-done')
    },

    async 'a-again'(h) {
      check(h, await h.booted(), 'main', 'opens signed in, without the onboarding')
      await h.roomOpen(ROOM(h), 60000)
      await stillThere(h)
      await firstRoom(h, SECOND(h), 'the pinned room is still first after the restart', 60000)
      await order(h, [SECOND(h), ROOM(h), THIRD(h)], 'the order is the same after the restart')
      await h.sendMessage(BACK)
      await h.expectMessage(BACK2, 180000)
      h.signal('a-again-done') // bruno's app stays open until his answer got here
      await h.untilFile('b-again-done')
    },

    async 'b-again'(h) {
      check(h, await h.booted(), 'main', 'opens signed in, without the onboarding')
      await h.roomOpen(ROOM(h), 60000)
      await stillThere(h)
      await h.expect(
        () =>
          /^You joined/.test(
            document.querySelector('#pane-chat li.joined-divider')?.textContent.trim()
          ),
        'the "You joined" line is still there'
      )
      await h.expectMessage(BACK, 180000)
      await h.sendMessage(BACK2)
      h.signal('b-again-done')
      await h.untilFile('a-again-done', 180000)
    }
  }
}

function check(h, value, want, what) {
  h.check(value === want, what)
}

async function stillThere(h) {
  for (const text of [HELLO, HI, SEEN]) await h.expectMessage(text, 30000)
  await h.expect(
    (text) => {
      const bar = document.querySelector('#pane-chat div.pinned')
      return bar && !bar.hidden && bar.querySelector('.pinned__text')?.textContent.trim() === text
    },
    'the pin is still there',
    { args: [HELLO] }
  )
}

// Pins a message of the open room from its hover toolbar
async function pin(h, text) {
  await h.until(
    (want) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
        (el) => el.querySelector('.bubble__text')?.textContent.trim() === want
      )
      if (!bubble) return false
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      // Pin is in the toolbar's More (S5)
      const more = document.querySelector('#pane-chat .bubble-actions button[aria-label="More"]')
      if (!more || more.hidden) return false
      more.click()
      const row = document.querySelector('.menu .bubble-menu__pin')
      if (!row) return false
      row.click()
      return true
    },
    `Pin in the More of "${text}"`,
    { args: [text] }
  )
}

// Pins a room to the top of the sidebar from its row's menu
async function pinRoom(h, name) {
  await h.until(
    (want) => {
      const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
        (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
      )
      row?.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }))
      return !!row
    },
    `the menu of ${name} in the sidebar`,
    { args: [name] }
  )
  await h.click('Pin to top', { within: '.menu' })
}

// The rooms of the sidebar, in the list and in the rail, are `names`, in this order
function order(h, names, what, ms) {
  return h.expect(
    (want) => {
      const rows = [...document.querySelectorAll('#sidebar ul.side__rooms button.room-row')]
        .filter((el) => !el.dataset.pending)
        .map((el) => el.querySelector('.room-row__name')?.textContent.trim())
      const rail = [...document.querySelectorAll('#sidebar .rail__rooms button.rail-room')]
        .filter((el) => !el.dataset.pending)
        .map((el) => el.title)
      return (
        JSON.stringify(rows) === JSON.stringify(want) &&
        JSON.stringify(rail) === JSON.stringify(want)
      )
    },
    what,
    { args: [names], ms }
  )
}

// The sidebar's first room, in the list and in the rail, is `name`, with its pin
function firstRoom(h, name, what, ms) {
  return h.expect(
    (want) => {
      const row = document.querySelector('#sidebar button.room-row')
      const rail = document.querySelector('#sidebar .rail__rooms button.rail-room')
      return (
        row?.querySelector('.room-row__name')?.textContent.trim() === want &&
        !!row.querySelector('.room-row__pin') &&
        rail?.title === want &&
        !!rail.querySelector('.rail-room__pin')
      )
    },
    what,
    { args: [name], ms }
  )
}
