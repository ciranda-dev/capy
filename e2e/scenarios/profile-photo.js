// See a profile photo big, every way in, with real mouse and key events: ana's photo is made a 512
// px WebP (at most 32 KB); a click on her avatar (on a message, in the member list, in her card, on
// her call tile, in the call's Messages tab) opens it in the viewer with her name and #tag under
// it, shown at its size and above whatever is open (the card is a modal dialog); Escape closes only
// the viewer. Ana opens her own from Settings → Profile (the header and the "Your look" previews)
// and the sidebar's chip, whose name and dot still open her status. An avatar without a photo opens
// too: her letter, large, on her look's colour, with her name and #tag, by click and by keyboard.
// The picture is drawn as large as the window allows, an older 256 px photo bigger than it is,
// smoothed. Screenshots of each go to the work dir's shots/.
const pair = require('../lib/pair')
const flows = require('../lib/flows')

const ROOM = (h) => `Profile ${h.tag}`
const HELLO = 'Hello from Ana'
const MEMBERS = '#pane-chat .chat-header__actions'
const SIDE_AVATAR = '#sidebar .side__me-status .avatar--photo[data-zoom]'
const HERO_AVATAR = '.profile-hero__avatar .avatar--photo[data-zoom]'
const CARD = 'dialog.trust-modal--person[open]'

