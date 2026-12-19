// Ask to join: Ana owns the room and Bruno joined. Ana turns Ask to join on from the room's menu
// (its dialog's switch) and both histories say so. Ana starts the call and is in it at once (an
// owner joins directly). Bruno's lobby says "Ask to join?"; he asks, and waits ("Waiting to be let
// in", Ana named as who can let him in) while nothing of the call reaches him. Ana's call shows who
// waits; she denies: Bruno's lobby says he wasn't let in and counts down a minute before he may ask
// again, then he asks again and Ana admits him: his lobby joins by itself and they hear each other.
// Then, with Ana's app closed, Bruno's lobby says honestly that no owner or admin is online, before
// and after he asks, and Cancel withdraws the ask
const pair = require('../lib/pair')

const ROOM = (h) => `Ask ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 97,
  plan: [['a', 'b'], ['b-alone']],
  timeout: 600000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await pair.host(h, ROOM(h), ANA(h))
      await h.waitMessage(
        'members',
        (m) => m.members.some((member) => member.me && member.owner),
        120000,
        'the members list says she owns the room'
      )

      // The room's menu has Ask to join calls…, and its dialog's switch turns it on
      await openRoomMenu(h, ROOM(h))
      await h.click('Ask to join calls…')
      await h.expect(
        () => !!document.querySelector('.modal-dialog[aria-label="Ask to join calls"]'),
        'the Ask to join calls dialog'
      )
      h.check(
        (await h.js(() =>
          document
            .querySelector('.modal-dialog button[role="switch"]')
            ?.getAttribute('aria-checked')
        )) === 'false',
        'the switch starts off'
      )
      await h.clickSelector('.modal-dialog button[role="switch"]')
      await h.waitMessage(
        'rooms',
        (m) => m.rooms.some((room) => room.name === ROOM(h) && room.askToJoin === true),
        60000,
        'the room says its calls ask to join'
      )
      await h.expect(
        () =>
          document
            .querySelector('.modal-dialog button[role="switch"]')
            ?.getAttribute('aria-checked') === 'true',
        'the switch stays on'
      )
      await h.click('Done')
      await h.expect(() => !document.querySelector('.modal-dialog'), 'Done closes the dialog')
      await historyLine(h)
      h.signal('switch-on')

      // Ana, the owner, joins her own call directly
      await call.start()
      h.signal('a-in-call')

      // Bruno asks: Ana's call shows it (the card on the panel, or the chip in the header)
      await h.untilFile('b-asking', 240000)
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane .call-asks__name, #pane .call-asks-chip')].some(
            (el) => el.textContent.includes(name)
          ),
        'Ana sees Bruno waiting to join',
        { args: [BRUNO(h)], ms: 60000 }
      )
      h.check(
        !(await h.js(
          (name) =>
            [...document.querySelectorAll('#pane .call__tile .call__name')].some((el) =>
              el.textContent.includes(name)
            ),
          BRUNO(h)
        )),
        'and no tile of his while he waits'
      )
      await h.click(`Deny ${BRUNO(h)}`)
      await h.expect(
        () => !document.querySelector('#pane .call-asks, #pane .call-asks-chip'),
        'his ask leaves Ana’s call once denied'
      )
      h.signal('denied')

      // He asks again a minute later, and Ana admits him
      await h.untilFile('b-asking-again', 240000)
      await h.expect(
        () => !!document.querySelector('#pane .call-asks__admit, #pane .call-asks-chip'),
        'Bruno waits again',
        60000
      )
      await h.click(`Admit ${BRUNO(h)}`)
      await call.untilTiles(2, 'Bruno is in Ana’s call', 90000)
      await h.poll(async () => (await h.tile(BRUNO(h)))?.speaking, 'Ana hears Bruno talk', 90000)
      h.check(true, 'Ana hears Bruno')
      h.signal('a-heard')
      await h.untilFile('b-heard', 120000)
      await h.leaveCall()
    },

    async b(h) {
      const call = require('../lib/calls')(h)
      await pair.guest(h, ROOM(h), BRUNO(h))
      await h.untilFile('switch-on', 240000)
      await h.waitMessage(
        'rooms',
        (m) => m.rooms.some((room) => room.name === ROOM(h) && room.askToJoin === true),
        120000,
        'the room says its calls ask to join'
      )
      await historyLine(h)
      // a member's room menu has no Ask to join calls…
      await openRoomMenu(h, ROOM(h))
      h.check(
        !(await h.js(() =>
          [...document.querySelectorAll('.menu .menu__label')].some(
            (el) => el.textContent === 'Ask to join calls…'
          )
        )),
        'a member’s room menu has no Ask to join calls…'
      )
      await h.key('.menu .menu__item', 'Escape')
      await h.until(() => !document.querySelector('.menu'), 'the menu closed')

      // Ana is in the call: every Join of his says Ask to join (the ring's card, if it rings, and the
      // header's pill), and the lobby asks first
      await h.untilFile('a-in-call', 240000)
      await h.expect(
        () =>
          /Ask to join/.test(
            document.querySelector('#pane-chat .chat-header button.join-call:not([hidden])')
              ?.textContent || ''
          ),
        'the header’s pill says Ask to join',
        120000
      )
      h.check(
        await h.js(() => {
          const join = document.querySelector('.ring:not([hidden]) .ring__btn--join')
          // (its round button names it in its label; the words under it are the same)
          return !join || /^Ask to join$/.test(join.getAttribute('aria-label') || '')
        }),
        'the ring’s card, if it rings, says Ask to join, never Join'
      )
      await h.clickSelector('#pane-chat .chat-header button.join-call:not([hidden])', {
        timeout: 120000
      })
      await call.lobbyReady()
      h.check(
        !(await h.js(() => !!document.querySelector('.ring:not([hidden])'))),
        'no ring’s card over the lobby: the lobby is that call'
      )
      await lobby(h, 'Ask to join?', /An owner or admin lets you in\./, 'the lobby asks first')
      await h.expect(
        () => document.querySelector('#pane .lobby__join')?.textContent.includes('Ask to join'),
        'its button says Ask to join'
      )
      await h.clickSelector('#pane .lobby__join')
      await lobby(h, 'Waiting to be let in', /can let you in\./, 'he waits, Ana named')
      h.check(
        (await h.js(() =>
          document.querySelector('#pane .lobby__join')?.getAttribute('aria-disabled')
        )) === 'true',
        'the button is busy while he waits'
      )
      h.check(
        !(await h.js(() => !!document.querySelector('#pane .call__tile'))),
        'he is not in the call'
      )
      h.signal('b-asking')

      // Denied: he can ask again in a minute, counted down in mono
      await h.untilFile('denied', 240000)
      await lobby(
        h,
        'You weren’t let in',
        /ask again in a minute/,
        'the lobby says he wasn’t let in'
      )
      h.check(
        !(await h.js(() => !!document.querySelector('.ring:not([hidden]) .ring__btn--join'))),
        'no ring’s card with Join while he was denied'
      )
      await h.expect(
        () =>
          /^0:\d\d$/.test(document.querySelector('#pane .lobby__join .mono')?.textContent || ''),
        'Ask again counts down in mono'
      )
      await h.until(
        () => {
          const join = document.querySelector('#pane .lobby__join')
          return (
            !!join && join.getAttribute('aria-disabled') !== 'true' && !join.querySelector('.mono')
          )
        },
        'Ask again, live after a minute',
        { ms: 90000 }
      )
      h.check(true, 'Ask again goes live once the minute is over')
      await h.clickSelector('#pane .lobby__join')
      await lobby(h, 'Waiting to be let in', /can let you in\./, 'he asks again')
      h.signal('b-asking-again')

      // Admitted: the lobby joins by itself, and he hears Ana
      await call.inCall(120000)
      h.check(true, 'let in: the lobby joined the call by itself')
      await call.untilTiles(2, 'Ana and Bruno in the call', 60000)
      await h.poll(async () => (await h.tile(ANA(h)))?.speaking, 'Bruno hears Ana talk', 90000)
      h.check(true, 'Bruno hears Ana')
      h.check((h.worker.counts.audio || 0) > 0, 'Ana’s voice reached his worker')
      h.signal('b-heard')
      await h.untilFile('a-heard', 120000)
      await h.leaveCall()
    },

    // Ana's app is closed: nobody who lets people in is online, and the lobby says so
    async 'b-alone'(h) {
      const call = require('../lib/calls')(h)
      await h.booted()
      await h.openRoom(ROOM(h))
      await h.waitMessage(
        'rooms',
        (m) => m.rooms.some((room) => room.name === ROOM(h) && room.askToJoin === true),
        120000,
        'the room still asks to join'
      )
      await h.click('Start voice call', { within: '#pane-chat .chat-header' })
      await call.lobbyReady()
      await lobby(
        h,
        'Ask to join?',
        /no owner or admin is online right now/,
        'before asking, the lobby says no owner or admin is online'
      )
      await h.clickSelector('#pane .lobby__join')
      // (nobody of the room is connected either: the line may say that, which is as true)
      await lobby(
        h,
        'Waiting to be let in',
        /None is online right now\.|You aren’t connected to anyone in the room right now/,
        'and while he waits, that nobody can let him in now'
      )
      await h.click('Cancel', { within: '#pane .call__header' })
      // (the call's pane keeps the lobby's last drawing while it is hidden: the pane is what says)
      await h.expect(
        () => document.getElementById('pane')?.dataset.pane === 'chat',
        'Cancel withdraws the ask and closes the lobby'
      )
      await h.waitMessage(
        'call-ask',
        (m) => m.asking === null,
        30000,
        'the worker withdrew the ask'
      )
    }
  }
}

// The lobby's heading and who line
async function lobby(h, heading, who, what) {
  await h.expect(
    (want, line) =>
      document.querySelector('#pane .lobby__title')?.textContent === want &&
      new RegExp(line).test(document.getElementById('lobby-who')?.textContent || ''),
    what,
    { args: [heading, who.source], ms: 90000 }
  )
}

// Both histories say Ana turned it on, the line's tooltip saying what it means
async function historyLine(h) {
  await h.expect(
    () => {
      const line = document.querySelector('#pane-chat .asking-divider')
      return (
        !!line &&
        /turned on Ask to join for calls/.test(line.textContent) &&
        /an owner or admin lets each person in/.test(line.title)
      )
    },
    'the history says Ask to join was turned on',
    60000
  )
}

// The room's right-click menu in the sidebar
async function openRoomMenu(h, name) {
  await h.until(
    (want) => {
      const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
        (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
      )
      if (!row) return false
      const box = row.getBoundingClientRect()
      row.dispatchEvent(
        new window.MouseEvent('contextmenu', {
          bubbles: true,
          clientX: box.left + 20,
          clientY: box.top + 10
        })
      )
      return !!document.querySelector('.menu')
    },
    `the menu of ${name}`,
    { args: [name] }
  )
}
