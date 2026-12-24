const ROOM = (h) => `Ink ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

function overlayOf() {
  const { BrowserWindow } = require('electron')
  return (
    BrowserWindow.getAllWindows().find(
      (win) => win.capyUncaptured === true && win.webContents.getURL().endsWith('/ink/index.html')
    ) || null
  )
}

function strokeOn(h, selector) {
  return h.js((selector) => {
    const layer = document.querySelector(selector)
    const box = layer.getBoundingClientRect()
    const at = (fx, fy) => ({
      clientX: box.left + box.width * fx,
      clientY: box.top + box.height * fy
    })
    const fire = (type, p) =>
      layer.dispatchEvent(
        new window.PointerEvent(type, {
          ...p,
          button: 0,
          buttons: 1,
          pointerId: 7,
          bubbles: true,
          cancelable: true
        })
      )
    fire('pointerdown', at(0.3, 0.5))
    for (let i = 1; i <= 20; i++) fire('pointermove', at(0.3 + i * 0.02, 0.5))
    fire('pointerup', at(0.7, 0.5))
    return true
  }, selector)
}

// the ink's colour only: the screen under it is the same in every grab, so only the ink differs
async function grab(color) {
  const { desktopCapturer, screen } = require('electron')
  const want = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))
  const size = screen.getPrimaryDisplay().size
  const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
  const { width, height } = source.thumbnail.getSize()
  const bitmap = source.thumbnail.toBitmap()
  const marks = []
  const y = Math.round(height * 0.5)
  for (let x = Math.round(width * 0.32); x < Math.round(width * 0.68); x += 2) {
    for (let dy = -4; dy <= 4; dy++) {
      const i = ((y + dy) * width + x) * 4
      const rgb = [bitmap[i + 2], bitmap[i + 1], bitmap[i]]
      marks.push(rgb.every((value, at) => Math.abs(value - want[at]) < 48))
    }
  }
  return marks
}

function inkOnly(marks, base) {
  return marks.filter((mark, at) => mark && !base[at]).length
}

const NO_OVERLAY = 'no ink over the shared screen on Linux (electron/ink.js)'

module.exports = {
  order: 999,
  plan: [['a', 'b']],
  realScreen: true,
  timeout: 400000,
  roles: {
    async a(h) {
      if (process.platform === 'linux') return h.log(NO_OVERLAY)
      const { BaseWindow, ipcMain, systemPreferences } = require('electron')
      h.log(
        'Screen Recording for this Electron: ' + systemPreferences.getMediaAccessStatus('screen')
      )
      ipcMain.removeHandler('screen:picker')
      ipcMain.handle('screen:picker', () => 'capy')
      ipcMain.removeHandler('screen:sources')
      ipcMain.handle('screen:sources', async () => {
        const { desktopCapturer } = require('electron')
        const list = await desktopCapturer.getSources({ types: ['screen'] })
        return list.map((s) => ({
          id: s.id,
          name: s.name,
          kind: 'screen',
          thumbnail: null,
          icon: null
        }))
      })
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      await h.openShare('screen')
      await h.expect(
        () => !!document.querySelector('.screen-pick button.screen-pick__item[role=option]'),
        'the picker lists a real screen'
      )
      await h.click('Share', { within: '.screen-pick' })
      await h.expect(
        () => !!document.querySelector('#pane-call .call__tile[data-tile^="screen:"] video'),
        'my screen has a tile'
      )
      await h.poll(
        () => overlayOf() && overlayOf().isVisible(),
        'the ink overlay to show over the shared screen',
        20000
      )
      const win = overlayOf()
      // the capture below reads the real screen, so this one window has to be on it
      if (process.env.CAPY_TEST_HIDDEN === '1') BaseWindow.prototype.showInactive.call(win)
      h.check(
        win.isContentProtected() === true,
        'the overlay is kept out of the capture (content protection on)'
      )
      h.check(!win.isFocusable(), 'not drawing: the overlay takes no clicks')
      h.signal('sharing')
      await h.untilFile('b-drew')
      await h.poll(
        () => win.webContents.executeJavaScript("document.querySelectorAll('svg.ink path').length"),
        "bruno's line to reach the overlay",
        20000
      )
      h.check(true, "a viewer's line shows on the sharer's overlay")
      const color = await win.webContents.executeJavaScript(
        "document.querySelector('svg.ink path').getAttribute('stroke')"
      )
      const hidden = await grab(color)
      win.setContentProtection(false)
      await h.sleep(800)
      const shown = await grab(color)
      win.setContentProtection(true)
      await h.sleep(500)
      const again = await grab(color)
      const added = inkOnly(shown, hidden)
      const left = inkOnly(shown, again)
      h.log(`ink pixels in the capture: unprotected only ${added}, gone again ${left}`)
      h.check(
        added > 20 && left > added / 2,
        'the capture holds the ink only when the overlay is not protected'
      )
      await h.clickSelector('#pane-call .call__tile[data-tile^="screen:"] .ink-tool--pen')
      await h.poll(() => win.isFocusable(), 'the overlay to take the pen', 10000)
      await win.webContents.executeJavaScript(`(() => {
        const layer = document.querySelector('svg.ink')
        const fire = (type, x) => layer.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: innerHeight * 0.3, button: 0, buttons: 1, pointerId: 9, bubbles: true }))
        fire('pointerdown', innerWidth * 0.3)
        for (let i = 1; i <= 20; i++) fire('pointermove', innerWidth * (0.3 + i * 0.02))
        fire('pointerup', innerWidth * 0.7)
      })()`)
      h.signal('a-drew')
      await h.untilFile('b-saw-a')
      await h.clickSelector('#pane-call .call__tile[data-tile^="screen:"] .ink-tool--pen')
      await h.poll(() => !win.isFocusable(), 'the overlay to let go of the clicks', 10000)
      await h.click('Stop presenting', { within: '#pane-call' })
      await h.poll(() => !overlayOf(), 'the overlay to close with the share', 10000)
      h.check(true, 'stopping the share closes the overlay')
      h.signal('stopped')
      await h.untilFile('b-done')
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      if (process.platform === 'linux') return h.log(NO_OVERLAY)
      await h.signUp(BRUNO(h), { look: 4 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')
      await h.untilFile('sharing')
      await h.expect(
        () => !!document.querySelector('#pane-call .call__tile--screen .call__ink'),
        "ana's screen tile has an ink layer",
        { ms: 60000 }
      )
      await h.clickSelector('#pane-call .call__tile--screen .ink-tool--pen')
      await h.expect(
        () =>
          document
            .querySelector('#pane-call .call__tile--screen .ink-tool--pen')
            ?.getAttribute('aria-pressed') === 'true',
        'the pen is picked'
      )
      await h.sleep(500)
      await strokeOn(h, '#pane-call .call__tile--screen .call__ink')
      await h.expect(
        () =>
          document.querySelectorAll('#pane-call .call__tile--screen .call__ink path').length > 0,
        'my line shows on the tile'
      )
      h.signal('b-drew')
      await h.untilFile('a-drew')
      await h.expect(
        () =>
          document.querySelectorAll('#pane-call .call__tile--screen .call__ink path').length > 1,
        "the sharer's line shows on my tile too",
        { ms: 20000 }
      )
      h.signal('b-saw-a')
      await h.untilFile('stopped')
      h.signal('b-done')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
    }
  }
}
