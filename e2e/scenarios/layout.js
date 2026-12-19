// the layout doesn't move. A box keeps its size in every state, so nothing below or beside it is
// pushed. This measures the boxes of the renderer before and after each toggle: the address and the
// keys in Settings → Network (revealed, masked again), the buttons whose label changes (Show/Hide,
// Copy → Copied, Copy link → Copied in Add a device), the recovery words revealed, and the note
// lines that stay empty until they're needed. Touch ID is taken out of the way, as the onboarding's
// e2e does, so the words show on a hold. In a call, the bar's More → Breakout rooms brings the
// breakout card into view in the side panel alone: the call's header, stage and bar keep their
// places and nothing scrolls the window, at three window sizes, with ana alone in the call and then
// with bruno in it too; the card's reason wraps, never cut; and More's Captions has its glyph,
// lined up with the others', and says whether it's on. The room's header sits whole in its box (the
// avatar, the name and its line, every button shown) at the top of the room, nothing around it
// scrolled, and the window has nothing to scroll, not even by code: at three window sizes, after
// sending, after a reply's quote takes the list to its message (the list's scrollIntoView, which
// can take the window 16 px down with it, the header's top cut under the title bar), after a long
// paste, with each side panel open and closed, in a room with a picture and after switching rooms.
const { clipboard, ipcMain, screen } = require('electron')

const ROOM = (h) => `Room ${h.tag}`
const PHOTO_ROOM = (h) => `Picture ${h.tag}`
const LINE = (h, n) => `Line ${n} ${h.tag}`
const INPUT = '#pane-chat form.composer textarea.composer__input'
// the room's side panels, by the header's names for them (the Room menu holds those it can't)
const PANELS = ['Search and ask', 'Tasks', 'Decisions', 'Meetings', 'Files', 'Members']
// content sizes the window is set to (the smallest is the window's least, electron/main.js)
const SIZES = [
  [1200, 840],
  [960, 640],
  [720, 520]
]

