// Threads on messages, two people. Bruno opens a thread on ana's message from its hover toolbar,
// and replies in it: the reply is not in the room's list, and the message has a line under it ("1
// reply") that ana sees appear, with "1 new", without the list moving under her eyes; her room row
// counts the reply as unread. She opens the thread from the line (the news goes), replies in it and
// mentions bruno, who is away in another room that he muted: the mention notifies him all the same,
// and his room row shows the "@". Back in the room his line says "2 replies · 1 new"; in the thread
// he sends a reply "also to the room" and it shows in the list too, quoting the message. Ana
// deletes his first reply: the thread says "Message deleted" for both and the line counts one less.
// Ana's app restarts and all of it is there.
const { ipcMain } = require('electron')
const pair = require('../lib/pair')

const ROOM = (h) => `Threads ${h.tag}`
const ELSEWHERE = (h) => `Elsewhere ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const ROOT = 'Who has the build?'
const FIRST = 'On it, one minute'
const MENTION = 'please share the link'
const ALSO = 'Also here, for everyone'
const FILLERS = 5
// Tall enough that the list scrolls, so the message can stay where it is while one comes
const FILL = (i) => `Line ${i}` + '\nmore'.repeat(9)
const THREAD = '#pane-chat .thread'
const INPUT = `${THREAD} form.composer textarea.composer__input`
const FORM = `${THREAD} form.composer`

module.exports = {
  order: 22,
  plan: [['a', 'b'], ['a-again']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()
      await install(h)
      await h.sendMessage(ROOT)
      for (let i = 1; i <= FILLERS; i++) await h.sendMessage(FILL(i))
      h.signal('ready')

      // The list is scrolled to the message, and its place noted before the reply comes
      await h.untilFile('b-opened', 120000)
      const before = await h.until(
        (root) => {
          const bubble = window.mainBubble(root)
          if (!bubble) return null
          bubble.scrollIntoView({ block: 'start' })
          return window.listMetrics(root)
        },
        'the list scrolled to the message',
        { args: [ROOT] }
      )
      h.check(!before.line, 'no line under a message nobody replied to')
      h.signal('a-measured')

      // The reply comes: a line appears under the message, and nothing the eye is on moves
      await h.expect(
        (root) => window.lineOf(root)?.count === '1 reply',
        'a line under the message says "1 reply"',
        { ms: 90000, args: [ROOT] }
      )
      const after = await h.js((root) => window.listMetrics(root), ROOT)
      h.check(
        Math.abs(after.top - before.top) <= 1,
        `the message stays where it was on screen (${before.top} → ${after.top})`
      )
      h.check(after.line.height === 32, `the line is a fixed 32 px (${after.line.height})`)
      h.check(
        after.line.fresh === '1 new' && after.line.faces === 'B',
        `it says what is new, with his face (${JSON.stringify(after.line)})`
      )
      h.check(
        !(await h.js((text) => !!window.mainBubble(text), FIRST)),
        "his reply is not among the room's messages"
      )
      await h.expect(
        (name) =>
          window.roomRow(name)?.querySelector('.badge')?.getAttribute('aria-label') === '1 unread',
        "the room's row counts the reply as unread",
        { args: [ROOM(h)] }
      )

      // The line opens the thread: the message, the reply, and the news is gone
      await h.js((root) => window.lineOf(root).element.click(), ROOT)
      await h.expect(
        (root, first) => {
          const panel = window.threadPanel()
          return (
            panel &&
            !panel.hidden &&
            panel.title === 'Thread' &&
            panel.count === '1 reply' &&
            panel.root === root &&
            panel.replies.join('|') === first
          )
        },
        'the thread opens with the message on top and his reply under it',
        { args: [ROOT, FIRST] }
      )
      await h.expect(
        (root) => window.lineOf(root)?.fresh === '',
        'reading it takes "1 new" off the line',
        { args: [ROOT] }
      )
      const width = await h.js(() => ({
        panel: document.querySelector('#pane-chat .thread').getBoundingClientRect().width,
        token: parseFloat(
          window.getComputedStyle(document.documentElement).getPropertyValue('--side-width')
        )
      }))
      h.check(
        width.panel === width.token,
        `the thread has the room's side-panel width (${width.panel} px, --side-width ${width.token})`
      )
      await h.shot('thread-open')

      // A reply with a mention: '@' lists the room's people, Enter picks bruno
      await h.untilFile('b-away', 120000)
      await h.type(INPUT, '@')
      const people = await h.expect(() => {
        const list = document.querySelector('#pane-chat .thread .mention-list')
        if (!list || list.hidden) return null
        return [...list.querySelectorAll('.mention-list__name')].map((el) => el.textContent)
      }, "'@' in the thread lists the room's people")
      h.check(people.length === 1 && people[0] === BRUNO(h), `the list is bruno (${people})`)
      await h.key(INPUT, 'Enter')
      const value = await h.until(
        (sel, who) => {
          const text = document.querySelector(sel).value
          return text === '@' + who + ' ' ? text : null
        },
        'the mention in the thread field',
        { args: [INPUT, BRUNO(h)] }
      )
      await h.type(INPUT, value + MENTION)
      await h.js((sel) => document.querySelector(sel).requestSubmit(), FORM)
      await h.expect(
        (text) => window.threadPanel()?.replies.some((reply) => reply.endsWith(text)),
        'my reply is in the thread',
        { args: [MENTION] }
      )
      const frame = await h.js(() => window.frameRects())
      h.check(
        await h.js(() => !!document.querySelector('#pane-chat .thread .mention')),
        'with the mention lit'
      )
      h.signal('mentioned')

      // His reply "also to the room" shows in the list too, quoting the message
      await h.untilFile('b-also', 180000)
      await h.expect(
        (text) => window.threadPanel()?.replies.includes(text),
        'his reply is in the thread',
        { ms: 60000, args: [ALSO] }
      )
      await h.expect(
        (text, root) => {
          const bubble = window.mainBubble(text)
          return bubble?.querySelector('.quote__text')?.textContent === root
        },
        'and in the room, quoting the message',
        { args: [ALSO, ROOT] }
      )
      await h.expect(
        (root) => window.lineOf(root)?.count === '3 replies',
        'the line says "3 replies"',
        { args: [ROOT] }
      )
      const again = await h.js(() => window.frameRects())
      h.check(
        JSON.stringify(again) === JSON.stringify(frame),
        `the panel's head and composer didn't move when it came (${JSON.stringify(frame)} → ${JSON.stringify(again)})`
      )

      // Delete his first reply, from the thread (the owner may): "Message deleted" for both
      await h.js((text) => window.hoverThread(text), FIRST)
      await h.until(
        () => !!document.querySelector('#pane-chat .thread .bubble-actions:not([hidden])'),
        'the thread toolbar'
      )
      await h.clickSelector('#pane-chat .thread .bubble-actions button[aria-haspopup="menu"]')
      await h.click('Delete for everyone', { within: '.menu' })
      await h.click('Delete for everyone', { within: '.modal__form' })
      await h.expect(
        () => window.threadPanel()?.gone === 1,
        'his reply in the thread says "Message deleted"'
      )
      await h.expect(
        (root) => window.lineOf(root)?.count === '2 replies',
        'the line counts one less: "2 replies"',
        { args: [ROOT] }
      )
      await h.shot('thread-deleted')
      h.signal('a-deleted')
      await h.untilFile('b-done', 120000)
    },

    async b(h) {
      const notes = listenNotifications(h)
      await pair.guest(h, ROOM(h))
      await h.focus()
      await install(h)
      await h.untilFile('ready')
      await h.expectMessage(ROOT, 60000)
      await h.expectMessage(FILL(FILLERS), 60000)

      // "Reply in thread" from the hover toolbar's More opens the panel
      await h.until(
        (text) => window.hover(text) && !!document.querySelector('.bubble-actions:not([hidden])'),
        `the toolbar on "${ROOT}"`,
        { args: [ROOT] }
      )
      await h.clickSelector('#pane-chat .bubble-actions:not([hidden]) [aria-label="More"]')
      await h.click('Reply in thread', { within: '.menu' })
      await h.expect(
        (root) => {
          const panel = window.threadPanel()
          return (
            panel &&
            !panel.hidden &&
            panel.root === root &&
            panel.replies.length === 0 &&
            panel.empty &&
            panel.composer &&
            panel.also === false
          )
        },
        'the thread opens: the message, no replies yet, a composer and "Also send to the room" off',
        { args: [ROOT] }
      )
      h.signal('b-opened')

      // The reply stays out of the room's list; the message gets its line
      await h.untilFile('a-measured', 120000)
      await h.type(INPUT, FIRST)
      await h.js((sel) => document.querySelector(sel).requestSubmit(), FORM)
      await h.expect(
        (text) => window.threadPanel()?.replies.includes(text),
        'my reply is in the thread',
        { args: [FIRST] }
      )
      h.check(
        !(await h.js((text) => !!window.mainBubble(text), FIRST)),
        "and not in the room's messages"
      )
      await h.expect(
        (root) => window.lineOf(root)?.count === '1 reply',
        'the message has its line: "1 reply"',
        { args: [ROOT] }
      )

      // Away in another room, which I mute: a mention in a thread still notifies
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
        (name) => !!window.roomRow(name)?.querySelector('.room-row__side svg, .badge--muted'),
        'the room shows muted in the list',
        { args: [ROOM(h)] }
      )
      notes.length = 0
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
        "the room's row shows the mention (@) by the unread count",
        { ms: 60000, args: [ROOM(h)] }
      )
      await h.poll(() => notes.length > 0, 'a notification for the mention', 30000)
      const mention = notes.find((note) => note.title.includes('mentioned you'))
      h.check(
        !!mention && mention.title.endsWith(` mentioned you · ${ROOM(h)}`),
        `a mention in a thread notifies in a muted room ("${mention?.title}")`
      )

      // Back in the room: the line has the news; the thread shows the mention, lit
      await h.openRoom(ROOM(h))
      await h.focus() // reading needs the window in front
      await h.expect(
        (root) => {
          const line = window.lineOf(root)
          return line?.count === '2 replies' && line.fresh === '1 new'
        },
        'the line says "2 replies" and "1 new"',
        { ms: 60000, args: [ROOT] }
      )
      await h.js((root) => window.lineOf(root).element.click(), ROOT)
      await h.expect(
        () => !!document.querySelector('#pane-chat .thread .mention--me'),
        'in the thread the mention of me is lit'
      )
      await h.expect((root) => window.lineOf(root)?.fresh === '', 'the news goes once read', {
        args: [ROOT]
      })

      // Also send to the room
      await h.clickSelector(`${THREAD} .thread-also__box`)
      await h.type(INPUT, ALSO)
      await h.js((sel) => document.querySelector(sel).requestSubmit(), FORM)
      await h.expect(
        (text, root) => {
          const bubble = window.mainBubble(text)
          return (
            bubble?.querySelector('.quote__text')?.textContent === root &&
            window.threadPanel()?.replies.includes(text)
          )
        },
        'my reply is in the thread and in the room, quoting the message',
        { args: [ALSO, ROOT] }
      )
      await h.shot('thread-also')
      h.signal('b-also')

      // Ana deleted my first reply
      await h.untilFile('a-deleted', 180000)
      await h.expect(
        () => window.threadPanel()?.gone === 1,
        'my first reply says "Message deleted" in the thread',
        60000
      )
      await h.expect(
        (root) => window.lineOf(root)?.count === '2 replies',
        'the line counts one less: "2 replies"',
        { args: [ROOT] }
      )
      h.signal('b-done')
    },

    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.openRoom(ROOM(h))
      await h.focus()
      await install(h)
      await h.untilMessage(ROOT)
      await h.expect(
        (root) => window.lineOf(root)?.count === '2 replies',
        'after a restart the line still says "2 replies"',
        { ms: 60000, args: [ROOT] }
      )
      await h.js((root) => window.lineOf(root).element.click(), ROOT)
      await h.expect(
        (root, also) => {
          const panel = window.threadPanel()
          return panel?.root === root && panel.replies.includes(also) && panel.gone === 1
        },
        'and the thread is all there: the replies, and the deleted one',
        { args: [ROOT, ALSO] }
      )
    }
  }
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

