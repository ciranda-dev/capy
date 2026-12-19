// Message actions: bruno reacts to ana's message and both see the count and who, ana adds hers,
// bruno takes his back. Who reacted: ana rests the mouse on the chip and a card names bruno; her
// click goes through to the chip, and the card follows each change. Ana replies to bruno's message
// and the quote jumps to it. '@' lists the room's people; ana mentions bruno, whose bubble and room
// list show it, and the mention notifies him though he muted the room (a plain message there
// doesn't). Ana sends a capybara sticker from the picker. Both restart and all of it is still
// there; bruno's app restarts in Portuguese and reads who reacted in it, on the chip and from More.
const fs = require('fs')
const path = require('path')
const { ipcMain } = require('electron')
const pair = require('../lib/pair')

const ROOM = (h) => `Actions ${h.tag}`
const ELSEWHERE = (h) => `Elsewhere ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const LUNCH = 'Lunch at noon?'
const SURE = 'Sounds good to me'
const REPLY = 'Great, see you there'
const PLAIN = 'Is anyone still here?'
const ASK = 'can you bring the slides?'
const FILLERS = 20
const INPUT = '#pane-chat form.composer textarea.composer__input'
const COMPOSER = '#pane-chat form.composer'

module.exports = {
  order: 20,
  plan: [
    ['a', 'b'],
    ['a-again', 'b-again']
  ],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()
      await install(h)
      await h.sendMessage(LUNCH)
      h.signal('lunch')

      // Reactions: bruno's 👍, then mine on it too, then bruno takes his back
      await h.untilFile('b-reacted')
      await h.expect(
        (text, who) => {
          const chip = window.chipOf(text, '👍')
          return chip?.count === 1 && !chip.mine && chip.label.includes(who)
        },
        "bruno's 👍 shows on my message, with his name",
        { ms: 60000, args: [LUNCH, BRUNO(h)] }
      )
      // Who reacted: the mouse rests on the chip and a card over its row names him
      const at = await pointAt(h, LUNCH, '👍')
      const card = await h.expect(
        (text, who) => {
          const card = window.whoCard(text)
          return card?.role === 'tooltip' && card.names.join('|') === who ? card : null
        },
        'resting on the 👍 shows a card that names bruno',
        { args: [LUNCH, BRUNO(h)] }
      )
      h.check(
        card.emoji.join() === '👍' &&
          card.what === 'Thumbs up' &&
          card.count === '1 person' &&
          card.avatars === 1,
        `the card has the emoji, its name, "1 person" and his avatar (${JSON.stringify(card)})`
      )
      h.check(card.above, 'the card sits above the chips, not over them')
      await shotCard(h, 'who-reacted')
      // A real click on the chip under the card adds mine
      mouseClick(h, at)
      await h.expect(
        (text, who) => {
          const chip = window.chipOf(text, '👍')
          return (
            chip?.count === 2 && chip.mine && /You/.test(chip.label) && chip.label.includes(who)
          )
        },
        'my 👍 joins his: 2, "You and Bruno"',
        { args: [LUNCH, BRUNO(h)] }
      )
      await h.expect(
        (who) => window.whoCard()?.names.join('|') === 'You|' + who,
        'the card follows: You first, then bruno',
        { args: [BRUNO(h)] }
      )
      h.signal('a-reacted')
      await h.untilFile('b-unreacted')
      await h.expect(
        (text, who) => {
          const chip = window.chipOf(text, '👍')
          return chip?.count === 1 && chip.mine && !chip.label.includes(who)
        },
        'bruno took his back: 1, mine',
        { ms: 60000, args: [LUNCH, BRUNO(h)] }
      )
      await h.expect(
        () => window.whoCard()?.names.join('|') === 'You',
        'the card follows again: only me'
      )
      // (bruno's next message moves the list under the pointer, which closes the card: he waits)
      h.signal('card-again')
      // (the header's name has no width when its buttons fill the bar: any part of the header will
      // do)
      await pointAt(h, null, null, '#pane-chat .chat-header')
      await h.expect(() => !document.querySelector('.who'), 'the card goes with the mouse')

      // A reply to bruno's message, far up the room by then; its quote jumps back to it
      await h.expectMessage(SURE, 60000)
      for (let i = 1; i <= FILLERS; i++) await h.sendMessage(`Filler line ${i}`)
      await h.until(
        (text) => window.hover(text) && !!document.querySelector('.bubble-actions:not([hidden])'),
        `the toolbar on "${SURE}"`,
        { args: [SURE] }
      )
      await h.click('Reply', { within: '#pane-chat .bubble-actions' })
      await h.expect(
        (who, text) => {
          const bar = document.querySelector('#pane-chat .reply-bar')
          return (
            bar &&
            !bar.hidden &&
            bar.querySelector('.reply-bar__name').textContent === who &&
            bar.querySelector('.reply-bar__text').textContent === text
          )
        },
        'the composer says "Replying to Bruno"',
        { args: [BRUNO(h), SURE] }
      )
      await h.sendMessage(REPLY)
      await h.expect(
        (text, who, quoted) => {
          const quote = window.bubbleOf(text)?.querySelector('.quote')
          return (
            quote?.querySelector('.quote__name').textContent === who &&
            quote.querySelector('.quote__text').textContent === quoted
          )
        },
        'my reply quotes his message',
        { args: [REPLY, BRUNO(h), SURE] }
      )
      // In one go, since any redraw makes new bubbles: where it was, the click, where it is
      const jump = await h.js(
        (reply, original) => {
          const before = window.inView(window.bubbleOf(original))
          window.bubbleOf(reply).querySelector('.quote').click()
          const bubble = window.bubbleOf(original)
          return {
            before,
            after: window.inView(bubble),
            lit: bubble.classList.contains('bubble--flash'),
            focused: document.activeElement === bubble
          }
        },
        REPLY,
        SURE
      )
      h.check(!jump.before, 'his message is out of view before the quote is clicked')
      h.check(
        jump.after && jump.lit && jump.focused,
        `the quote jumps to his message and lights it (${JSON.stringify(jump)})`
      )
      h.signal('replied')

      // '@' lists the room's people (not me); Enter picks bruno
      await h.untilFile('b-away', 120000)
      await h.sendMessage(PLAIN)
      await h.type(INPUT, '@')
      const people = await h.expect(() => {
        const list = document.querySelector('#pane-chat .mention-list')
        if (!list || list.hidden) return null
        return [...list.querySelectorAll('.mention-list__name')].map((el) => el.textContent)
      }, "'@' lists the room's people")
      h.check(
        people.length === 1 && people[0] === BRUNO(h),
        `the list is bruno, not me (${people.join(', ')})`
      )
      await h.key(INPUT, 'Enter')
      const value = await h.until(
        (sel, who) => {
          const text = document.querySelector(sel).value
          return text === '@' + who + ' ' ? text : null
        },
        'the mention in the field',
        { args: [INPUT, BRUNO(h)] }
      )
      await h.type(INPUT, value + ASK)
      await h.js((sel) => document.querySelector(sel).requestSubmit(), COMPOSER)
      await h.expect(
        (text, who) => window.bubbleOf(text)?.querySelector('.mention')?.textContent === '@' + who,
        'my message lights the mention',
        { args: ['@' + BRUNO(h) + ' ' + ASK, BRUNO(h)] }
      )
      h.signal('mentioned')

      // A capybara sticker from the picker, sent as it's picked
      await h.clickSelector('#pane-chat form.composer .composer__emoji')
      await h.click('Stickers', { within: '#pane-chat .picker' })
      await h.until(() => {
        const button = [...document.querySelectorAll('#pane-chat .picker .sticker')].find(
          (el) => el.querySelector('.sticker__label')?.textContent === 'hi'
        )
        button?.click()
        return !!button
      }, 'the "hi" sticker in the picker')
      await h.expect(
        () => !!document.querySelector('#pane-chat .bubble--sticker[aria-label="Sticker: hi"] svg'),
        'my sticker is in the room'
      )
      h.check(
        await h.js(() => document.querySelector('#pane-chat .picker').hidden),
        'the picker closes once the sticker goes'
      )
      h.signal('sticker')
      await h.untilFile('b-done', 240000)
    },

    async b(h) {
      const notes = listenNotifications(h)
      await pair.guest(h, ROOM(h))
      await h.focus()
      await install(h)
      await h.untilFile('lunch')
      await h.expectMessage(LUNCH, 60000)

      // React with 👍 from the hover toolbar
      await h.until(
        (text) => window.hover(text) && !!document.querySelector('.bubble-actions:not([hidden])'),
        `the toolbar on "${LUNCH}"`,
        { args: [LUNCH] }
      )
      await h.click('React', { within: '#pane-chat .bubble-actions' })
      await h.until(() => {
        const button = [...document.querySelectorAll('.react-pop .react-pop__emoji')].find(
          (el) => el.textContent === '👍'
        )
        button?.click()
        return !!button
      }, 'the 👍 in the React panel')
      await h.expect(
        (text) => {
          const chip = window.chipOf(text, '👍')
          return chip?.count === 1 && chip.mine && chip.label.includes('You')
        },
        'my 👍 shows under her message',
        { args: [LUNCH] }
      )
      h.signal('b-reacted')
      await h.untilFile('a-reacted')
      await h.expect(
        (text, who) => {
          const chip = window.chipOf(text, '👍')
          return chip?.count === 2 && chip.mine && chip.label.includes(who)
        },
        "ana's 👍 joins mine: 2",
        { ms: 60000, args: [LUNCH, ANA(h)] }
      )
      // Toggled off: a click on my lit chip takes mine back
      await h.js((text) => window.chipOf(text, '👍').element.click(), LUNCH)
      await h.expect(
        (text, who) => {
          const chip = window.chipOf(text, '👍')
          return chip?.count === 1 && !chip.mine && chip.label === who + ' reacted with thumbs up'
        },
        "a click takes mine back: 1, ana's",
        { args: [LUNCH, ANA(h)] }
      )
      h.signal('b-unreacted')
      await h.untilFile('card-again', 120000)
      await h.sendMessage(SURE)

      await h.untilFile('replied', 120000)
      await h.expect(
        (text, quoted) => {
          const quote = window.bubbleOf(text)?.querySelector('.quote')
          return (
            quote?.querySelector('.quote__name').textContent === 'You' &&
            quote.querySelector('.quote__text').textContent === quoted
          )
        },
        'her reply quotes my message',
        { ms: 60000, args: [REPLY, SURE] }
      )

      // Away from the room, which I mute: a mention still notifies, a plain message doesn't
      await h.createRoom(ELSEWHERE(h))
      await h.until(
        (name) => {
          const row = window.roomRow(name)
          row?.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }))
          return !!row
        },
        'the room row to open its menu',
        { args: [ROOM(h)] }
      )
      await h.click('Mute notifications', { within: '.menu' })
      await h.expect(
        // the muted mark, or with unread messages (no focus, no read) the muted count
        (name) => !!window.roomRow(name)?.querySelector('.room-row__side svg, .badge--muted'),
        'the room shows muted in the list',
        { args: [ROOM(h)] }
      )
      notes.length = 0 // from now on: what the muted room still notifies (a window in the back
      // notified every message before, as it should)
      h.signal('b-away')
      await h.untilFile('mentioned', 120000)
      await h.expect(
        (name) => {
          const row = window.roomRow(name)
          return (
            row?.querySelector('.badge--mention')?.textContent === '@' &&
            /^\d+ unread$/.test(row.querySelector('.badge--muted')?.getAttribute('aria-label'))
          )
        },
        'the room list shows the mention (@) by the unread count',
        { ms: 60000, args: [ROOM(h)] }
      )
      await h.poll(() => notes.length > 0, 'a notification for the mention', 30000)
      const mention = notes.find((note) => note.title.includes('mentioned you'))
      h.check(
        !!mention && mention.title === `${ANA(h)} mentioned you · ${ROOM(h)}`,
        `the mention notifies in the muted room ("${mention?.title}": "${mention?.body}")`
      )
      h.check(
        notes.length === 1,
        `the plain message in the muted room didn't notify (${notes.length} notification(s))`
      )
      await h.openRoom(ROOM(h))
      await h.expect(
        (text, who) => {
          const bubble = window.bubbleOf(text)
          return (
            bubble?.classList.contains('bubble--mention') &&
            bubble.querySelector('.mention--me')?.textContent === '@' + who
          )
        },
        'her bubble lights my mention',
        { ms: 60000, args: ['@' + BRUNO(h) + ' ' + ASK, BRUNO(h)] }
      )

      await h.untilFile('sticker', 120000)
      await h.expect(
        () => !!document.querySelector('#pane-chat .bubble--sticker[aria-label="Sticker: hi"] svg'),
        "ana's capybara sticker shows",
        60000
      )
      // The next start speaks Portuguese (the setting the restart reads)
      const language = await h.js(async () => {
        const settings = await import('./js/settings.js')
        settings.set('language', 'pt-BR')
        return settings.get('language')
      })
      h.check(language === 'pt-BR', 'Portuguese for the next start')
      h.signal('b-done')
    },

    async 'a-again'(h) {
      await reopened(h)
      await h.expect(
        (text) => {
          const chip = window.chipOf(text, '👍')
          return chip?.count === 1 && chip.mine
        },
        'my 👍 is still there',
        { ms: 60000, args: [LUNCH] }
      )
      await h.expect(
        (text, who) => window.bubbleOf(text)?.querySelector('.mention')?.textContent === '@' + who,
        'the mention is still lit',
        { args: ['@' + BRUNO(h) + ' ' + ASK, BRUNO(h)] }
      )
      await h.expect(
        (text, quoted) =>
          window.bubbleOf(text)?.querySelector('.quote .quote__text')?.textContent === quoted,
        'the reply still quotes',
        { args: [REPLY, SURE] }
      )
      h.signal('a-again-done')
      await h.untilFile('b-again-done', 240000)
    },

    async 'b-again'(h) {
      const pt = dictionary()
      await reopened(h)
      h.check(
        (await h.js(() => document.documentElement.lang)) === 'pt-BR',
        'this start speaks Portuguese'
      )
      // The chip names the emoji in the app's language, so the word for it is in the label
      const said = pt['{name} reacted with {emoji}']
        .replace('{name}', ANA(h))
        .replace('{emoji}', '👍')
      await h.expect(
        (text, who) => {
          const chip = window.chipOf(text, '👍')
          return (
            chip?.count === 1 &&
            !chip.mine &&
            chip.label.startsWith(who + ' ') &&
            /reagiu com/.test(chip.label)
          )
        },
        `ana's 👍 is still there, mine still taken back ("${said}")`,
        { ms: 60000, args: [LUNCH, ANA(h)] }
      )

      // Who reacted, in Portuguese: on the chip, then every emoji from the message's More
      await pointAt(h, LUNCH, '👍')
      const card = await h.expect(
        (text, who) => {
          const card = window.whoCard(text)
          return card?.role === 'tooltip' && card.names.join('|') === who ? card : null
        },
        'resting on the 👍 shows a card that names ana',
        { args: [LUNCH, ANA(h)] }
      )
      h.check(
        card.what === 'Polegar para cima' && card.count === pt['1 person'],
        `the card speaks Portuguese: "${card.what}", "${card.count}"`
      )
      await shotCard(h, 'who-reacted-pt')
      await pointAt(h, null, null, '#pane-chat .chat-header')
      await h.expect(() => !document.querySelector('.who'), 'the card goes with the mouse')
      await h.until(
        (text) => window.hover(text) && !!document.querySelector('.bubble-actions:not([hidden])'),
        `the toolbar on "${LUNCH}"`,
        { args: [LUNCH] }
      )
      await h.clickSelector('#pane-chat .bubble-actions button[aria-haspopup="menu"]')
      await h.click(pt.Reactions, { within: '.menu' })
      await h.expect(
        (who, label) => {
          const card = window.whoCard()
          return (
            card?.role === 'dialog' &&
            card.label === label &&
            card.names.join('|') === who &&
            document.activeElement?.closest('.who') !== null
          )
        },
        `More → ${pt.Reactions} lists who reacted, and takes the focus`,
        { args: [ANA(h), pt.Reactions] }
      )
      await shotCard(h, 'who-reacted-all')
      await h.key('.who .who__body', 'Escape')
      await h.expect(
        (text) =>
          !document.querySelector('.who') && document.activeElement === window.bubbleOf(text),
        'Esc closes it and gives the focus back to the message',
        { args: [LUNCH] }
      )
      await h.expect(
        (text) => window.bubbleOf(text)?.classList.contains('bubble--mention'),
        'the mention of me is still lit',
        { args: ['@' + BRUNO(h) + ' ' + ASK] }
      )
      await h.expect(
        // the muted mark, or with unread messages (no focus, no read) the muted count
        (name) => !!window.roomRow(name)?.querySelector('.room-row__side svg, .badge--muted'),
        'the room is still muted',
        { args: [ROOM(h)] }
      )
      h.signal('b-again-done')
      await h.untilFile('a-again-done', 240000)
    }
  }
}