module.exports = {
  order: 63,
  plan: [['a', 'b']],
  timeout: 540000,
  speech: false,
  roles: {
    async b(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(`Bruno ${h.tag}`, { look: 1 })
      await h.joinRoom(await h.untilFile('invite', 420000), ROOM(h))
      await call.joinFromHeader(60000)
      await call.untilTiles(2, 'ana and me on the stage', 120000)
      h.signal('b-in-call')
      // in the call while ana looks at the breakout card with two people
      await h.untilFile('a-done', 420000)
    },

    async a(h) {
      const settings = require('../lib/settings')(h)
      // The window ana's checks were written for, as the harness places one app alone (bruno's,
      // beside it, would make it half as wide)
      const area = screen.getPrimaryDisplay().workArea
      h.win.setBounds({
        x: area.x,
        y: area.y,
        width: Math.max(720, Math.min(1200, area.width)),
        height: Math.max(520, Math.min(840, area.height))
      })
      await h.signUp(`Layout ${h.tag}`)
      await h.createRoom(`Room ${h.tag}`)

      // ---- Settings → Network: the address and the keys
      await settings.open('Network')
      const net = await h.waitMessage(
        'network',
        (m) => m.ip,
        120000,
        'the worker says what it sees'
      )
      const ipValue = '.net-key[data-key="ip"] .net-key__value'
      const ipToggle = '.net-key[data-key="ip"] .net-key__toggle'
      const masked = await h.expect(
        (sel) => {
          const text = document.querySelector(sel)?.textContent || ''
          return /^•+(\.•+)*$/.test(text) ? text : null
        },
        'the IP address masked',
        { args: [ipValue] }
      )
      // The mask is as long as the value it hides: the box around it keeps its size
      h.check(
        masked.length === net.ip.length,
        `the mask is as long as the address (${masked.length} characters)`
      )

      const before = {
        value: await boxOf(h, ipValue),
        toggle: await boxOf(h, ipToggle),
        keys: await boxOf(h, '.net-keys')
      }
      await h.clickSelector(ipToggle)
      const shown = await h.expect(
        (sel) => {
          const text = document.querySelector(sel)?.textContent || ''
          return text && !text.includes('•') ? text : null
        },
        'the IP address shown',
        { args: [ipValue] }
      )
      h.check(shown === net.ip, 'the address the worker said')
      const after = {
        value: await boxOf(h, ipValue),
        toggle: await boxOf(h, ipToggle),
        keys: await boxOf(h, '.net-keys')
      }
      h.check(same(before.value, after.value), 'the address keeps its box, revealed')
      h.check(same(before.toggle, after.toggle), 'the Show button keeps its width, now Hide')
      h.check(same(before.keys, after.keys), 'the keys keep their box, revealed')

      // Masked again: the same box as before
      await h.clickSelector(ipToggle)
      const hidden = await boxOf(h, ipValue)
      h.check(same(before.value, hidden), 'the address keeps its box, masked again')

      // ---- The test: the button says "Testing…" and the result's line is kept empty
      const testButton = '.net-card .btn--primary'
      const connection = '.net-card'
      const testBefore = await boxOf(h, testButton)
      const cardBefore = await boxOf(h, connection)
      const testing = await h.js((sel) => {
        const button = document.querySelector(sel)
        if (!button) return null
        button.click()
        const box = button.getBoundingClientRect()
        return {
          label: button.textContent.trim(),
          w: Math.round(box.width * 100) / 100,
          h: Math.round(box.height * 100) / 100
        }
      }, testButton)
      h.check(testing && /Testing/.test(testing.label), 'the button saying Testing…')
      h.check(same(testBefore, testing), 'the test button keeps its width while it tests')
      await h.expect(
        () => {
          const line = document.querySelector('.net-test')?.textContent || ''
          return /The network answered|didn’t answer|Not on the network yet/.test(line)
            ? line
            : null
        },
        'a test result',
        60000
      )
      const done = await boxOf(h, connection)
      h.check(same(cardBefore, done), 'the connection card keeps its size, with the result')

      // ---- Settings → Recovery words: the grid keeps its size when the words show
      ipcMain.removeHandler('app:canPromptTouchID')
      ipcMain.handle('app:canPromptTouchID', () => false)
      await settings.open('Recovery words')
      const words = {
        grid: await boxOf(h, '.words__grid'),
        sheet: await boxOf(h, '.words__sheet'),
        card: await boxOf(h, '.words')
      }
      await h.poll(
        () =>
          h.js(async () => {
            if (document.querySelector('.words__sheet.is-shown')) return true
            const reveal = document.querySelector('.words__reveal')
            reveal?.dispatchEvent(
              new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
            )
            await new Promise((resolve) => setTimeout(resolve, 900))
            return !!document.querySelector('.words__sheet.is-shown')
          }),
        'the words to show after holding the button'
      )
      const revealed = {
        grid: await boxOf(h, '.words__grid'),
        sheet: await boxOf(h, '.words__sheet'),
        card: await boxOf(h, '.words')
      }
      h.check(same(words.grid, revealed.grid), 'the words grid keeps its size, revealed')
      h.check(same(words.sheet, revealed.sheet), 'the words sheet keeps its size, revealed')
      h.check(same(words.card, revealed.card), 'the words card keeps its size, revealed')

      // ---- Settings → Devices: Add a device's dialog is one size, and Copy link keeps its width
      // when it says Copied
      await settings.open('Devices')
      await h.click('Add a device', { within: '.set-main' })
      await h.until(() => !!document.querySelector('dialog.dlink svg[role="img"]'), 'the QR code')
      const dialogBefore = await boxOf(h, 'dialog.dlink')
      const copyBefore = await boxOf(h, 'dialog.dlink .trust-qr__copy')
      await h.focus()
      await h.asFront(() => h.click('Copy link', { within: 'dialog.dlink' }))
      await h.expect(
        () =>
          /Copied/.test(document.querySelector('dialog.dlink .trust-qr__copy')?.textContent || ''),
        'Copy link says Copied'
      )
      h.check(
        same(copyBefore, await boxOf(h, 'dialog.dlink .trust-qr__copy')),
        'Copy link keeps its width'
      )
      h.check(same(dialogBefore, await boxOf(h, 'dialog.dlink')), 'the dialog keeps its size')
      // no Cancel link; closing the dialog ends the link nobody used
      await h.clickSelector('dialog.dlink .set-modal__close')
      await h.until(() => !document.querySelector('dialog.dlink'), 'the dialog to close')

      // ---- The room: Copy invite says "Copied" and the header keeps its size
      await settings.close()
      await h.focus()
      const invite = '.invite__copy'
      const header = '.chat-header'
      const chatBefore = { button: await boxOf(h, invite), header: await boxOf(h, header) }
      await h.click('Copy invite', { within: '.chat-header' })
      await h.expect(
        (sel) => {
          const button = document.querySelector(sel)
          return button && /Copied|Couldn/.test(button.textContent) ? button.textContent : null
        },
        'the invite button saying it copied',
        { args: [invite] }
      )
      const chatAfter = { button: await boxOf(h, invite), header: await boxOf(h, header) }
      h.check(same(chatBefore.button, chatAfter.button), 'the Copy invite button keeps its width')
      h.check(same(chatBefore.header, chatAfter.header), 'the header keeps its size')
      await h.shot('layout')

      // ---- the room's header, whole and where it belongs
      const size = await h.js(() => [window.innerWidth, window.innerHeight])
      await roomHeader(h, 'the room as it opened')
      for (const [width, height] of SIZES) {
        await roomHeader(h, await sizeTo(h, width, height))
      }
      await sizeTo(h, size[0], size[1])
      for (let n = 1; n <= 16; n++) await h.sendMessage(LINE(h, n))
      await roomHeader(h, 'after sending')
      await quoteJump(h, LINE(h, 15), `A reply ${h.tag}`)
      await roomHeader(h, 'after a reply’s quote took the list to its message')
      await h.shot('header-after-quote')
      await longPaste(h)
      await roomHeader(h, 'with a long paste in the composer')
      await h.type(INPUT, '')
      await h.expect(
        (sel) => !document.querySelector(sel).closest('form').classList.contains('composer--tall'),
        'the composer back to its one row once the paste is cleared',
        { args: [INPUT] }
      )
      for (const label of PANELS) {
        await h.header(label)
        await h.until(panelIs, `the ${label} panel`, { args: [true] })
        await roomHeader(h, `with ${label} open`)
        await h.header(label)
        await h.until(panelIs, `the ${label} panel closed`, { args: [false] })
      }
      await roomHeader(h, 'with the side panels closed again')
      // a room with a picture, at each size, and a switch between the two rooms
      await h.createRoom(PHOTO_ROOM(h))
      await setPicture(h, PHOTO_ROOM(h), h.fixtures.file('jpeg'))
      await h.click('Save', { within: '.modal-dialog' })
      await h.until(
        () => !!document.querySelector('#pane-chat .chat-header__avatar img.avatar__photo'),
        'the picture in the header'
      )
      await roomHeader(h, 'in a room with a picture')
      for (const [width, height] of SIZES) {
        await roomHeader(h, `${await sizeTo(h, width, height)}, with a picture`)
      }
      await sizeTo(h, size[0], size[1])
      await h.shot('header-picture')
      await h.openRoom(ROOM(h))
      await roomHeader(h, 'after switching rooms')
      await h.openRoom(PHOTO_ROOM(h))
      await roomHeader(h, 'after switching back to the room with a picture')
      await h.openRoom(ROOM(h))

      // ---- the call's More → Breakout rooms, alone, then with bruno
      const call = require('../lib/calls')(h)
      await h.startCall()
      await captionsRow(h)
      for (const [width, height] of SIZES) await breakoutInView(h, call, width, height, 'alone')
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-in-call', 420000)
      await call.untilTiles(2, 'bruno and me on the stage', 120000)
      for (const [width, height] of SIZES) await breakoutInView(h, call, width, height, 'two')
      h.signal('a-done')
      h.win.setContentSize(size[0], size[1])
    }
  }
}

