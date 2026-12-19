const { BUTTON, PANEL, MINE, MINE_CLIP } = require('./consts')
const { recordingNowHeld, wholeClip } = require('./page')
const { started, count, ready, reviewing, closed } = require('./panel')

// Press and hold the camera button: Escape before it records closes it with nothing sent; a hold
// let go after a few seconds, the pointer dragged far away meanwhile, stops it into the
// review with nothing sent, and Send sends it
async function held(h, firstClip) {
  const before = started(h)

  await holdAgainIfLost(h, before, await count(h, MINE), async (hold) => {
    await hold.press(BUTTON)
    await hold.expect(
      (sel, button) =>
        !document.querySelector(sel).hidden &&
        document.querySelector(button).classList.contains('is-holding'),
      'holding the camera button opens the panel, the button lit',
      { ms: 5000, args: [PANEL, BUTTON] }
    )
    h.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    h.win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await hold.expect(
      (sel) => document.querySelector(sel).hidden,
      'Escape before it records closes it',
      { ms: 5000, args: [PANEL] }
    )
    hold.release()
    await h.sleep(2500)
    await hold.check(
      started(h) === before && (await h.js((sel) => document.querySelector(sel).hidden, PANEL)),
      'nothing was sent, and letting go after Escape opens nothing'
    )
  })

  // Held, then let go: into the review, then Send
  const mine = await count(h, MINE)
  await holdAgainIfLost(h, before, mine, async (hold) => {
    await hold.press(BUTTON)
    await hold.expect(
      (sel) => {
        const panel = document.querySelector(sel)
        return !panel.hidden && panel.dataset.mode === 'video'
      },
      'held, the panel opens on Video (though Photo was the last picked)',
      { ms: 5000, args: [PANEL] }
    )
    await hold.expect(
      recordingNowHeld,
      'it records while held: the timer runs and the button is red',
      { ms: 30000, args: [PANEL, BUTTON] }
    )
    await h.sleep(3000)
    await hold.check(
      started(h) === before && (await count(h, MINE)) === mine,
      'while held, nothing is sent yet'
    )
    // The pointer strays far past the button: the hold goes on
    const far = { x: hold.point.x - 300, y: hold.point.y - 300 }
    h.win.webContents.sendInputEvent({ type: 'mouseMove', ...far, modifiers: ['leftButtonDown'] })
    hold.point = far
    await h.sleep(1500)
    await hold.check(
      await h.js(
        (sel, button) =>
          document.querySelector(sel).dataset.state === 'recording' &&
          document.querySelector(button).classList.contains('is-holding'),
        PANEL,
        BUTTON
      ),
      'dragged far away, it keeps recording'
    )
    hold.release()
    await letGo(h, hold, before, mine, 'the held recording')
  })
  await h.clickSelector(PANEL + ' .recorder__send')
  await closed(h, 'Send closes the panel')
  const sent = await h.waitMessage(
    'clip-started',
    (m) => m.clipId !== firstClip,
    30000,
    'clip-started (held)'
  )
  await h.expect(wholeClip, 'the held video message is in the room, whole', {
    ms: 30000,
    args: [MINE_CLIP(sent.clipId)]
  })
  h.check(started(h) === before + 1, 'one video message went, the held one')
  h.check(
    (await h.js(() => JSON.parse(localStorage.getItem('capy:settings') || '{}').cameraMode)) ===
      'photo',
    'a hold leaves the picked mode (Photo) alone'
  )
  h.signal('held', sent.clipId)
  return sent.clipId
}