async function reopened(h) {
  h.check((await h.booted()) === 'main', 'opens signed in')
  await h.openRoom(ROOM(h))
  await h.focus()
  await install(h)
  for (const text of [LUNCH, SURE, REPLY, PLAIN]) await h.untilMessage(text)
  await h.expect(
    () => !!document.querySelector('#pane-chat .bubble--sticker[aria-label="Sticker: hi"] svg'),
    'the sticker is still there',
    60000
  )
}

// Notifications the window asks main for (bridge.notify → app:notify), as they're asked
function listenNotifications(h) {
  const notes = []
  ipcMain.on('app:notify', (event, options) => {
    if (event.sender !== h.win.webContents) return
    notes.push(options)
    h.log(`notification: ${options.title} — ${options.body}`)
  })
  return notes
}

// Page helpers, as window.bubbleOf, chipOf, whoCard, hover, inView and roomRow
function install(h) {
  return h.js(
    `window.bubbleOf = ${bubbleOf}; window.chipOf = ${chipOf}; window.whoCard = ${whoCard};` +
      ` window.hover = ${hover}; window.inView = ${inView}; window.roomRow = ${roomRow}; true`
  )
}

// The real mouse (Chromium input events, so pointer events are a mouse's) moved onto the
// `emoji` chip under the message `text`, or onto the element `selector`. Resolves with { x, y }
async function pointAt(h, text, emoji, selector) {
  const at = await h.until(
    (text, emoji, selector) => {
      const el = selector ? document.querySelector(selector) : window.chipOf(text, emoji)?.element
      if (!el) return null
      el.scrollIntoView({ block: 'nearest' })
      const r = el.getBoundingClientRect()
      return r.width > 0
        ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
        : null
    },
    selector || `the ${emoji} chip under "${text}"`,
    { args: [text, emoji, selector || null] }
  )
  // A window that is not the front one gets no hover (macOS): bring it forward first
  await h.focus()
  h.win.webContents.sendInputEvent({ type: 'mouseMove', x: at.x, y: at.y })
  return at
}