// More's Captions: its glyph, lined up with Breakout rooms', and whether it's on, by its tick and
// its role. The menu is closed again with Escape
async function captionsRow(h) {
  await h.clickSelector('#pane-call .call__overflow')
  const row = await h.until(() => {
    const captions = document.querySelector('.menu .call-more__captions')
    const breakout = document.querySelector('.menu .call-more__breakout')
    if (!captions || !breakout) return null
    const glyph = (row) => row.querySelector('.menu__icon svg')?.getBoundingClientRect()
    const a = glyph(captions)
    const b = glyph(breakout)
    const tick = captions.querySelector('.menu__tick')
    return {
      glyph: !!a,
      lined: !!a && !!b && Math.abs(a.left - b.left) < 0.5,
      role: captions.getAttribute('role'),
      checked: captions.getAttribute('aria-checked'),
      tickAtEnd: !!tick && captions.lastElementChild === tick,
      tickShown: !!tick && window.getComputedStyle(tick).visibility === 'visible'
    }
  }, "the call's More menu")
  h.check(row.glyph && row.lined, 'Captions has its glyph, lined up with Breakout rooms’')
  h.check(
    row.role === 'menuitemcheckbox' &&
      (row.checked === 'true' || row.checked === 'false') &&
      row.tickAtEnd &&
      row.tickShown === (row.checked === 'true'),
    `and says whether it's on: its tick at the row's end (${row.checked})`
  )
  await h.js(() =>
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  )
  await h.until(() => !document.querySelector('.menu'), 'the menu to close')
}

