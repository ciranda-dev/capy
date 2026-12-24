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

async function grab() {
  const { desktopCapturer, screen } = require('electron')
  const display = screen.getPrimaryDisplay()
  const size = { width: display.size.width, height: display.size.height }
  const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
  const img = source.thumbnail
  const { width, height } = img.getSize()
  const bitmap = img.toBitmap()
  let colored = 0
  const y = Math.round(height * 0.5)
  for (let x = Math.round(width * 0.32); x < Math.round(width * 0.68); x += 2) {
    for (let dy = -3; dy <= 3; dy++) {
      const i = ((y + dy) * width + x) * 4
      const b = bitmap[i],
        g = bitmap[i + 1],
        r = bitmap[i + 2]
      if (Math.max(r, g, b) - Math.min(r, g, b) > 90) colored++
    }
  }
  return colored
}

module.exports = {
  order: 999,
  plan: [['a', 'b']],
  timeout: 400000,
  roles: {
    async a(h) {
      const { ipcMain, systemPreferences } = require('electron')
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
      for (let i = 0; i < 5; i++) {
        const { BrowserWindow, screen } = require('electron')
        h.log('DIAG shared', require(require('path').join(process.env.CAPY_E2E_APP, 'electron', 'screen.js')).sharedDisplay(), JSON.stringify(await h.js(() => document.querySelector('#pane-call .call__tile[data-tile^="screen:"] video')?.srcObject?.getVideoTracks()[0]?.getSettings())))
        h.log('DIAG', JSON.stringify(screen.getAllDisplays().map((d) => d.id)), JSON.stringify(BrowserWindow.getAllWindows().map((w) => [w.capyUncaptured === true, w.webContents.getURL().slice(-40), w.isVisible()])))
        await h.sleep(1000)
      }
      await h.poll(
        () => overlayOf() && overlayOf().isVisible(),
        'the ink overlay to show over the shared screen',
        20000
      )
      const win = overlayOf()
      h.check(
        win.isContentProtected?.() !== false,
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
      const hidden = await grab()
      win.setContentProtection(false)
      await h.sleep(800)
      const shown = await grab()
      win.setContentProtection(true)
      await h.sleep(500)
      const again = await grab()
      h.log(
        'ink pixels in the capture: protected ' +
          hidden +
          ', unprotected ' +
          shown +
          ', protected again ' +
          again
      )
      h.check(
        shown > 20 && hidden < shown / 5 && again < shown / 5,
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