module.exports = {
  order: 47,
  plan: [['a', 'b']],
  timeout: 480000,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))

      // A photo: any picture, cut to the middle square, 512 px, a WebP of at most 32 KB
      await flows.openSettings(h, 'Profile')
      await letterPicture(h, '.profile-hero__avatar .avatar[data-zoom]', 'Settings → Profile')
      await h.pick([h.fixtures.file('jpeg')], 'input.profile-photo-input')
      await h.expect(
        () =>
          document
            .querySelector('.profile-hero__avatar img.avatar__photo')
            ?.src.startsWith('data:image/webp;base64,'),
        'the new photo in the profile'
      )
      await h.click('Save changes')
      const saved = await h.waitMessage(
        'identity',
        (m) => m.me?.photo,
        30000,
        'the profile with its photo'
      )
      const { key, name, photo } = saved.me
      const tag = saved.me.tag || key.slice(0, 4)
      const bytes = Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64')
      h.check(
        bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP',
        'the photo is a WebP'
      )
      h.check(bytes.byteLength <= 32 * 1024, `the photo is small (${bytes.byteLength} bytes)`)
      const [width, height] = await h.js(async (url) => {
        const img = new window.Image()
        img.src = url
        await img.decode()
        return [img.naturalWidth, img.naturalHeight]
      }, photo)
      h.check(width === 512 && height === 512, `the photo is a 512 px square (${width}×${height})`)
      h.signal('photo-saved', { key, name, tag })
      const caption = name + ' #' + tag

      // Your own, from Settings → Profile: a real click, full size, the name and #tag under it
      await openPhoto(h, HERO_AVATAR, photo, caption, 'Settings → Profile', 'hero')
      h.check(
        await h.js(() => !document.querySelector('.viewer__btn[aria-label="Save"]')),
        'your own photo has no Save'
      )
      h.check(
        await h.js(() => [...document.querySelectorAll('.viewer__nav')].every((el) => el.hidden)),
        'and no arrows, for a single photo'
      )
      // Nothing to save or copy: no context menu, no drag
      const prevented = await h.js(() => {
        const img = document.querySelector('.viewer__img')
        const menu = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        const drag = new window.Event('dragstart', { bubbles: true, cancelable: true })
        img.dispatchEvent(menu)
        img.dispatchEvent(drag)
        return [menu.defaultPrevented, drag.defaultPrevented, img.draggable]
      })
      h.check(
        prevented[0] && prevented[1] && prevented[2] === false,
        'no context menu and no drag on the photo'
      )
      // Zoom: wheel, pinch, keys, a double click and a drag, in a window that is in front
      await zoomChecks(h)
      await realKey(h, 'Escape')
      await closed(h, 'Esc closes it')

      // The keyboard: the avatar is a button with the person's name, Enter opens it, Esc closes
      // and the focus is back on it
      const aria = await h.js((sel) => {
        const el = document.querySelector(sel)
        el.focus()
        return [el.getAttribute('role'), el.getAttribute('aria-label'), el.tabIndex]
      }, HERO_AVATAR)
      h.check(
        aria[0] === 'button' && aria[2] === 0 && aria[1].includes('photo'),
        `the avatar is a button for the keyboard (${aria.join(', ')})`
      )
      await realKey(h, 'Enter')
      await opened(h, caption, 'Enter on the avatar')
      await trapped(h)
      await realKey(h, 'Escape')
      await closed(h, 'Esc closes it again')
      const back = await h.js((sel) => {
        const at = document.activeElement
        return [at === document.querySelector(sel), at?.tagName, at?.className]
      }, HERO_AVATAR)
      h.check(back[0], `the focus is back on the avatar (${back.slice(1).join(' ')})`)

      // "Your look": the previews take the photo too
      await openPhoto(
        h,
        '.profile-sample--chat .avatar--photo[data-zoom]',
        photo,
        caption,
        'the message preview'
      )
      await h.js(() => document.querySelector('.viewer').click())
      await closed(h, 'a click outside closes it')
      await openPhoto(
        h,
        '.profile-sample--members .avatar--photo[data-zoom]',
        photo,
        caption,
        'the member preview'
      )
      await realKey(h, 'Escape')
      await closed(h, 'Esc closes it')
      await flows.backToRooms(h)

      // The sidebar's chip: the photo opens big, the name and the dot still open the status
      await openPhoto(h, SIDE_AVATAR, photo, caption, 'the sidebar', 'sidebar')
      h.check(
        await h.js(() => !document.querySelector('.modal-overlay')),
        'the photo did not open the status as well'
      )
      await pair.mouse(h, '.viewer', { fx: 0.04, fy: 0.6 })
      await closed(h, 'a click outside closes it')
      await pair.mouse(h, '#sidebar .side__me-name')
      await h.expect(
        () => !!document.querySelector('.modal-overlay [aria-label="Your status"]'),
        'the name on the chip opens the status picker'
      )
      await realKey(h, 'Escape')
      await h.expect(() => !document.querySelector('.modal-overlay'), 'Esc closes the picker')

      // An older 256 px photo is drawn bigger than it is, smoothed, as large as the window allows
      const old = await h.js(async () => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 256
        const context = canvas.getContext('2d')
        context.fillStyle = '#335577'
        context.fillRect(0, 0, 256, 256)
        const src = canvas.toDataURL('image/webp', 0.8)
        const avatar = document.createElement('span')
        avatar.className = 'avatar avatar--photo'
        avatar.dataset.zoom = 'pointer'
        avatar.dataset.who = '0123456789abcdef'
        avatar.dataset.name = 'Old Photo'
        avatar.style.setProperty('--avatar-size', '64px')
        const img = document.createElement('img')
        img.className = 'avatar__photo'
        img.src = src
        avatar.append(img)
        document.body.append(avatar)
        avatar.click()
        const shown = document.querySelector('.viewer__img')
        await shown?.decode()
        const result = {
          natural: shown?.naturalWidth || 0,
          width: shown?.offsetWidth || 0, // layout size: the entrance animation scales the box
          smooth: shown ? window.getComputedStyle(shown).imageRendering : '',
          wanted: Math.max(120, Math.min(720, window.innerHeight - 230, window.innerWidth - 128)),
          caption: document.querySelector('.viewer__caption')?.textContent
        }
        document.querySelector('.viewer').click()
        avatar.remove()
        return result
      })
      h.check(
        old.natural === 256 && Math.abs(old.width - old.wanted) <= 1 && old.smooth === 'auto',
        `a 256 px photo is drawn as large as the window allows, smoothed (${old.natural} px, drawn ${Math.round(old.width)} of ${old.wanted}, ${old.smooth})`
      )
      h.check(
        old.wanted <= 256 || old.width > old.natural,
        'and bigger than it is when the window has room'
      )
      h.check(old.caption === 'Old Photo #0123', `with its name and tag (${old.caption})`)

      await h.sendMessage(HELLO)
      await h.untilFile('b-room-done', 240000)

      // The call: her tile on his screen
      await h.startCall()
      await h.untilFile('b-done', 240000)
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      const { key, name, tag } = JSON.parse(await h.untilFile('photo-saved'))
      await h.expectMessage(HELLO, 120000)
      const caption = `${name} #${tag}`

      // bruno has no photo: his own chip in the sidebar opens his letter
      await letterPicture(
        h,
        '#sidebar .side__me-status .avatar[data-zoom]',
        "bruno's sidebar chip",
        false
      )

      // ana's photo, on her message: a click opens it big
      await h.expect(
        (who) =>
          !!document.querySelector(`#pane-chat ol.messages .avatar--photo[data-key="${who}"]`),
        "ana's photo on her message",
        { args: [key], ms: 60000 }
      )
      const onMessage = `#pane-chat ol.messages .avatar--photo[data-key="${key}"][data-zoom]`
      // The pointer on it: a veil with a magnifier says it opens, and nothing moves
      const before = await h.js((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect()
        return [r.left, r.top, r.width, r.height]
      }, onMessage)
      const at = await h.js((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect()
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
      }, onMessage)
      await h.focus() // macOS gives no hover to a window that is not the front one
      h.win.webContents.sendInputEvent({ type: 'mouseMove', ...at })
      await h.sleep(400)
      const hover = await h.js((sel) => {
        const el = document.querySelector(sel)
        const r = el.getBoundingClientRect()
        const veil = window.getComputedStyle(el, '::after')
        return {
          cursor: window.getComputedStyle(el).cursor,
          veil: veil.opacity,
          box: [r.left, r.top, r.width, r.height]
        }
      }, onMessage)
      h.check(
        hover.cursor === 'zoom-in' && hover.veil === '1',
        `a photo's avatar shows it opens: zoom cursor and a veil (${hover.cursor}, ${hover.veil})`
      )
      h.check(
        hover.box.every((value, i) => value === before[i]),
        'and its box did not move or grow'
      )
      await h.shot('hover-message')
      await openPhoto(h, onMessage, null, caption, "ana's message", 'message')
      h.check(
        await h.js(() => !document.querySelector('.viewer__btn[aria-label="Save"]')),
        'her photo has no Save'
      )
      await realKey(h, 'Escape')
      await closed(h, 'Esc closes it')
      // The member list: the avatar opens the photo, the row around it opens her card
      await h.click('Members', { within: MEMBERS })
      const inList = `aside.members:not(.tasks):not(.ask) .avatar--photo[data-key="${key}"][data-zoom]`
      await h.expect((sel) => !!document.querySelector(sel), "ana's photo in the member list", {
        args: [inList]
      })
      await openPhoto(h, inList, null, caption, 'the member list', 'members')
      h.check(
        await h.js(() => !document.querySelector('dialog[open]:not(.viewer)')),
        'the avatar did not open her card as well'
      )
      await pair.mouse(h, '.viewer', { fx: 0.04, fy: 0.6 })
      await closed(h, 'a click outside closes it')

      // Her card is a modal dialog; the photo opens above it and Esc closes only the photo
      await pair.mouse(h, 'aside.members .member--opens .member__name')
      await h.expect((sel) => !!document.querySelector(sel), "ana's card", {
        args: [CARD],
        ms: 30000
      })
      const inCard = `${CARD} .avatar--photo[data-zoom]`
      await h.expect((sel) => !!document.querySelector(sel), 'her photo in the card', {
        args: [inCard]
      })
      await openPhoto(h, inCard, null, caption, 'her card', 'card')
      const above = await h.js(() => {
        const viewer = document.querySelector('.viewer')
        const rect = document.querySelector('.viewer__img').getBoundingClientRect()
        const at = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        return {
          modal: viewer.matches(':modal'),
          above: at === document.querySelector('.viewer__img')
        }
      })
      h.check(above.modal && above.above, 'the photo is above the card, in the top layer')
      await realKey(h, 'Escape')
      await closed(h, 'Esc closes the photo')
      h.check(
        await h.js((sel) => !!document.querySelector(sel), CARD),
        'and only the photo: the card is still open'
      )
      // The keyboard from the card
      await h.js((sel) => document.querySelector(sel).focus(), inCard)
      await realKey(h, 'Enter')
      await opened(h, caption, 'Enter on the card’s avatar')
      await trapped(h)
      await realKey(h, 'Escape')
      await closed(h, 'Esc closes the photo again')
      await realKey(h, 'Escape')
      await h.expect((sel) => !document.querySelector(sel), 'a second Esc closes the card', {
        args: [CARD]
      })
      await h.click('Members', { within: MEMBERS })
      h.signal('b-room-done')

      // The call: her tile, and her avatar in the call's Messages tab
      await h.answerRing()
      const onTile = '#pane-call .call__tile:not(.is-me) .avatar--photo[data-zoom]'
      await h.expect((sel) => !!document.querySelector(sel), "ana's photo on her tile", {
        args: [onTile],
        ms: 60000
      })
      await openPhoto(h, onTile, null, caption, "ana's call tile", 'tile')
      await realKey(h, 'Escape')
      await closed(h, 'Esc closes it')
      await h.panelTab('messages')
      const inMessages = '#pane .call-msgs .call-msg__head .avatar--photo[data-zoom]'
      await h.expect((sel) => !!document.querySelector(sel), "ana's photo in the call's Messages", {
        args: [inMessages],
        ms: 30000
      })
      await openPhoto(h, inMessages, null, caption, "the call's Messages", 'call-messages')
      await realKey(h, 'Escape')
      await closed(h, 'Esc closes it')

      h.signal('b-done')
    }
  }
}