// At one window size: the side panel on another tab and the breakout card folded, then More →
// Breakout rooms. The Agenda tab shows the card open and in view in the panel, while the call's
// header, stage and bar stay where they were and no box around them, the window included, has
// scrolled; the card's reason is whole
async function breakoutInView(h, call, width, height, who) {
  const sized = await sizeTo(h, width, height)
  const at = `${sized}, ${who}`
  await call.tab('agenda')
  await h.js(() => {
    const fold = document.querySelector('#pane-call .agenda-fold--breakout')
    if (fold?.classList.contains('is-open')) fold.querySelector('.disclosure__summary').click()
  })
  await call.tab('transcript')
  const before = await h.js(frameOf)
  await h.clickSelector('#pane-call .call__overflow')
  await h.clickSelector('.menu .call-more__breakout')
  const shown = await h.until(
    () => {
      const tab = document.querySelector('.call-ins__tabs .is-on')?.dataset.panelTab
      const fold = document.querySelector('#pane-call .agenda-fold--breakout')
      const panel = document.querySelector('#pane-call .call-ins')
      if (tab !== 'agenda' || !fold?.classList.contains('is-open') || !panel) return null
      const p = panel.getBoundingClientRect()
      const c = fold.getBoundingClientRect()
      // whole, or its top at the panel's top when it is taller than the panel
      const inView = c.top >= p.top - 1 && (c.bottom <= p.bottom + 1 || c.top <= p.top + 14)
      return inView ? { panel: p.height, card: c.height } : null
    },
    `More → Breakout rooms shows the card in the panel (${at})`,
    { ms: 10000 }
  )
  const after = await h.js(frameOf)
  h.check(
    after.scrolled.length === 0,
    `nothing around the call scrolled, the window included (${at}${after.scrolled.length ? ': ' + after.scrolled.join(', ') : ''})`
  )
  h.check(
    sameRect(before.header, after.header) &&
      sameRect(before.controls, after.controls) &&
      sameRect(before.stage, after.stage),
    `the call's header, stage and bar kept their places (${at})`
  )
  h.check(
    after.header.top >= 0 && after.controls.bottom <= after.inner[1] + 0.5,
    `the header and the bar inside the window (${at})`
  )
  const reason = await h.js(() => {
    const el = document.querySelector('#pane-call .breakout__preview')
    if (!el) return null
    const style = window.getComputedStyle(el)
    const eyebrow = document.querySelector('#pane-call .breakout__eyebrow')
    return {
      text: el.textContent,
      whole: el.scrollWidth <= el.clientWidth + 1 && style.textOverflow !== 'ellipsis',
      wraps: style.whiteSpace !== 'nowrap',
      title: !!eyebrow && eyebrow.scrollWidth <= eyebrow.clientWidth + 1
    }
  })
  h.check(
    !!reason && reason.whole && reason.wraps,
    `the card's reason is whole and wraps: "${reason?.text}" (${at})`
  )
  h.check(!!reason?.title, `and its title, BREAKOUT ROOMS, is whole (${at})`)
  if (who === 'alone') {
    h.check(
      reason?.text === 'Not enough people in the call for that',
      'alone, it says there are not enough people'
    )
  }
  h.log(`panel ${Math.round(shown.panel)} px, card ${Math.round(shown.card)} px (${at})`)
  await h.shot(`breakout-${who}-${sized.replace('×', 'x')}`)
}

// (page code) The call's frame: where its header, stage and bar are, and every box from the
// header up to the page that has scrolled (none should)
function frameOf() {
  const rect = (sel) => {
    const r = document.querySelector(sel)?.getBoundingClientRect()
    return r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null
  }
  const scrolled = []
  const scroller = document.scrollingElement
  if (scroller && (scroller.scrollTop || scroller.scrollLeft)) scrolled.push('the window')
  for (let el = document.querySelector('#pane-call .call__header'); el; el = el.parentElement) {
    if (el.scrollTop || el.scrollLeft) {
      scrolled.push(`${el.tagName.toLowerCase()}.${el.className} ${el.scrollTop}/${el.scrollLeft}`)
    }
  }
  return {
    scrolled,
    header: rect('#pane-call .call__header'),
    controls: rect('#pane-call .call__controls'),
    stage: rect('#pane-call .call__scene'),
    inner: [window.innerWidth, window.innerHeight]
  }
}

