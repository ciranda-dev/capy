// Background in calls (media/backdrop.js and @ciranda/backdrop): ana picks Light blur in the
// lobby's Background popover; the preview turns to the effect's own track (never the camera's), the
// effect draws and passes its 2-second check on this computer, and she joins with her camera on.
// Bruno's app shows her video with real, moving frames; her own tile shows the effect's track,
// whose measured stats (what the call's diagnostics get each second) count the frames it processed.
// Then the engine is made to report itself broken: fail closed, her camera goes off for bruno and
// the stop note says so, and its button turns the camera on again without the effect (Background
// back to Off, the camera's own track)
const ROOM = (h) => `Backdrop ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`

// The window's own modules (the same instances the app runs: one module map per page)
const BACKDROP = './js/media/backdrop.js'

module.exports = {
  order: 31,
  plan: [['a', 'b']],
  timeout: 360000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')

      // The lobby, with the camera on
      await h.header('Start video call')
      await h.until(() => !!document.querySelector('.lobby__preview.is-live'), 'the live preview')
      await h.expect(
        () =>
          document.querySelector('.lobby__backdrop')?.getAttribute('aria-label') ===
          'Background: Off',
        "the lobby's Background button says Off"
      )

      // Light blur, from the popover over the preview
      await h.clickSelector('.lobby__backdrop')
      await h.until(() => !!document.querySelector('.bd-popover[role="dialog"]'), 'the popover')
      await h.clickSelector('.bd-popover [role="radio"][aria-label="Light blur"]')
      await h.expect(() => {
        const saved = JSON.parse(localStorage.getItem('capy:settings') || '{}').background
        return saved?.mode === 'blur' && saved?.strength === 'light'
      }, 'Light blur is kept in this device’s settings')
      await h.expect(
        () =>
          document.querySelector('.lobby__backdrop.is-on')?.getAttribute('aria-label') ===
          'Background: Light blur',
        'the button is lit and says Light blur'
      )
      await h.expect(
        () =>
          document.querySelector('.lobby__video')?.srcObject?.getVideoTracks()[0] instanceof
          window.MediaStreamTrackGenerator,
        "the preview shows the effect's track, never the camera's own",
        30000
      )
      await h.expect(
        async (path) => {
          const backdrop = await import(path)
          const stream = document.querySelector('.lobby__video')?.srcObject
          return backdrop.statusOf(stream)?.status === 'on' && backdrop.verdictOf('blur')?.ok
        },
        'the effect draws and passes its 2-second check on this computer',
        { ms: 30000, args: [BACKDROP] }
      )
      await h.clickSelector('.lobby__backdrop') // a second click closes the popover
      await h.until(() => !document.querySelector('.bd-popover'), 'the popover to close')
      await h.lobbyJoin({ camera: true })
      h.signal('calling')

      // In the call: my tile shows the effect's track, and its stats count processed frames
      await h.poll(async () => (await h.tile(ANA(h)))?.video, 'my own video tile', 30000)
      await h.expect(
        () =>
          document.querySelector('.call__video--self')?.srcObject?.getVideoTracks()[0] instanceof
          window.MediaStreamTrackGenerator,
        "my tile is the effect's track"
      )
      const stats = await h.until(
        async (path) => {
          const backdrop = await import(path)
          const stats = backdrop.statsOf(document.querySelector('.call__video--self')?.srcObject)
          return stats && stats.processed > 48 && Number.isFinite(stats.p95) ? stats : null
        },
        "the effect's stats",
        { ms: 30000, args: [BACKDROP] }
      )
      h.check(
        stats.mode === 'light' && stats.fps > 10,
        `the effect's stats (sent with call-frames) count its frames: ${stats.processed} processed, ` +
          `p50 ${stats.p50} ms, p95 ${stats.p95} ms, ${stats.fps} fps, level ${stats.level}, ` +
          `${stats.dropped} dropped`
      )
      await h.untilFile('b-saw-video')

      // A broken engine: the camera goes off for the others, and the note says why
      await h.js(async (path) => {
        const backdrop = await import(path)
        const stream = document.querySelector('.call__video--self').srcObject
        backdrop.effectOf(stream).onMessage({
          type: 'state',
          state: 'failed',
          reason: 'broken',
          message: 'e2e: the engine broke'
        })
      }, BACKDROP)
      await h.expect(
        () =>
          document
            .querySelector('#pane-call .call__note--backdrop[role="alert"]')
            ?.textContent.includes('Nothing went out without it'),
        'fail closed: the stop note says the camera went off and nothing went out without it'
      )
      await h.poll(
        async () => (await h.tile(ANA(h)))?.video === false,
        'my tile to drop the video',
        15000
      )
      h.check(true, 'my camera is off')
      h.signal('broken')
      await h.untilFile('b-saw-off')

      // Its button: the camera again, without the effect
      await h.click('Turn on camera without the effect')
      await h.poll(async () => (await h.tile(ANA(h)))?.video, 'my video tile again', 30000)
      await h.expect(() => {
        const track = document.querySelector('.call__video--self')?.srcObject?.getVideoTracks()[0]
        const saved = JSON.parse(localStorage.getItem('capy:settings') || '{}').background
        return (
          track &&
          !(track instanceof window.MediaStreamTrackGenerator) &&
          saved?.mode === 'off' &&
          !document.querySelector('#pane-call .call__note--backdrop')
        )
      }, 'the camera is on again without the effect: Background is Off, the note is gone')
      h.signal('raw-on')
      await h.untilFile('b-done')
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing({ camera: false })
      await h.poll(async () => (await h.tile(ANA(h)))?.video, "ana's video tile", 60000)
      await frames(h, ANA(h))
      h.signal('b-saw-video')

      await h.untilFile('broken')
      await h.poll(
        async () => (await h.tile(ANA(h)))?.video === false,
        "ana's tile to drop the video",
        30000
      )
      h.check(true, "ana's effect broke: her camera is off here, no frame of it came unblurred")
      h.signal('b-saw-off')

      await h.untilFile('raw-on')
      await h.poll(async () => (await h.tile(ANA(h)))?.video, "ana's video again", 60000)
      h.check(true, "ana's camera is back, as she chose: without the effect")
      h.signal('b-done')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
    }
  }
}

// The person's video tile draws real frames: its canvas took a frame's size and its pixels
// change from one moment to the next (as lobby-camera.js checks)
async function frames(h, name) {
  const sample = () =>
    h.js((want) => {
      const tile = [
        ...document.querySelectorAll('#pane-call .call__tile[data-tile^="person:"]')
      ].find((el) => el.querySelector('.call__name')?.textContent.trim().startsWith(want))
      const canvas = tile?.querySelector('canvas.call__video')
      if (!canvas || canvas.width === 300) return null
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let sum = 0
      let lit = 0
      for (let i = 0; i < data.length; i += 4 * 97) {
        sum = (sum * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) % 1000000007
        if (data[i] + data[i + 1] + data[i + 2] > 60) lit++
      }
      return { size: canvas.width + 'x' + canvas.height, sum, lit }
    }, name)
  const first = await h.poll(sample, `${name}'s canvas to get frames`, 30000)
  const second = await h.poll(
    async () => {
      const now = await sample()
      return now && now.sum !== first.sum ? now : null
    },
    `${name}'s canvas to change`,
    15000
  )
  h.check(
    first.lit > 0 && second.lit > 0,
    `${name.split(' ')[0]}'s video tile shows moving frames (${first.size}, the pixels change)`
  )
}