// The viewer zooms with real input events: the wheel towards the pointer, a pinch (a wheel with
// Control), + − 0 1, the arrows panning, a double click and a drag, and the toolbar in its bar
// (zoom out, the level, zoom in, Actual size, each disabled at its limit); the frame around the
// photo and the toolbar never move, the photo never leaves its box, and the viewer starts at fit
// again when it is opened anew
async function zoomChecks(h) {
  h.win.show()
  h.win.focus()
  await h.focus()
  await h.sleep(300)
  const contents = h.win.webContents
  const state = () =>
    h.js(() => {
      const rect = (sel) => {
        const r = document.querySelector(sel).getBoundingClientRect()
        return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 100) / 100)
      }
      const viewer = document.querySelector('.viewer')
      const img = document.querySelector('.viewer__img')
      const matrix = new window.DOMMatrix(window.getComputedStyle(img).transform)
      const chip = document.querySelector('.viewer__zoom')
      return {
        zoomed: viewer.classList.contains('is-zoomed'),
        scale: matrix.a,
        x: matrix.e,
        y: matrix.f,
        img: rect('.viewer__img'),
        frame: [rect('.viewer__bar'), rect('.viewer__picture'), rect('.viewer__caption')],
        chip: rect('.viewer__zoom'),
        tools: rect('.viewer__tools'),
        chipText: chip.textContent,
        chipShown: !chip.disabled,
        out: !document.querySelector('.viewer__tool[aria-label="Zoom out"]').disabled,
        into: !document.querySelector('.viewer__tool[aria-label="Zoom in"]').disabled,
        actual: !document.querySelector('.viewer__tool--actual').disabled
      }
    })
  const wheel = async (x, y, deltaY, modifiers = []) => {
    contents.sendInputEvent({ type: 'mouseMove', x, y })
    // Precise deltas, as a trackpad sends them (otherwise Chromium counts ticks, not pixels)
    contents.sendInputEvent({
      type: 'mouseWheel',
      x,
      y,
      deltaX: 0,
      deltaY: -deltaY, // the page sees the opposite sign: negative deltaY (up) zooms in
      wheelTicksY: -Math.sign(deltaY),
      hasPreciseScrollingDeltas: true,
      modifiers
    })
    await h.sleep(150)
  }
  const key = async (keyCode) => {
    contents.sendInputEvent({ type: 'keyDown', keyCode })
    contents.sendInputEvent({ type: 'keyUp', keyCode })
    await h.sleep(350) // past the glide
  }

  await h.js(() => {
    window.addEventListener('wheel', (e) => (window.__wheel = [e.deltaY, e.ctrlKey]), true)
    window.addEventListener('keydown', (e) => (window.__key = [e.key, e.code]), true)
  })
  const before = await state()
  h.check(!before.zoomed && before.scale === 1 && !before.chipShown, 'the photo opens at fit')
  // (zoom out goes on under fit, to half of it, so it is on at fit)
  h.check(
    before.out && before.into && /^\d+%$/.test(before.chipText),
    `at fit the toolbar shows the level (${before.chipText}) with zoom out and zoom in on`
  )

  const [left, top, width, height] = before.img
  // A point a quarter in from the photo's top-left corner
  const px = Math.round(left + width * 0.25)
  const py = Math.round(top + height * 0.25)
  await wheel(px, py, -120)
  let now = await state()
  h.check(
    now.zoomed && now.scale > 1.2,
    `the wheel zooms in (${now.scale.toFixed(2)}×, saw ${await h.js(() => window.__wheel)})`
  )
  const fx = (px - now.img[0]) / now.img[2]
  const fy = (py - now.img[1]) / now.img[3]
  h.check(
    Math.abs(fx - 0.25) < 0.02 && Math.abs(fy - 0.25) < 0.02,
    `towards the pointer: the point under it stays (${fx.toFixed(3)}, ${fy.toFixed(3)})`
  )
  h.check(
    now.chipShown && /^\d+%$/.test(now.chipText),
    `the chip shows the level (${now.chipText})`
  )
  h.check(
    JSON.stringify([now.chip, now.tools, now.frame]) ===
      JSON.stringify([before.chip, before.tools, before.frame]),
    'the toolbar, the bar, the picture box and the caption did not move'
  )
  h.check(
    now.out && now.chipShown && (await h.js(() => document.querySelector('.viewer__hint').hidden)),
    'zoomed, zoom out and the level are on, and the hint is gone'
  )
  await h.shot('viewer-zoomed')

  const wheeled = now.scale
  await wheel(px, py, -10, ['control'])
  now = await state()
  h.check(now.scale > wheeled, `a pinch (wheel with Control) zooms in (${now.scale.toFixed(2)}×)`)
  for (let i = 0; i < 4; i++) await wheel(px, py, -120)
  now = await state()
  const deep = now.scale
  h.check(deep > 3, `and more (${deep.toFixed(2)}×)`)

  // A drag pans, a real one
  // From the middle of the picture's box (the photo is clipped to it, and its own middle may be
  // out of sight)
  const cx = Math.round(now.frame[1][0] + now.frame[1][2] / 2)
  const cy = Math.round(now.frame[1][1] + now.frame[1][3] / 2)
  contents.sendInputEvent({ type: 'mouseMove', x: cx, y: cy })
  contents.sendInputEvent({ type: 'mouseDown', x: cx, y: cy, button: 'left', clickCount: 1 })
  for (let i = 1; i <= 6; i++) {
    contents.sendInputEvent({
      type: 'mouseMove',
      x: cx - i * 15,
      y: cy - i * 10,
      modifiers: ['leftButtonDown']
    })
    await h.sleep(30)
  }
  contents.sendInputEvent({
    type: 'mouseUp',
    x: cx - 90,
    y: cy - 60,
    button: 'left',
    clickCount: 1
  })
  await h.sleep(200)
  const panned = await state()
  h.check(
    Math.abs(panned.x - now.x + 90) < 2 && Math.abs(panned.y - now.y + 60) < 2,
    `dragging pans the photo (${Math.round(panned.x - now.x)}, ${Math.round(panned.y - now.y)})`
  )
  h.check(
    await h.js(() => !!document.querySelector('.viewer')),
    'the drag did not close the viewer'
  )

  // It never leaves the box, however far it is dragged
  contents.sendInputEvent({ type: 'mouseDown', x: cx, y: cy, button: 'left', clickCount: 1 })
  for (let i = 1; i <= 8; i++) {
    contents.sendInputEvent({
      type: 'mouseMove',
      x: cx + i * 200,
      y: cy + i * 120,
      modifiers: ['leftButtonDown']
    })
    await h.sleep(30)
  }
  contents.sendInputEvent({
    type: 'mouseUp',
    x: cx + 1600,
    y: cy + 960,
    button: 'left',
    clickCount: 1
  })
  await h.sleep(200)
  now = await state()
  const box = now.frame[1]
  const covers =
    now.img[0] <= box[0] + 1 &&
    now.img[1] <= box[1] + 1 &&
    now.img[0] + now.img[2] >= box[0] + box[2] - 1 &&
    now.img[1] + now.img[3] >= box[1] + box[3] - 1
  h.check(covers, 'dragged far, the photo still covers its box (it never leaves the window)')

  // The arrows pan while zoomed, and + − 0 are keys
  const atEdge = now.x
  await key('Left')
  let moved = await state()
  h.check(moved.x < atEdge || moved.x === atEdge, 'an arrow while zoomed pans (and does not leave)')
  await key('Right')
  moved = await state()
  h.check(moved.x < atEdge, `the other arrow pans back (${Math.round(moved.x - atEdge)})`)
  await key('-')
  const smaller = await state()
  h.check(
    smaller.scale < deep,
    `− zooms out (${smaller.scale.toFixed(2)}×, key ${await h.js(() => window.__key)})`
  )
  await key('Plus')
  const bigger = await state()
  h.check(bigger.scale > smaller.scale, `+ zooms in (${bigger.scale.toFixed(2)}×)`)
  await key('0')
  now = await state()
  h.check(!now.zoomed && now.scale === 1 && !now.chipShown, '0 goes back to fit')
  h.check(
    JSON.stringify([now.chip, now.tools, now.frame, now.img]) ===
      JSON.stringify([before.chip, before.tools, before.frame, before.img]),
    'and everything is where it was'
  )

  // A double click: fit to 100% and back, and the chip goes back to fit
  const dbl = async () => {
    for (const clickCount of [1, 2]) {
      contents.sendInputEvent({ type: 'mouseDown', x: px, y: py, button: 'left', clickCount })
      contents.sendInputEvent({ type: 'mouseUp', x: px, y: py, button: 'left', clickCount })
    }
    await h.sleep(350)
  }
  await dbl()
  now = await state()
  h.check(now.zoomed && now.scale >= 2, `a double click zooms in (${now.chipText})`)
  await dbl()
  now = await state()
  h.check(!now.zoomed, 'and another goes back to fit')
  await dbl()
  await h.js(() => document.querySelector('.viewer__zoom').click())
  await h.sleep(350)
  now = await state()
  h.check(!now.zoomed, 'the chip itself goes back to fit')

  // The toolbar, with real clicks: + and − go by the keys' step, the level goes back to fit,
  // and a small profile photo has no Actual size (it is drawn larger than its own pixels)
  const click = async (selector) => {
    await pair.mouse(h, selector)
    await h.sleep(350)
    return state()
  }
  h.check(!before.actual, 'a profile photo drawn larger than itself has no Actual size to go to')
  const inBtn = '.viewer__tool[aria-label="Zoom in"]'
  const outBtn = '.viewer__tool[aria-label="Zoom out"]'
  now = await click(inBtn)
  const once = now.scale
  h.check(
    now.zoomed && Math.abs(once - 1.25) < 0.01 && now.out,
    `the + button zooms in a step (${once.toFixed(2)}×) and turns − on`
  )
  now = await click(inBtn)
  h.check(
    Math.abs(now.scale - once * 1.25) < 0.01,
    `and again (${now.scale.toFixed(2)}×, ${now.chipText})`
  )
  now = await click(outBtn)
  h.check(
    Math.abs(now.scale - once) < 0.01,
    `the − button zooms out a step (${now.scale.toFixed(2)}×)`
  )
  now = await click(outBtn)
  h.check(
    !now.zoomed && now.scale === 1 && now.out && !now.chipShown,
    '− back to fit turns the level off, and − stays on'
  )
  now = await click(outBtn)
  h.check(
    !now.zoomed && Math.abs(now.scale - 0.8) < 0.01 && now.chipShown,
    `and − again goes a step under fit (${now.scale.toFixed(2)}×), the level on to come back`
  )
  now = await click('.viewer__zoom')
  h.check(now.scale === 1 && !now.chipShown, 'the level brings it back to fit')
  for (let i = 0; i < 40 && (await state()).into; i++) await click(inBtn)
  now = await state()
  h.check(!now.into && now.scale >= 8, `+ turns itself off at the most (${now.scale.toFixed(1)}×)`)
  await h.shot('viewer-toolbar-max')
  now = await click('.viewer__zoom')
  h.check(!now.zoomed && now.into, 'the level button goes back to fit, and + is on again')
  await key('1')
  now = await state()
  h.check(!now.zoomed, 'the 1 key on a picture with no zoom below its fit stays at fit')

  // Zoomed, then closed: it opens at fit again
  await wheel(px, py, -120)
  h.check((await state()).zoomed, 'zoomed again')
  await realKey(h, 'Escape')
  await closed(h, 'Esc closes the zoomed viewer')
  // The hint shows once per device: forget it was seen, and the next viewer says how to zoom
  await h.js(async () => (await import('./js/settings.js')).set('viewerHint', false))
  await pair.mouse(h, HERO_AVATAR)
  await h.expect(() => !!document.querySelector('dialog.viewer.is-ready'), 'it opens again')
  now = await state()
  h.check(!now.zoomed && now.scale === 1, 'and it is back at fit')
  h.check(
    await h.js(() => !document.querySelector('.viewer__hint').hidden),
    'the first time on a device the viewer says how to zoom'
  )
  await h.shot('viewer-toolbar-hint')
  await h.sleep(6500)
  h.check(
    await h.js(() => document.querySelector('.viewer__hint').hidden),
    'and the hint goes by itself after a few seconds'
  )
  await realKey(h, 'Escape')
  await closed(h, 'Esc closes it')
  await pair.mouse(h, HERO_AVATAR)
  await h.expect(() => !!document.querySelector('dialog.viewer.is-ready'), 'a third time')
  h.check(
    await h.js(() => document.querySelector('.viewer__hint').hidden),
    'the hint does not come back once seen'
  )
}

