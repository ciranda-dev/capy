// Where a room opens, and how a photo fits the viewer. Ana fills a room with messages, a tall phone
// screenshot (1080×2400), a wide picture (2400×1080), two photos side by side and the cards of two
// calls; Bruno, in the room, writes while she is in another room, and the room opens at its NEW
// MESSAGES line, a third of the way down, and keeps it there; then her newest message goes last.
// The viewer fits each picture whole under its bar, the tall one by its height and the wide one by
// its width, again after the window changes size, and zooms out from there (the − button, the
// wheel) to a little under fit and back. The room opens at its newest message, also from another
// room and once the photos on screen have loaded, with no jump-down arrow until she scrolls up
// herself. Ana quits Capy and opens it again: the room, which opens behind the splash, is at its
// newest message too, and switching rooms keeps it so
const fs = require('fs')
const path = require('path')
const { nativeImage } = require('electron')
const pair = require('../lib/pair')
const kit = require('../lib/kit')

const ROOM = (h) => `Scroll ${h.tag}`
const OTHER = (h) => `Elsewhere ${h.tag}`
const NEWEST = 'The newest message, at the bottom'
const UNREAD = 'The last one Bruno wrote'
const LIST = '#pane-chat ol.messages'

module.exports = {
  order: 31,
  plan: [['a', 'b'], ['a-again']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(OTHER(h))
      await h.sendMessage('Nothing much here')
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined', 240000)
      await pair.online(h)
      await h.focus() // what she sees is read, so what Bruno writes while she is away is unread
      const tall = path.join(h.work, 'tall.png')
      const wide = path.join(h.work, 'wide.png')
      picture(tall, 1080, 2400)
      picture(wide, 2400, 1080)

      for (let i = 1; i <= 14; i++) await h.sendMessage(`Line ${i} of the history`)
      await kit.sendFiles(h, [tall])
      for (let i = 15; i <= 20; i++) await h.sendMessage(`Line ${i} of the history`)
      await h.startCall()
      await h.leaveCall()
      await h.roomOpen(ROOM(h))
      await kit.sendFiles(h, [wide])
      await h.sendMessage('Between the calls')
      await h.startCall()
      await h.leaveCall()
      await h.roomOpen(ROOM(h))
      await h.until(
        () => document.querySelectorAll('#pane-chat li.call-card').length >= 2,
        'the two calls have their cards in the room',
        60000
      )
      await kit.sendFiles(h, [h.fixtures.file('png'), h.fixtures.file('jpeg')])

      // Unread: Bruno writes while Ana is in another room
      await h.openRoom(OTHER(h))
      h.signal('away')
      await h.untilFile('sent', 240000)
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await h.poll(
        () => [...kit.messagesOf(h, roomId).values()].some((m) => m.text === UNREAD),
        "Bruno's messages here",
        120000
      )
      await h.openRoom(ROOM(h))
      await atDivider(h, 'the room opens at its NEW MESSAGES line, a third of the way down')
      await h.sleep(1500)
      await atDivider(h, 'and keeps it there while what is above takes its size')
      await h.shot('new-messages')

      await h.sendMessage(NEWEST)
      await photosLoaded(h)
      h.signal('read') // Bruno's photo is here
      await atNewest(h, 'after sending, the room is at its newest message')

      await viewer(h, 'tall.png', 'tall')
      await viewer(h, 'wide.png', 'wide')

      // Another room and back: it opens at its newest message, and stays there while what is
      // above it takes its size
      await h.openRoom(OTHER(h))
      await h.openRoom(ROOM(h))
      await photosLoaded(h)
      await atNewest(h, 'opened from another room, the room is at its newest message')
      await h.shot('room-opened')
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.untilFile('away', 300000)
      for (let i = 1; i <= 12; i++) await h.sendMessage(`Unread ${i}, from Bruno`)
      await kit.sendFiles(h, [h.fixtures.file('jpeg')])
      await h.sendMessage(UNREAD)
      h.signal('sent')
      await h.untilFile('read', 300000) // online until Ana has his photo
    },

    async 'a-again'(h) {
      // Where the room was drawn first: behind the splash, before the window was handed over
      await h.js(() => {
        const look = () => {
          const list = document.querySelector('#pane-chat ol.messages')
          if (window.__firstRows || !list?.querySelector('.bubble')) return
          window.__firstRows = {
            view: document.getElementById('app').dataset.view || null,
            height: list.clientHeight
          }
        }
        look()
        new window.MutationObserver(look).observe(document.body, { childList: true, subtree: true })
      })
      h.check((await h.booted()) === 'main', 'Capy opens again, signed in')
      await h.roomOpen(ROOM(h))
      await h.untilMessage(NEWEST)
      const first = await h.js(() => window.__firstRows)
      h.log(`the room was first drawn with the view ${first?.view} and a ${first?.height} px list`)
      await photosLoaded(h)
      await atNewest(h, 'opened again, the room is at its newest message')
      await h.shot('reopened')

      await h.openRoom(OTHER(h))
      await h.openRoom(ROOM(h))
      await photosLoaded(h)
      await atNewest(h, 'and from another room again')

      // Scrolled up by the reader: the arrow shows, and the list stays where they put it
      const box = await h.js((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect()
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
      }, LIST)
      await h.focus()
      const wc = h.win.webContents
      wc.sendInputEvent({ type: 'mouseMove', ...box })
      for (let i = 0; i < 6; i++) {
        wc.sendInputEvent({
          type: 'mouseWheel',
          ...box,
          deltaX: 0,
          deltaY: 120,
          wheelTicksY: 1,
          hasPreciseScrollingDeltas: true
        })
        await h.sleep(60)
      }
      const gapNow = (sel) => {
        const list = document.querySelector(sel)
        const gap = list.scrollHeight - list.scrollTop - list.clientHeight
        const jump = document.querySelector('#pane-chat .jump')
        return gap > 100 && !jump.hidden && { gap: Math.round(gap) }
      }
      let up = await h.until(gapNow, 'the list scrolled up by the wheel, with the arrow', {
        ms: 10000,
        args: [LIST]
      })
      // (the wheel's scroll is animated: where it ends is where the reader put it)
      for (let i = 0; i < 20; i++) {
        await h.sleep(250)
        const next = await h.js(gapNow, LIST)
        if (next && next.gap === up.gap) break
        up = next || up
      }
      await h.sleep(1500)
      const still = await h.js((sel) => {
        const list = document.querySelector(sel)
        return Math.round(list.scrollHeight - list.scrollTop - list.clientHeight)
      }, LIST)
      h.check(
        Math.abs(still - up.gap) < 4,
        `scrolled up, the room stays where the reader put it (${up.gap} px, then ${still} px from the bottom), with the jump-down arrow`
      )
      await h.clickSelector('#pane-chat .jump')
      await atNewest(h, 'the arrow goes back to the newest message')
    }
  }
}

