// Links open in the browser. shell.openExternal is faked (h.fakeBrowser), so no browser opens and
// the main process says exactly what it was asked to open. ana sends a message with two links and
// three texts that look like links but aren't http or https (javascript:, file:, data:): only the
// two are links, each with its full address as its tooltip and left to right, and the message's
// text is unchanged. A real click on the first asks first ("Open this link?" with its address;
// Cancel opens nothing), and with Don't ask again ticked Open opens exactly it, the next ones at
// once until Settings turns asking back on; a drag inside the second selects its text and opens
// nothing; Enter on the second opens it. The window can't make main open anything else:
// javascript:, file:, data: and a link with a password come back false and nothing opens. The
// message's thread shows the same link, which opens the same. A link's preview card opens its link
// from its picture, site and title, and its Copy link button opens nothing. In a secure room a link
// stays text: nothing in it is a link, a click on it opens nothing, and main refuses to open
// anything while the room is on screen.
const pair = require('../lib/pair')

const ROOM = (h) => `Links out ${h.tag}`
const SECURE = (h) => `Links vault ${h.tag}`
const ONE = 'https://example.com/one'
const TWO = 'https://example.org/two'
const CARD = 'https://en.wikipedia.org/wiki/Capybara' // a real page, as link-preview.js's
const TEXT = (h) =>
  `Read ${ONE}, then (${TWO}). Not these: javascript:alert(1) file:///etc/passwd data:text/html,hi ${h.tag}`
const CARD_TEXT = (h) => `The card ${CARD} ${h.tag}`
const SECRET = (h) => `Only here https://example.com/secret ${h.tag}`
const INPUT = '#pane-chat form.composer textarea.composer__input'
const BAR = '#pane-chat form.composer .link-bar'