// A real click on `selector`; the viewer opens showing `src` (when given) and `caption`, drawn
// as large as the window allows, and above the page
async function openPhoto(h, selector, src, caption, where, shot) {
  await pair.mouse(h, selector)
  await opened(h, caption, `a click on the avatar in ${where}`, src)
  if (shot) {
    await h.sleep(500) // past the entrance
    await h.shot('viewer-' + shot)
  }
}

async function opened(h, caption, where, src = null) {
  await h.expect(
    (url, line) => {
      const viewer = document.querySelector('dialog.viewer[open]')
      const img = viewer?.querySelector('.viewer__img')
      return (
        !!img &&
        viewer.classList.contains('is-ready') &&
        (!url || img.src === url) &&
        img.complete &&
        img.naturalWidth > 0 &&
        viewer.querySelector('.viewer__caption')?.textContent === line
      )
    },
    `${where} opens the photo big, with the name and #tag under it`,
    { args: [src, caption], ms: 30000 }
  )
  const size = await h.js(() => {
    const img = document.querySelector('.viewer__img')
    const rect = { width: img.offsetWidth, height: img.offsetHeight } // not the entrance's scale
    const wanted = Math.max(120, Math.min(720, window.innerHeight - 230, window.innerWidth - 128))
    return [img.naturalWidth, Math.round(rect.width), Math.round(rect.height), wanted]
  })
  h.check(
    size[1] > 0 && Math.abs(size[1] - size[3]) <= 1 && size[1] === size[2],
    `shown square, as large as the window allows (${size[0]} px, drawn ${size[1]}×${size[2]} of ${size[3]})`
  )
}