// On Photo, hold the shutter: the panel goes to Video and records while it's held, and letting
// go shows it to check, Send sending it; Video is what the panel then remembers
async function shutterHold(h, known) {
  const SHUTTER = PANEL + ' .recorder__record'
  const before = started(h)
  const mine = await count(h, MINE)
  await holdAgainIfLost(h, before, mine, async (hold) => {
    await h.clickSelector(BUTTON)
    await ready(h, 'the panel opens again, ready')
    await h.clickSelector(PANEL + ' .recorder__mode[data-mode="photo"]')
    await h.expect(
      (sel) => {
        const panel = document.querySelector(sel)
        return panel.dataset.mode === 'photo' && panel.dataset.state === 'ready'
      },
      'the panel is on Photo, ready',
      { ms: 30000, args: [PANEL] }
    )
    await hold.press(SHUTTER)
    await hold.expect(
      (sel) => {
        const panel = document.querySelector(sel)
        return (
          panel.dataset.mode === 'video' &&
          panel.dataset.state === 'recording' &&
          /^\d:\d\d/.test(panel.querySelector('.recorder__status').textContent)
        )
      },
      'holding the shutter on Photo switches to Video and records',
      { ms: 30000, args: [PANEL] }
    )
    await h.sleep(3000)
    await hold.check(started(h) === before, 'while the shutter is held, nothing is sent yet')
    hold.release()
    await letGo(h, hold, before, mine, 'the shutter-held recording')
  })
  await h.clickSelector(PANEL + ' .recorder__send')
  await closed(h, 'Send closes the panel')
  const sent = await h.waitMessage(
    'clip-started',
    (m) => !known.includes(m.clipId),
    30000,
    'clip-started (shutter)'
  )
  await h.expect(wholeClip, 'the shutter-held video message is in the room, whole', {
    ms: 30000,
    args: [MINE_CLIP(sent.clipId)]
  })
  h.check(started(h) === before + 1, 'one video message went, the held one')
  h.check(
    (await h.js(() => JSON.parse(localStorage.getItem('capy:settings') || '{}').cameraMode)) ===
      'video',
    'the panel remembers Video'
  )
  h.signal('shutter', sent.clipId)
}

// A hold let go: the recording stops into the review, Discard, Record again and Send,
// with nothing sent; and the release isn't a click, so the review stays. Checked with the hold's
// own expect and check (holdAgainIfLost), as a hold taken before the release reached the page
// rightly throws the take away
async function letGo(h, hold, before, mine, what) {
  const review = await reviewing(h, `letting go stops ${what} into the review`, hold)
  await hold.check(
    review.discard === 'Discard' && review.again === 'Record again' && review.send === 'Send',
    `with Discard, Record again and Send (${review.discard} | ${review.again} | ${review.send})`
  )
  await hold.check(
    started(h) === before &&
      (await count(h, MINE)) === mine &&
      !(await h.js(
        (button) => document.querySelector(button).classList.contains('is-holding'),
        BUTTON
      )),
    `letting go sent nothing: ${what} waits for Send`
  )
  await h.sleep(800)
  await hold.check(
    await h.js((sel) => {
      const panel = document.querySelector(sel)
      return !panel.hidden && panel.dataset.state === 'review'
    }, PANEL),
    "letting go isn't a click: the review stays"
  )
  await hold.check(started(h) === before, 'and still nothing sent')
}

// A hold the window or the system takes away before its release is rightly thrown away
// (press.js), and on a busy machine another app taking the front does that mid-hold. So
// `attempt(hold)` presses with hold.press, lets go with hold.release and checks with hold.expect
// and hold.check, which give up on a hold the page heard taken; that one is let go and checked to
// have sent nothing, then pressed again (at most HOLDS times) with the page kept from hearing the
// window lose the front. What `attempt` returns is returned
const HOLDS = 6

class TakenHold extends Error {}