// A screenshot of the window with the who-reacted card on it, once it's in front and the
// card has faded in
async function shotCard(h, name) {
  await h.focus()
  const card = await h.until(() => {
    const card = document.querySelector('.who')
    if (!card || window.getComputedStyle(card).opacity !== '1') return null
    const r = card.getBoundingClientRect()
    return [r.left, r.top, r.width, r.height].map(Math.round).join(',')
  }, 'the card fully shown')
  h.log(`screenshot ${await h.shot(name)} (card at ${card})`)
}

// A real click where the mouse is
function mouseClick(h, { x, y }) {
  const contents = h.win.webContents
  contents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  contents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
}

// The app's own Portuguese, keyed by the English (renderer/js/i18n/pt-BR.js)
function dictionary() {
  const app = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
  const source = fs.readFileSync(path.join(app, 'renderer', 'js', 'i18n', 'pt-BR.js'), 'utf8')
  return new Function(source.replace(/^[\s\S]*?export default/, 'return '))()
}

// In the page: the bubble whose text is `text`
function bubbleOf(text) {
  return [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
  )
}

// In the page: the reaction chip with `emoji` under the bubble whose text is `text`
function chipOf(text, emoji) {
  const bubble = window.bubbleOf(text)
  const row = bubble?.nextElementSibling
  if (!row || !row.matches('.reactions')) return null
  const element = [...row.querySelectorAll('.reaction:not(.reaction--add)')].find(
    (el) => el.querySelector('.reaction__emoji').textContent === emoji
  )
  if (!element) return null
  return {
    element,
    count: Number(element.querySelector('.reaction__count').textContent),
    mine: element.getAttribute('aria-pressed') === 'true',
    label: element.getAttribute('aria-label')
  }
}