async function closed(h, what) {
  await h.expect(() => !document.querySelector('.viewer'), what)
}

// Tab stays inside the open viewer
async function trapped(h) {
  for (let i = 0; i < 4; i++) await realKey(h, 'Tab')
  h.check(
    await h.js(() => !!document.activeElement?.closest('.viewer')),
    'Tab stays inside the viewer'
  )
}

// A key as the keyboard sends it (Chromium's input events, which a modal dialog also hears)
async function realKey(h, keyCode) {
  const contents = h.win.webContents
  contents.sendInputEvent({ type: 'keyDown', keyCode })
  if (keyCode === 'Enter') contents.sendInputEvent({ type: 'char', keyCode: '\r' })
  contents.sendInputEvent({ type: 'keyUp', keyCode })
  await h.sleep(250)
}

// An avatar without a photo: a button with the person's name, a zoom cursor, and a click (a real
// one) or Enter opens their letter, large, on the colour of their look, with the name and #tag
// under it; Escape closes it and gives the focus back
async function letterPicture(h, selector, where, button = true) {
  const before = await h.js((sel) => {
    const el = document.querySelector(sel)
    el.focus()
    return {
      photo: el.classList.contains('avatar--photo'),
      role: el.getAttribute('role'),
      label: el.getAttribute('aria-label'),
      tab: el.tabIndex,
      cursor: window.getComputedStyle(el).cursor,
      letter: el.textContent.trim(),
      background: window.getComputedStyle(el).backgroundColor
    }
  }, selector)
  // (the sidebar's chip is a button around its avatar: the click opens the picture, the keyboard
  // goes to the chip)
  h.check(
    !before.photo &&
      (!button || (before.role === 'button' && before.tab === 0 && /profile/.test(before.label))) &&
      before.cursor === 'zoom-in',
    `a letter avatar is a button with a zoom cursor (${JSON.stringify(before)})`
  )
  await pair.mouse(h, selector)
  await h.expect(
    () => {
      const viewer = document.querySelector('dialog.viewer[open]')
      const img = viewer?.querySelector('.viewer__img')
      return !!img && viewer.classList.contains('is-ready') && img.complete && img.naturalWidth > 0
    },
    `${where}: the letter opens big`,
    { ms: 30000 }
  )
  const shown = await h.js(() => {
    const img = document.querySelector('.viewer__img')
    const rect = { width: img.offsetWidth, height: img.offsetHeight }
    return {
      src: decodeURIComponent(img.src),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      wanted: Math.max(120, Math.min(720, window.innerHeight - 230, window.innerWidth - 128)),
      caption: document.querySelector('.viewer__caption')?.textContent || '',
      ring: document.querySelector('.viewer').style.getPropertyValue('--viewer-tint')
    }
  })
  h.check(
    shown.src.startsWith('data:image/svg+xml') &&
      shown.src.includes(`>${before.letter}</text>`) &&
      shown.src.includes(before.background),
    `the picture is the letter ${before.letter} on the avatar's colour ${before.background}`
  )
  h.check(
    Math.abs(shown.width - shown.wanted) <= 1 && shown.width === shown.height,
    `as large as the window allows, square (${shown.width}×${shown.height} of ${shown.wanted})`
  )
  h.check(/#[0-9a-f]{4}$/.test(shown.caption) && !!shown.ring, `with the #tag (${shown.caption})`)
  await h.sleep(500) // past the entrance
  await h.shot('viewer-letter')
  await realKey(h, 'Escape')
  await closed(h, 'Esc closes the letter')
  if (!button) return
  await h.js((sel) => document.querySelector(sel).focus(), selector)
  await realKey(h, 'Enter')
  await h.expect(() => !!document.querySelector('dialog.viewer[open]'), 'Enter opens the letter')
  await realKey(h, 'Escape')
  await closed(h, 'Esc closes it again')
}