// The window's content set to width × height; resolves with the size it got, "W×H" (the one asked
// for, or the one the screen allows once it changed and stopped changing)
async function sizeTo(h, width, height) {
  const prev = await h.js(() => {
    window.__e2eSize = null // the last size seen, from this resize on
    return [window.innerWidth, window.innerHeight]
  })
  h.win.setContentSize(width, height)
  const got = await h.until(
    (w, hh, from) => {
      const now = [window.innerWidth, window.innerHeight]
      const was = window.__e2eSize
      window.__e2eSize = now
      const same = (a, b) => !!a && a[0] === b[0] && a[1] === b[1]
      return same(now, [w, hh]) || (same(was, now) && !same(now, from)) ? now : null
    },
    `the window at ${width}×${height}`,
    { args: [width, height, prev], every: 400 }
  )
  return `${got[0]}×${got[1]}`
}

// The room's header, at `at`. The window has nothing to scroll, and code can't scroll it either (a
// scroll asked of it stays at 0); no box around the header has scrolled; the header is at the top
// of the room's pane, inside the window; and its avatar, its name and line and each button it shows
// sit whole inside it
async function roomHeader(h, at) {
  // (after the panes' redraw: a frame for the layout a resize or a click asked for)
  await h.js(() => new Promise((resolve) => window.requestAnimationFrame(() => resolve(true))))
  const frame = await h.until(headerFrame, `the room's header (${at})`)
  h.check(
    frame.room === 0 && !frame.moved,
    `nothing scrolls the window (${at}${frame.room ? `: ${frame.room} px to scroll` : ''}${frame.moved ? ', and code scrolled it' : ''})`
  )
  h.check(
    frame.scrolled.length === 0,
    `nothing around the room's header scrolled (${at}${frame.scrolled.length ? ': ' + frame.scrolled.join(', ') : ''})`
  )
  h.check(
    frame.atTop && frame.cut.length === 0,
    `the header's avatar, name and buttons sit whole in it, at the top (${at}${frame.atTop ? '' : `: its top at ${frame.top}`}${frame.cut.length ? ': ' + frame.cut.join(', ') : ''})`
  )
}

// (page code) What roomHeader checks, measured before the window is asked to scroll (then put
// back where it was)
function headerFrame() {
  const pane = document.getElementById('pane-chat')
  const header = pane?.querySelector('.chat-header')
  if (!header || pane.dataset.state !== 'room' || header.getClientRects().length === 0) return null
  const shown = (el) =>
    !!el && el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden'
  const box = header.getBoundingClientRect()
  const parts = [
    ['the avatar', header.querySelector('.chat-header__avatar .avatar')],
    ['the name', header.querySelector('.chat-header__name')],
    ['its line', header.querySelector('.chat-header__meta')],
    ...[...header.querySelectorAll('.chat-header__actions > *')]
      .filter(shown)
      .map((el) => [el.getAttribute('aria-label') || el.className, el])
  ]
  const cut = []
  for (const [name, el] of parts) {
    if (!shown(el)) {
      cut.push(`${name} not shown`)
      continue
    }
    const r = el.getBoundingClientRect()
    if (r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5 || r.top < -0.5) {
      cut.push(
        `${name} at ${r.top.toFixed(1)}–${r.bottom.toFixed(1)} of ${box.top.toFixed(1)}–${box.bottom.toFixed(1)}`
      )
    }
  }
  const scrolled = []
  for (let el = header.parentElement; el; el = el.parentElement) {
    if (el.scrollTop || el.scrollLeft) {
      scrolled.push(`${el.tagName.toLowerCase()}.${el.className} ${el.scrollTop}/${el.scrollLeft}`)
    }
  }
  const page = document.scrollingElement
  if (page.scrollTop || page.scrollLeft) scrolled.push(`the window ${page.scrollTop}`)
  const room = Math.max(0, page.scrollHeight - page.clientHeight)
  const top = Math.round(box.top * 10) / 10
  const atTop = Math.abs(box.top - pane.getBoundingClientRect().top) <= 0.5 && box.top >= -0.5
  // code asking the window to scroll: it stays where it was
  const was = page.scrollTop
  page.scrollTop = was + 64
  const moved = page.scrollTop !== was
  page.scrollTop = was
  return { room, moved, scrolled, top, atTop, cut }
}