// A PNG of `width` × `height`, a gradient so it isn't one colour
function picture(file, width, height) {
  const bitmap = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      bitmap[i] = Math.floor((x / width) * 255)
      bitmap[i + 1] = Math.floor((y / height) * 255)
      bitmap[i + 2] = 150
      bitmap[i + 3] = 255
    }
  }
  fs.writeFileSync(file, nativeImage.createFromBitmap(bitmap, { width, height }).toPNG())
}

// Every photo the open room has on screen has its full picture drawn (a message's photos come
// only while their bubble is on screen, so the ones far above stay their previews), at least one
function photosLoaded(h) {
  return h.until(
    (sel) => {
      const list = document.querySelector(sel)
      const view = list.getBoundingClientRect()
      const images = [...list.querySelectorAll('.files-cell__img')].filter((img) => {
        const box = img.closest('.files-cell').getBoundingClientRect()
        return box.bottom > view.top && box.top < view.bottom
      })
      return (
        images.length >= 1 &&
        images.every(
          (img) =>
            !img.hidden && img.complete && img.naturalWidth > 0 && !img.matches('.is-preview')
        )
      )
    },
    'the photos on screen loaded',
    { ms: 60000, args: [LIST] }
  )
}

// The NEW MESSAGES line a third of the way down the list, the list not at its bottom
async function atDivider(h, what) {
  const state = await h.until(
    (sel) => {
      const list = document.querySelector(sel)
      const line = list.querySelector('.new-divider')
      if (!line || !list.clientHeight) return false
      return {
        top: Math.round(line.getBoundingClientRect().top - list.getBoundingClientRect().top),
        want: Math.round(list.clientHeight / 3),
        gap: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight)
      }
    },
    'the NEW MESSAGES line',
    { ms: 30000, args: [LIST] }
  )
  h.check(
    Math.abs(state.top - state.want) <= 4 && state.gap > 8,
    `${what} (${state.top} px down, a third is ${state.want}, ${state.gap} px over the bottom)`
  )
}

// The list is at its bottom, the newest message in view, and no jump-down arrow
async function atNewest(h, what) {
  const read = () =>
    h.js(
      (sel, newest) => {
        const list = document.querySelector(sel)
        const view = list.getBoundingClientRect()
        const bubble = [...list.querySelectorAll('.bubble')].find((el) =>
          el.querySelector('.bubble__text')?.textContent.trim().startsWith(newest)
        )
        const box = bubble?.getBoundingClientRect()
        return {
          gap: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight),
          top: Math.round(list.scrollTop),
          height: list.scrollHeight,
          shown: !!box && box.top >= view.top - 1 && box.bottom <= view.bottom + 1,
          jump: !document.querySelector('#pane-chat .jump').hidden
        }
      },
      LIST,
      NEWEST
    )
  let state = await read()
  // what loads above settles within a moment; give it one before the verdict
  for (let i = 0; i < 10 && !(state.gap <= 8 && state.shown && !state.jump); i++) {
    await h.sleep(300)
    state = await read()
  }
  h.check(
    state.gap <= 8 && state.shown && !state.jump,
    `${what} (${state.gap} px from the bottom, scrollTop ${state.top} of ${state.height}, newest ${state.shown ? 'in view' : 'out of view'}, arrow ${state.jump ? 'shown' : 'hidden'})`
  )
}

