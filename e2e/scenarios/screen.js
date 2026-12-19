const ROOM = (h) => `Screen ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 50,
  plan: [['a', 'b']],
  timeout: 300000,
  roles: {
    async a(h) {
      const { systemPreferences } = require('electron')
      h.log(
        'Screen Recording for this Electron: ' + systemPreferences.getMediaAccessStatus('screen')
      )
      h.fakeScreen()
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      h.win.webContents.setBackgroundThrottling(true)
      await h.startCall()
      await h.poll(
        () => h.win.webContents.getBackgroundThrottling() === false,
        "main to stop throttling the call's window"
      )
      h.check(true, 'in a call, main stops Chromium throttling the window')
      h.signal('calling')
      await h.untilFile('b-in-call')

      await h.openShare('screen')
      await h.expect(
        () => !!document.querySelector('.screen-pick button.screen-pick__item[role=option]'),
        'the picker lists a screen'
      )
      await h.click('Share', { within: '.screen-pick' })
      await h.expect(() => {
        const tile = document.querySelector('#pane-call .call__tile[data-tile^="screen:"]')
        const video = tile?.querySelector('video.call__video--screen')
        return tile && /presenting/.test(tile.textContent) && video && video.videoWidth > 0
      }, 'I am presenting: my screen has a tile of its own')
      h.check(
        (await h.js(
          () =>
            document.querySelector('#pane-call .call__share')?.getAttribute('aria-pressed') ===
            'true'
        )) && (await h.menuState('share', 'screen')).label === 'Stop sharing your screen',
        'the Share button is lit and its menu says Stop sharing your screen'
      )
      h.signal('sharing')
      await h.untilFile('b-saw-screen')
      const sight = []
      await h.js(() => {
        window.__sight = []
        const { bridge } = window
        bridge.onAppCommand((command) => {
          if (command?.type === 'window-sight') window.__sight.push(command.away)
        })
      })
      h.win.minimize()
      await h.sleep(3000)
      const page = await h.js(() => ({ hidden: document.hidden, sight: window.__sight }))
      sight.push(...page.sight)
      h.win.restore()
      await h.poll(
        () => h.js(() => window.__sight.at(-1) === false),
        'the page to be told its window is back'
      )
      h.check(
        sight[0] === true,
        `minimized, the page is told so (${JSON.stringify(sight)}; document.hidden ${page.hidden})`
      )
      h.check(
        h.win.webContents.getBackgroundThrottling() === false,
        'and its window is still unthrottled'
      )
      h.signal('was-minimized')
      await h.untilFile('b-saw-it-go-on')
      await h.click('Stop presenting', { within: '#pane-call' })
      await h.expect(
        () => !document.querySelector('#pane-call .call__tile[data-tile^="screen:"]'),
        'stopped presenting: the tile goes'
      )
      h.signal('stopped')
      await h.untilFile('b-done')
      await h.leaveCall('End call for everyone')
      await h.poll(
        () => h.win.webContents.getBackgroundThrottling() === true,
        'main to throttle the window again once the call is over'
      )
      h.check(true, 'the call over, the window throttles like any other')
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
        (name) => {
          const tile = document.querySelector(
            '#pane-call .call__pinned .call__main .call__tile--screen.call__tile--main[data-tile^="screen:"]'
          )
          return tile && tile.querySelector('.call__name--screen')?.textContent.includes(name)
        },
        "ana's screen takes the stage in a tile of its own",
        { args: [ANA(h)], ms: 60000 }
      )
      const sample = () =>
        h.js(() => {
          const canvas = document.querySelector(
            '#pane-call .call__tile--screen canvas.call__video--screen'
          )
          if (!canvas || canvas.width === 300) return null
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
          let sum = 0
          let lit = 0
          for (let i = 0; i < data.length; i += 4 * 101) {
            sum = (sum * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) % 1000000007
            if (data[i] + data[i + 1] + data[i + 2] > 60) lit++
          }
          return { size: canvas.width + 'x' + canvas.height, sum, lit }
        })
      const first = await h.poll(sample, "the screen's frames", 30000)
      h.check(first.lit > 0, `the screen's frames arrive (${first.size})`)
      await h.poll(
        async () => {
          const now = await sample()
          return now && now.sum !== first.sum
        },
        "the screen's picture to change",
        20000
      )
      h.check(true, "the screen's picture changes")
      const shared = await h.expect(() => {
        const chip = document.querySelector(
          '#pane-call .call__header .shelf-share[data-guest^="screen:"]'
        )
        if (!chip) return null
        return { text: chip.textContent.trim(), on: chip.getAttribute('aria-pressed') }
      }, 'the header has a chip for the shared screen')
      h.check(
        shared.text === `Screen · ${ANA(h)}` && shared.on === 'true',
        `the chip says "${shared.text}", lit while it is on the stage`
      )
      await h.clickSelector('#pane-call .call__tile--main [data-zoom="in"]')
      await h.expect(
        () => !!document.querySelector('#pane-call .call__tile--main.is-zoomed'),
        'the screen zooms in'
      )
      await h.clickSelector('#pane-call .call__tile--main .call__full')
      await h.expect(
        () =>
          document.querySelector('#pane-call')?.classList.contains('is-expanded') &&
          !document.querySelector('#pane-call .call__strip, #pane-call .call-ins'),
        'full screen: the screen alone on the stage'
      )
      await h.key('body', 'Escape')
      await h.expect(
        () => !document.querySelector('#pane-call')?.classList.contains('is-expanded'),
        'Esc ends full screen'
      )
      h.check(
        await h.js(() => !!document.querySelector('#pane-call .call__tile--main.is-zoomed')),
        'the zoom stayed through full screen'
      )
      h.signal('b-saw-screen')
      await h.untilFile('was-minimized')
      const before = await h.poll(sample, "the screen's frames after ana's window came back", 30000)
      await h.poll(
        async () => {
          const now = await sample()
          return now && now.sum !== before.sum
        },
        "the screen's picture to go on changing",
        20000
      )
      h.check(true, "with ana's window minimized and back, her screen goes on")
      h.signal('b-saw-it-go-on')
      await h.untilFile('stopped')
      await h.expect(
        () =>
          !document.querySelector('#pane-call .call__tile[data-tile^="screen:"]') &&
          !document.querySelector('#pane-call .shelf-share[data-guest^="screen:"]'),
        "ana's screen tile goes when she stops, and its chip with it"
      )
      h.signal('b-done')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
    }
  }
}