// (page code) Whether one of the room's side panels is open, as `open` says
function panelIs(open) {
  const any = [...document.querySelectorAll('#pane-chat .chat-body > aside')].some(
    (el) => !el.hidden && el.getClientRects().length > 0
  )
  return any === open
}

// A reply to `text` from its toolbar, then a click on the reply's quote: the list goes to the
// message (messages.js, its scrollIntoView) and lights it
async function quoteJump(h, text, reply) {
  await h.until(
    (want) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
        (el) => el.querySelector('.bubble__text')?.textContent.trim() === want
      )
      bubble?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      return !!bubble && !!document.querySelector('#pane-chat .bubble-actions:not([hidden])')
    },
    `the toolbar on "${text}"`,
    { args: [text] }
  )
  await h.click('Reply', { within: '#pane-chat .bubble-actions' })
  await h.sendMessage(reply)
  await h.expect(
    (from, to) => {
      const bubbles = [...document.querySelectorAll('#pane-chat .bubble[data-id]')]
      const of = (want) =>
        bubbles.find((el) => el.querySelector('.bubble__text')?.textContent.trim() === want)
      const quote = of(from)?.querySelector('.quote')
      if (!quote) return false
      quote.click()
      return !!of(to)?.classList.contains('bubble--flash')
    },
    'a reply’s quote takes the list to its message',
    { args: [reply, text] }
  )
}

// A real paste of 40 lines into the room's composer: the field grows to its most
async function longPaste(h) {
  const lines = Array.from({ length: 40 }, (_, i) => `Pasted line ${i + 1} of a long note`)
  await h.focus()
  await h.js((sel) => document.querySelector(sel).focus(), INPUT)
  await clipboard.writeText(lines.join('\n'))
  h.win.webContents.paste()
  await h.expect(
    (sel, count) => {
      const field = document.querySelector(sel)
      return (
        field.value.split('\n').length === count &&
        field.closest('form').classList.contains('composer--tall')
      )
    },
    'the long paste in the composer, grown',
    { args: [INPUT, lines.length] }
  )
}

// The room's picture, from its menu in the sidebar: the system's file dialog, which DevTools
// intercepts to pick `file` as a person would (room-photo.js), then the preview's dialog
async function setPicture(h, name, file) {
  const dbg = h.win.webContents.debugger
  if (!dbg.isAttached()) dbg.attach('1.3')
  await dbg.sendCommand('Page.enable')
  await dbg.sendCommand('Page.setInterceptFileChooserDialog', { enabled: true })
  const opened = new Promise((resolve) => {
    const onmessage = (event, method, params) => {
      if (method !== 'Page.fileChooserOpened') return
      dbg.removeListener('message', onmessage)
      resolve(params)
    }
    dbg.on('message', onmessage)
  })
  await h.until(
    (want) => {
      // (a menu without it yet, before the members list came, goes as the next one opens)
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
      const found = [...document.querySelectorAll('.menu .menu__item')].find(
        (el) => el.textContent === 'Set a picture'
      )
      found?.click()
      if (!found) {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      }
      return !!found
    },
    `Set a picture in the menu of ${name}`,
    { ms: 60000, args: [name] }
  )
  const { backendNodeId } = await Promise.race([
    opened,
    new Promise((resolve, reject) =>
      setTimeout(() => reject(new Error('no file dialog opened')), 15000)
    )
  ])
  await dbg.sendCommand('DOM.setFileInputFiles', { files: [file], backendNodeId })
  await dbg.sendCommand('Page.setInterceptFileChooserDialog', { enabled: false })
  await h.until(
    () => !!document.querySelector('.modal-dialog .room-photo__preview img.avatar__photo'),
    'the picture’s preview'
  )
}

function sameRect(a, b) {
  return (
    !!a &&
    !!b &&
    ['top', 'bottom', 'left', 'right'].every((side) => Math.abs(a[side] - b[side]) <= 0.5)
  )
}

// The box of an element, in pixels
function boxOf(h, selector) {
  return h.js((sel) => {
    const element = document.querySelector(sel)
    if (!element) return null
    const box = element.getBoundingClientRect()
    return { w: Math.round(box.width * 100) / 100, h: Math.round(box.height * 100) / 100 }
  }, selector)
}

// The same box, within half a pixel
function same(a, b) {
  return !!a && !!b && Math.abs(a.w - b.w) <= 0.5 && Math.abs(a.h - b.h) <= 0.5
}