// The viewer on a picture of the room: whole under its bar, the smaller of the two scales; the −
// button and the wheel take it under fit, to its floor, and the level brings it back; the same
// after the window changes size
async function viewer(h, name, shape) {
  await h.js(
    (sel, file) => document.querySelector(`${sel} .files-cell[title="${file}"]`).click(),
    LIST,
    name
  )
  await h.until(
    (file) => {
      const img = document.querySelector('.viewer .viewer__img')
      return (
        img?.naturalWidth > 0 &&
        document.querySelector('.viewer__name')?.textContent === file &&
        document.querySelector('.viewer.is-ready')
      )
    },
    `the viewer opens ${name}`,
    { ms: 30000, args: [name] }
  )
  const measure = () =>
    h.js(() => {
      const frame = document.querySelector('.viewer__picture').getBoundingClientRect()
      const bar = document.querySelector('.viewer__bar').getBoundingClientRect()
      const img = document.querySelector('.viewer__img')
      const drawn = img.getBoundingClientRect()
      const off = (sel) => document.querySelector(sel).disabled
      return {
        frame: { w: frame.width, h: frame.height, left: frame.left, top: frame.top },
        bar: bar.bottom,
        img: { w: drawn.width, h: drawn.height, top: drawn.top, bottom: drawn.bottom },
        fit: { w: img.offsetWidth, h: img.offsetHeight },
        natural: { w: img.naturalWidth, h: img.naturalHeight },
        level: document.querySelector('.viewer__zoom').textContent,
        outOff: off('.viewer__tool[aria-label="Zoom out"]'),
        levelOff: off('.viewer__zoom'),
        window: window.innerHeight
      }
    })
  const fits = (v) => {
    const inside =
      v.img.w <= v.frame.w + 1 &&
      v.img.h <= v.frame.h + 1 &&
      v.img.top >= v.bar - 1 &&
      v.img.bottom <= v.window
    // the side that limits it fills the frame: the height for a tall picture, the width for a
    // wide one
    const full = shape === 'tall' ? v.img.h >= v.frame.h - 2 : v.img.w >= v.frame.w - 2
    const level = Math.round((v.fit.w / v.natural.w) * 100) + '%'
    return inside && full && v.level === level
  }
  const said = (v) =>
    `${Math.round(v.img.w)}×${Math.round(v.img.h)} in ${Math.round(v.frame.w)}×${Math.round(v.frame.h)}, ${v.level}`
  let v = await measure()
  h.check(fits(v), `the ${shape} picture opens whole under the bar (${said(v)})`)
  h.check(!v.outOff && v.levelOff, 'at fit, zoom out is on and the level is only a reading')
  await h.shot(`viewer-${shape}`)

  const tool = async (selector) => {
    await pair.mouse(h, selector)
    await h.sleep(350)
    return measure()
  }
  const fitWidth = v.img.w
  v = await tool('.viewer__tool[aria-label="Zoom out"]')
  h.check(
    v.img.w < fitWidth - 2 && !v.levelOff,
    `the − button makes it smaller than fit (${said(v)})`
  )
  for (let i = 0; i < 8 && !v.outOff; i++) v = await tool('.viewer__tool[aria-label="Zoom out"]')
  h.check(
    v.outOff && Math.abs(v.img.w - fitWidth / 2) < 3,
    `zoom out stops at half the fit, and turns itself off there (${said(v)})`
  )
  v = await tool('.viewer__zoom')
  h.check(fits(v) && v.levelOff, `the level goes back to fit (${said(v)})`)

  // The wheel zooms out too, from fit
  const point = {
    x: Math.round(v.frame.left + v.frame.w / 2),
    y: Math.round(v.frame.top + v.frame.h / 2)
  }
  const wc = h.win.webContents
  wc.sendInputEvent({ type: 'mouseMove', ...point })
  for (let i = 0; i < 3; i++) {
    wc.sendInputEvent({
      type: 'mouseWheel',
      ...point,
      deltaX: 0,
      deltaY: -120, // the page sees +120: down, zooming out
      wheelTicksY: 1,
      hasPreciseScrollingDeltas: true
    })
    await h.sleep(120)
  }
  await h.sleep(250)
  v = await measure()
  h.check(v.img.w < fitWidth - 2, `the wheel zooms out under fit too (${said(v)})`)
  await h.key('.viewer', '0')
  await h.sleep(300)

  // A smaller window: it fits again
  const [width, height] = h.win.getSize()
  h.win.setSize(width - 120, height - 160)
  await h.sleep(600)
  v = await measure()
  h.check(fits(v), `after the window shrinks it fits whole again (${said(v)})`)
  h.win.setSize(width, height)
  await h.sleep(600)
  v = await measure()
  h.check(fits(v), `and after it grows back (${said(v)})`)

  await h.js(() =>
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  )
  await h.until(() => !document.querySelector('.viewer'), 'Esc closes the viewer')
}