async function holdAgainIfLost(h, before, mine, attempt) {
  let shielded = false
  for (let tries = 1; ; tries++) {
    const hold = {
      point: null,
      // why the page heard the hold end before its release, or ''
      taken: () => h.js(() => window.e2eHold?.taken || ''),
      async press(selector) {
        await h.js((sel) => {
          window.e2eHold?.stop.abort()
          const watch = (window.e2eHold = { taken: '', up: false, stop: new AbortController() })
          const signal = watch.stop.signal
          const taken = (why) => () => {
            if (!watch.up && !watch.taken) watch.taken = why
          }
          const button = document.querySelector(sel)
          button.addEventListener('pointerup', () => (watch.up = true), { signal })
          button.addEventListener('lostpointercapture', taken('the button lost the pointer'), {
            signal
          })
          button.addEventListener('pointercancel', taken('the system took the pointer'), {
            signal
          })
          window.addEventListener('blur', taken('the window lost the front'), { signal })
        }, selector)
        hold.point = await pressDown(h, selector)
      },
      release() {
        if (hold.point) release(h, hold.point)
        hold.point = null // let go once
      },
      async expect(code, what, { ms = 30000, args = [] } = {}) {
        const got = await h.poll(
          async () => {
            const why = await hold.taken()
            if (why) return { why }
            const value = await h.js(code, ...args)
            return value ? { value } : null
          },
          what,
          ms
        )
        if (got.why) throw new TakenHold(`${got.why}, at: ${what}`)
        h.check(true, what)
        return got.value
      },
      async check(ok, what) {
        const why = await hold.taken()
        if (why) throw new TakenHold(`${why}, at: ${what}`)
        h.check(ok, what)
      }
    }
    let taken = null
    try {
      return await attempt(hold)
    } catch (err) {
      if (!(err instanceof TakenHold)) throw err
      taken = err.message
      h.log(`the hold was taken from the page (${taken}): let go, and hold again`)
    } finally {
      await h.js(() => window.e2eHold?.stop.abort())
      if (shielded) await h.js(() => window.removeEventListener('blur', window.e2eShield, true))
    }
    // Escape, for a hold the blur came too early to end; then let go, and close the panel a
    // click on the button may have opened (that press was over, so its release is a click)
    h.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    h.win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    hold.release()
    await h.sleep(2500)
    await h.js((sel) => {
      const panel = document.querySelector(sel)
      if (!panel.hidden) panel.querySelector('.recorder__cancel')?.click()
    }, PANEL)
    await h.until((sel) => document.querySelector(sel).hidden, 'the panel to close', {
      ms: 10000,
      args: [PANEL]
    })
    h.check(
      started(h) === before && (await count(h, MINE)) === mine,
      'the hold taken from the page was thrown away: nothing was sent'
    )
    if (tries >= HOLDS) {
      const err = new Error(`stopped at: ${HOLDS} holds, each taken from the page (${taken})`)
      err.e2e = true
      throw err
    }
    // The blur stopped at the window, before the app's own listener (capture runs first there)
    shielded = true
    await h.js(() => {
      window.e2eShield = (event) => event.stopImmediatePropagation()
      window.addEventListener('blur', window.e2eShield, true)
    })
    h.log('the next hold: the page is kept from hearing the window lose the front')
  }
}

// The mouse pressed down on an element, as a person holds it; release(h, point) lets go. Until
// then the window takes no event from the computer's own mouse: the press is sent to the page,
// not the OS, so the OS's pointer still says no button is down, and the least move of it over the
// window (someone at the machine, another app driving it) tells Chromium the press is over: the
// button loses its pointer capture with no release, a hold the person would still be making
async function pressDown(h, selector) {
  const box = await h.until(
    (sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect()
      return r?.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
    },
    `${selector} to press`,
    { args: [selector] }
  )
  const point = { x: Math.round(box.x), y: Math.round(box.y) }
  await h.focus() // a real pointer needs the front window (macOS)
  const contents = h.win.webContents
  h.win.setIgnoreMouseEvents(true)
  contents.sendInputEvent({ type: 'mouseMove', ...point })
  contents.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1 })
  return point
}

function release(h, point) {
  h.win.webContents.sendInputEvent({ type: 'mouseUp', ...point, button: 'left', clickCount: 1 })
  h.win.setIgnoreMouseEvents(false)
}

module.exports = { held, shutterHold }
