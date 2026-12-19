// The lobby and cameras: the lobby's mic level moves with ana's speech, the microphones, cameras
// and speakers are listed, and the camera's preview goes live. Ana joins with her camera on:
// bruno's app shows her video tile with real frames (the canvas's pixels change); she turns it off
// and the tile goes back to her avatar. Bruno turns his on in the call and ana sees it; the call's
// devices menu lists the devices too. Leaving the lobby any way at all (another room, Settings)
// closes it as Cancel does and stops every track it opened: no MediaStreamTrack opened by
// getUserMedia is still live, and coming back shows the chat with the call button.
const ROOM = (h) => `Camera ${h.tag}`
const OTHER = (h) => `Elsewhere ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 30,
  plan: [['a', 'b']],
  timeout: 300000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      // Every track the window opens, to find the ones still live
      await h.js(() => {
        window.__tracks = []
        const devices = navigator.mediaDevices
        const open = devices.getUserMedia.bind(devices)
        devices.getUserMedia = async (constraints) => {
          const stream = await open(constraints)
          window.__tracks.push(...stream.getTracks())
          return stream
        }
      })
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.createRoom(OTHER(h))
      await h.openRoom(ROOM(h))

      // The lobby
      await h.clickSelector('#pane-chat .chat-header [aria-label="Start voice call"]')
      await h.until(() => !!document.querySelector('.lobby__join'), 'the lobby')
      const levels = []
      for (let i = 0; i < 40; i++) {
        levels.push(
          // the bar carries its own --level (the meter itself has none)
          await h.js(() =>
            Math.max(
              0,
              ...[...document.querySelectorAll('.lobby__meter .lobby__level-bar')].map((bar) =>
                Number(bar.style.getPropertyValue('--level') || 0)
              )
            )
          )
        )
        await h.sleep(150)
      }
      const distinct = new Set(levels.map((level) => level.toFixed(2))).size
      h.check(
        Math.max(...levels) > 0.2 && distinct > 5,
        `the lobby's mic level moves (max ${Math.max(...levels).toFixed(2)}, ${distinct} levels in 6 s)`
      )
      const devices = await h.until(() => {
        const lists = [...document.querySelectorAll('.lobby__devices .lobby__select')].map(
          (select) => ({
            disabled: select.disabled,
            options: select.options.map((option) => option.label)
          })
        )
        return lists.length === 3 &&
          lists.every((list) => !list.disabled && list.options.length > 0)
          ? lists
          : null
      }, 'the lobby to list microphones, cameras and speakers')
      h.check(
        devices[0].options.some((name) => /Fake/.test(name)) &&
          devices[1].options.some((name) => /fake/i.test(name)) &&
          devices[2].options.length > 0,
        `the lobby lists the devices (${devices.map((list) => list.options.length).join(' mics, ')} speakers)`.replace(
          /mics, (\d+) mics, /,
          'mics, $1 cameras, '
        )
      )
      await h.clickSelector('.lobby__bar .lobby__toggle[aria-label="Turn on camera"]')
      await h.expect(() => {
        const video = document.querySelector('.lobby__preview.is-live video.lobby__video')
        return video && video.videoWidth > 0 && !video.paused
      }, "the camera's preview is live in the lobby")

      // Leaving the lobby lets go of the camera and the mic: another room, then Settings
      const settings = require('../lib/settings')(h)
      const live = (kind) =>
        h.js(
          (want) =>
            window.__tracks.filter(
              (track) => track.readyState === 'live' && (!want || track.kind === want)
            ).length,
          kind
        )
      h.check(
        (await live('video')) > 0 && (await live('audio')) > 0,
        'the lobby holds a camera and a mic'
      )
      await h.openRoom(OTHER(h))
      await h.expect(
        () =>
          !document.querySelector('.lobby__join')?.getClientRects().length &&
          document.getElementById('pane').dataset.pane === 'chat',
        'the lobby gone in the other room'
      )
      await h.poll(async () => (await live()) === 0, 'every track of the lobby stopped', 15000)
      h.check(true, 'another room: no live track is left')
      await h.openRoom(ROOM(h))
      await h.expect(
        () =>
          !document.querySelector('.lobby__join')?.getClientRects().length &&
          document.getElementById('pane').dataset.pane === 'chat' &&
          !!document.querySelector('#pane-chat .chat-header [aria-label="Start voice call"]'),
        'back in the room: its chat with the call button, no lobby'
      )
      // …and again through Settings
      await h.clickSelector('#pane-chat .chat-header [aria-label="Start voice call"]')
      await h.until(
        () => !!document.querySelector('.lobby__join')?.getClientRects().length,
        'the lobby, again'
      )
      await h.clickSelector('.lobby__bar .lobby__toggle[aria-label="Turn on camera"]')
      await h.expect(() => {
        const video = document.querySelector('.lobby__preview.is-live video.lobby__video')
        return video && video.videoWidth > 0 && !video.paused
      }, "the camera's preview is live in the lobby again")
      await settings.open('Network')
      await h.poll(async () => (await live()) === 0, 'every track stopped on Settings', 15000)
      h.check(true, 'Settings: no live track is left')
      await settings.close()
      await h.expect(
        () =>
          !document.querySelector('.lobby__join')?.getClientRects().length &&
          document.getElementById('pane').dataset.pane === 'chat' &&
          !!document.querySelector('#pane-chat .chat-header [aria-label="Start voice call"]'),
        'back from Settings: the chat with the call button, no lobby'
      )

      // The call, with the camera on, from a fresh lobby
      await h.clickSelector('#pane-chat .chat-header [aria-label="Start voice call"]')
      await h.until(
        () => !!document.querySelector('.lobby__join')?.getClientRects().length,
        'the lobby, a third time'
      )
      await h.clickSelector('.lobby__bar .lobby__toggle[aria-label="Turn on camera"]')
      await h.expect(() => {
        const video = document.querySelector('.lobby__preview.is-live video.lobby__video')
        return video && video.videoWidth > 0 && !video.paused
      }, "the camera's preview is live once more")
      await h.clickSelector('.lobby__join')
      await h.inCall()
      h.check(true, 'started the call with the camera on')
      h.signal('calling')

      await h.untilFile('b-saw-video')
      await h.clickSelector('#pane-call .call__camera[aria-label="Turn off camera"]')
      await h.expect(
        () =>
          document.querySelector('#pane-call .call__camera')?.getAttribute('aria-label') ===
          'Turn on camera',
        'turned my camera off'
      )
      h.signal('camera-off')

      // bruno's camera, turned on in the call
      await h.untilFile('b-camera-on')
      await h.poll(async () => (await h.tile(BRUNO(h)))?.video, "bruno's video tile", 60000)
      await frames(h, BRUNO(h))

      // The call's devices menu
      await h.openMore('devices')
      const sections = await h.until(() => {
        const titles = [...document.querySelectorAll('.call-devices .call-devices__title')].map(
          (el) => el.textContent.trim()
        )
        return titles.length ? titles : null
      }, "the call's devices menu")
      h.check(
        ['Microphone', 'Camera', 'Speaker'].every((title) => sections.includes(title)),
        `the call's devices menu lists ${sections.join(', ')}`
      )
      await h.key('body', 'Escape')
      h.signal('a-done')
      await h.untilFile('b-done')
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 3 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing({ camera: false })
      h.check(true, 'joined with my camera off')

      await h.poll(async () => (await h.tile(ANA(h)))?.video, "ana's video tile", 60000)
      h.check(true, "ana's tile shows video")
      await frames(h, ANA(h))
      h.signal('b-saw-video')

      await h.untilFile('camera-off')
      await h.poll(
        async () => (await h.tile(ANA(h)))?.video === false,
        "ana's tile to drop the video",
        30000
      )
      h.check(true, "ana's camera off: her tile goes back to her avatar")

      await h.clickSelector('#pane-call .call__camera[aria-label="Turn on camera"]')
      await h.poll(async () => (await h.tile(BRUNO(h)))?.video, 'my own video tile', 30000)
      h.check(true, 'turned my camera on in the call')
      h.signal('b-camera-on')
      await h.untilFile('a-done')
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
// change from one moment to the next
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