module.exports = {
  order: 37,
  plan: [['ana']],
  timeout: 300000,
  speech: false,
  roles: {
    async ana(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      // Link previews are off until a person turns them on: the card below needs them
      await require('../lib/settings')(h).linkPreviews(true)
      await h.focus()
      const opened = h.fakeBrowser()
      await h.js(`window.bubbleOf = ${bubbleOf}; true`)

      // Only http and https become links, every one of them
      await h.sendMessage(TEXT(h))
      const shown = await h.expect(
        (text) => {
          const bubble = window.bubbleOf(text)
          if (!bubble) return null
          const links = [...bubble.querySelectorAll('.bubble__text [data-link]')]
          return {
            text: bubble.querySelector('.bubble__text').textContent,
            links: links.map((a) => ({
              href: a.dataset.link,
              role: a.getAttribute('role'),
              tab: a.tabIndex,
              title: a.title,
              dir: a.dir,
              text: a.textContent,
              cls: a.className
            }))
          }
        },
        'the message with its links',
        { args: [TEXT(h)] }
      )
      const textId = await idOf(h, TEXT(h))
      h.check(shown.text === TEXT(h), 'the message’s text is as it was typed')
      h.check(
        JSON.stringify(shown.links.map((link) => link.href)) === JSON.stringify([ONE, TWO]),
        `the two http(s) links and nothing else are links (${JSON.stringify(shown.links)})`
      )
      h.check(
        shown.links.every(
          (link) =>
            link.title === link.href &&
            link.text === link.href &&
            link.dir === 'ltr' &&
            link.cls === 'msg-link' &&
            link.role === 'link' &&
            link.tab === 0
        ),
        'each shows its full address as its tooltip, left to right'
      )

      // A click asks first: "Open this link?" shows the host over the whole address, Cancel has the
      // focus, and nothing opens until Open
      const ask = async () => {
        await pair.mouse(h, linkSelector(textId, 0), { what: 'the first link' })
        return await h.expect(() => {
          const dialog = document.querySelector('.modal-dialog.link-ask')
          if (!dialog) return null
          return {
            host: dialog.querySelector('.link-ask__host')?.textContent,
            url: dialog.querySelector('.link-ask__url')?.textContent,
            box: !!dialog.querySelector('#link-ask-again'),
            focused: document.activeElement?.textContent
          }
        }, 'Open this link? with its address')
      }
      const dialog = await ask()
      h.check(
        dialog.host === 'example.com' && dialog.url === ONE && dialog.box,
        `it shows the host over the whole address, and Don’t ask again (${JSON.stringify(dialog)})`
      )
      await h.sleep(300)
      h.check(opened().length === 0, 'and nothing opened yet')
      await h.click('Cancel', { within: '.link-ask' })
      await h.until(() => !document.querySelector('.link-ask'), 'the dialog to close')
      await h.sleep(300)
      h.check(opened().length === 0, 'Cancel opened nothing')
      // Asked again: Don't ask again, then Open opens exactly that link
      await ask()
      await h.js(() => document.getElementById('link-ask-again').click())
      await h.click('Open', { within: '.link-ask' })
      await h.poll(() => opened().length === 1, 'the browser asked for the first link', 10000)
      h.check(opened()[0] === ONE, `main opened exactly ${ONE} (${opened()[0]})`)

      // A drag inside the second link selects its text, and opens nothing
      const box = await h.js(
        (sel) => {
          const a = document.querySelector(sel)
          a.scrollIntoView({ block: 'center' })
          const r = a.getClientRects()[0] // its first line, if it wraps
          window.__selected = ''
          document.addEventListener('selectionchange', () => {
            const now = String(window.getSelection())
            if (now.length > window.__selected.length) window.__selected = now
          })
          return { left: r.left, right: r.right, y: r.top + r.height / 2 }
        },
        linkSelector(textId, 1)
      )
      await h.focus() // a real pointer needs the front window (macOS)
      await h.sleep(300)
      const contents = h.win.webContents
      const y = Math.round(box.y)
      const from = Math.round(box.left + 3)
      const to = Math.round(box.right - 3)
      contents.sendInputEvent({ type: 'mouseMove', x: from, y })
      contents.sendInputEvent({ type: 'mouseDown', x: from, y, button: 'left', clickCount: 1 })
      for (let x = from; x <= to; x += 6) {
        contents.sendInputEvent({
          type: 'mouseMove',
          x,
          y,
          button: 'left',
          modifiers: ['leftButtonDown']
        })
        await h.sleep(20)
      }
      contents.sendInputEvent({ type: 'mouseUp', x: to, y, button: 'left', clickCount: 1 })
      await h.sleep(800)
      const selected = await h.js(() => window.__selected)
      h.check(
        selected.length > 4 && TWO.includes(selected),
        `the drag selected the link's text (${JSON.stringify(selected)})`
      )
      h.check(opened().length === 1, 'and opened nothing')
      h.check(
        await h.js((sel) => document.querySelector(sel).tabIndex === 0, linkSelector(textId, 1)),
        'the link is still reached by Tab'
      )
      await h.js(() => window.getSelection().removeAllRanges())

      // Enter on the focused link opens it
      await h.js((sel) => document.querySelector(sel).focus(), linkSelector(textId, 1))
      contents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
      contents.sendInputEvent({ type: 'char', keyCode: 'Return' })
      contents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
      await h.poll(() => opened().length === 2, 'the browser asked for the second link', 10000)
      h.check(opened()[1] === TWO, `Enter opened exactly ${TWO} (${opened()[1]})`)

      // Main opens nothing else, whatever the window asks
      const refused = await h.js(async () => {
        const out = []
        for (const link of [
          'javascript:alert(1)',
          'file:///etc/passwd',
          'data:text/html,hi',
          'https://ana:secret@example.com/',
          'capy://open',
          42
        ]) {
          out.push(await window.bridge.openLink(link))
        }
        return out
      })
      h.check(
        refused.every((answer) => answer === false),
        `javascript:, file:, data:, a password and another scheme are refused (${JSON.stringify(refused)})`
      )
      await h.sleep(300)
      h.check(opened().length === 2, 'and nothing opened')

      // The thread shows the same link, which opens the same
      await h.js((text) => {
        const bubble = window.bubbleOf(text)
        bubble.focus()
        bubble.dispatchEvent(new window.KeyboardEvent('keydown', { key: 't', bubbles: true }))
      }, TEXT(h))
      const inThread = '#pane-chat .thread .bubble .msg-link'
      await h.until((sel) => !!document.querySelector(sel), 'the link in the thread', {
        args: [inThread]
      })
      await pair.mouse(h, inThread, { what: 'the link in the thread' })
      await h.poll(() => opened().length === 3, 'the browser asked for the thread’s link', 10000)
      h.check(opened()[2] === ONE, `the thread’s link opened ${ONE} (${opened()[2]})`)
      await h.js(() =>
        document
          .querySelector('#pane-chat .thread')
          .dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      )

      // A preview card opens its link; its Copy link button doesn't
      await h.type(INPUT, CARD_TEXT(h))
      await h.until(
        (sel) => document.querySelector(sel).dataset.state === 'ready',
        'the card of the page over the composer',
        { ms: 60000, args: [BAR] }
      )
      await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
      await h.untilMessage(CARD_TEXT(h))
      const card = await h.expect(
        (text) => {
          const open = window.bubbleOf(text)?.querySelector('.link-card .link-card__open')
          if (!open) return null
          return {
            href: open.dataset.link,
            title: open.title,
            holds:
              !!open.querySelector('.link-card__title') && !!open.querySelector('.link-card__site'),
            copy: !!window.bubbleOf(text).querySelector('.link-card__copy')
          }
        },
        'the message’s card, its site and title a link',
        { args: [CARD_TEXT(h)] }
      )
      h.check(
        card.href === CARD && card.title === CARD && card.holds,
        'the card opens its own link'
      )
      const cardId = await idOf(h, CARD_TEXT(h))
      const before = opened().length
      await pair.mouse(h, cardSelector(cardId, '.link-card__title'), {
        what: 'the card’s title'
      })
      await h.poll(
        () => opened().length === before + 1,
        'the browser asked for the card’s link',
        10000
      )
      h.check(opened()[before] === CARD, `the card opened exactly ${CARD} (${opened()[before]})`)
      if (card.copy) {
        await pair.mouse(h, cardSelector(cardId, '.link-card__copy'), {
          what: 'the card’s Copy link'
        })
        await h.sleep(600)
        h.check(opened().length === before + 1, 'Copy link opened nothing')
      }

      // Don't ask again is undone in Settings → Privacy & security: the next link asks again
      const settings = require('../lib/settings')(h)
      await settings.open('Privacy & security')
      await settings.turn('Ask before opening links', true)
      await settings.close()
      await pair.mouse(h, linkSelector(textId, 0), { what: 'the first link again' })
      await h.until(() => !!document.querySelector('.link-ask'), 'Open this link? again')
      await h.click('Cancel', { within: '.link-ask' })

      // A secure room lets nothing out: its links stay text, and main opens nothing
      await h.newRoomMenu('Create a secure room')
      await h.until(() => !!document.getElementById('create-capacity'), 'the secure room dialog')
      await h.type('#create-name', SECURE(h))
      await h.clickSelector('.modal-dialog button[type=submit].btn--primary')
      await h.roomOpen(SECURE(h))
      await h.sendMessage(SECRET(h))
      const secure = await h.expect(
        (text) => {
          const bubble = window.bubbleOf(text)
          if (!bubble) return null
          return {
            links: bubble.querySelectorAll('a, [data-link], [role=link]').length,
            text: bubble.querySelector('.bubble__text').textContent
          }
        },
        'the secure room’s message',
        { args: [SECRET(h)] }
      )
      h.check(
        secure.links === 0 && secure.text === SECRET(h),
        'in a secure room the link is plain text'
      )
      const already = opened().length
      await pair.mouse(
        h,
        `#pane-chat .bubble[data-id="${await idOf(h, SECRET(h))}"] .bubble__text`,
        {
          fx: 0.8,
          what: 'the secure room’s link text'
        }
      )
      const asked = await h.js(() => window.bridge.openLink('https://example.com/secret'))
      await h.sleep(600)
      h.check(asked === false, 'main refuses to open a link while a secure room is on screen')
      h.check(opened().length === already, 'and nothing opened from the secure room')
    }
  }
}

// The bubble whose text is exactly `text`, in the room's list
function bubbleOf(text) {
  return [...document.querySelectorAll('#pane-chat ol.messages .bubble[data-id]')].find(
    (b) => b.querySelector('.bubble__text')?.textContent === text
  )
}

function idOf(h, text) {
  return h.until((t) => window.bubbleOf(t)?.dataset.id || null, `the id of "${text}"`, {
    args: [text]
  })
}

// The n-th link of the room's bubble with this id, as a selector pair.mouse takes
function linkSelector(id, n) {
  return `#pane-chat ol.messages .bubble[data-id="${id}"] .msg-link:nth-of-type(${n + 1})`
}

// A part of the card of the room's bubble with this id
function cardSelector(id, part) {
  return `#pane-chat ol.messages .bubble[data-id="${id}"] ${part}`
}