// Page helpers: the room's list and the thread's panel, as they read on screen
function install(h) {
  return h.js(
    `window.mainBubble = ${mainBubble}; window.lineOf = ${lineOf}; window.listMetrics = ${listMetrics};` +
      ` window.threadPanel = ${threadPanel}; window.hover = ${hover}; window.hoverThread = ${hoverThread};` +
      ` window.frameRects = ${frameRects}; window.roomRow = ${roomRow}; true`
  )
}

function mainBubble(text) {
  return [...document.querySelectorAll('#pane-chat ol.messages .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
  )
}
// The line under a message of the room's list: { element, count, fresh, faces, height }
function lineOf(text) {
  const line = window.mainBubble(text)?.parentElement.querySelector('.thread-line')
  if (!line) return null
  return {
    element: line,
    count: line.querySelector('.thread-line__count').textContent,
    fresh: line.querySelector('.thread-line__new')?.textContent || '',
    faces: [...line.querySelectorAll('.thread-line__faces .avatar')]
      .map((el) => el.getAttribute('aria-label') || el.title || el.textContent)
      .join(','),
    height: Math.round(line.getBoundingClientRect().height)
  }
}
function listMetrics(text) {
  const list = document.querySelector('#pane-chat ol.messages')
  const bubble = window.mainBubble(text)
  const line = window.lineOf(text)
  return {
    top: Math.round(bubble.getBoundingClientRect().top - list.getBoundingClientRect().top),
    scroll: list.scrollTop,
    line: line && { height: line.height, fresh: line.fresh, faces: line.faces }
  }
}
// What the thread's panel shows: { hidden, title, count, root (text), replies (texts), gone,
// empty, composer, also }
function threadPanel() {
  const panel = document.querySelector('#pane-chat .thread')
  if (!panel) return null
  const texts = (group) => group.querySelector('.bubble__text')?.textContent.trim() || ''
  const roots = panel.querySelector('.thread__root')
  const rows = [...panel.querySelectorAll('.thread__content > .group:not(.thread__root)')]
  const bubbles = rows.flatMap((row) => [...row.querySelectorAll('.bubble')])
  return {
    hidden: panel.hidden,
    title: panel.querySelector('.members__title')?.textContent,
    count: panel.querySelector('.members__count')?.textContent,
    root: roots ? texts(roots) : null,
    replies: bubbles.filter((el) => !el.classList.contains('bubble--gone')).map(texts),
    gone: bubbles.filter((el) => el.classList.contains('bubble--gone')).length,
    empty: !!panel.querySelector('.thread__empty'),
    composer: !panel.querySelector('form.composer')?.hidden,
    also: panel.querySelector('.thread-also__box')?.checked
  }
}
function hover(text) {
  const bubble = window.mainBubble(text)
  bubble?.scrollIntoView({ block: 'nearest' })
  bubble?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
  return !!bubble
}
function hoverThread(text) {
  const bubble = [...document.querySelectorAll('#pane-chat .thread .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
  )
  bubble?.scrollIntoView({ block: 'nearest' })
  bubble?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
  return !!bubble
}
// The panel's fixed parts: where its head and its composer are
function frameRects() {
  const box = (sel) => {
    const r = document.querySelector(sel).getBoundingClientRect()
    return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]
  }
  return {
    head: box('#pane-chat .thread .members__head'),
    form: box('#pane-chat .thread form.composer')
  }
}
function roomRow(name) {
  return [...document.querySelectorAll('#sidebar button.room-row')].find(
    (el) => el.querySelector('.room-row__name')?.textContent.trim() === name
  )
}