// In the page: the who-reacted card on screen, and with `text` whether it sits above the chips
// under that message
function whoCard(text) {
  const card = document.querySelector('.who')
  if (!card) return null
  const row = text ? window.bubbleOf(text)?.nextElementSibling : null
  return {
    role: card.getAttribute('role'),
    label: card.getAttribute('aria-label'),
    emoji: [...card.querySelectorAll('.who__emoji')].map((el) => el.textContent),
    what: card.querySelector('.who__what')?.textContent,
    count: card.querySelector('.who__count')?.textContent,
    names: [...card.querySelectorAll('.who__name')].map((el) => el.textContent),
    avatars: card.querySelectorAll('.who__person .avatar').length,
    above: row ? card.getBoundingClientRect().bottom <= row.getBoundingClientRect().top : null
  }
}

// In the page: the pointer over the bubble whose text is `text` (its toolbar moves there)
function hover(text) {
  const bubble = window.bubbleOf(text)
  // As a person would: scrolled to first (the toolbar shows only on a bubble in sight)
  bubble?.scrollIntoView({ block: 'nearest' })
  bubble?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
  return !!bubble
}

// In the page: the element is inside the message list's visible part
function inView(el) {
  const list = document.querySelector('#pane-chat ol.messages').getBoundingClientRect()
  const box = el.getBoundingClientRect()
  return box.top >= list.top && box.bottom <= list.bottom
}

// In the page: the sidebar's row of the room named `name`
function roomRow(name) {
  return [...document.querySelectorAll('#sidebar button.room-row')].find(
    (el) => el.querySelector('.room-row__name')?.textContent.trim() === name
  )
}
