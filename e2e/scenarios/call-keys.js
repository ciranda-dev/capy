const { globalShortcut } = require('electron')
const pair = require('../lib/pair')

const ROOM = (h) => `Keys ${h.tag}`
const MUTE = process.platform === 'darwin' ? 'Control+Shift+M' : 'Control+Alt+Shift+M'

module.exports = {
  order: 99,
  plan: [['a', 'b']],
  timeout: 420000,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await pair.host(h, ROOM(h), `Ana ${h.tag}`)

      await settings.open('Audio & video')
      await h.until(() => !!document.querySelector('.av-keys'), 'the keys in calls')
      h.check(
        !globalShortcut.isRegistered(MUTE),
        'out of a call, the mute keys stay with the other apps'
      )
      await h.js(() => document.querySelector('.av-keys').scrollIntoView({ block: 'center' }))
      await h.shot('settings-keys')
      await h.clickSelector('.set-main .switch[aria-label="Push to talk"]')
      await h.sleep(500)
      await h.shot('settings-push-to-talk')
      await settings.close()

      await h.openRoom(ROOM(h))
      await h.header('Start video call')
      const live = () => h.js(() => !!document.querySelector('.lobby__preview.is-live'))
      await h.poll(live, 'a video call opens the camera in the lobby', 30000)
      await h.clickSelector('.lobby__audio input')
      await h.poll(async () => !(await live()), 'audio only closes it', 15000)
      await h.js(() => document.querySelector('.lobby__audio').scrollIntoView({ block: 'center' }))
      await h.sleep(800)
      await h.shot('lobby-audio-only')
      await h.clickSelector('.lobby__join')
      await h.inCall()
      h.signal('a-in-call')

      await h.poll(() => globalShortcut.isRegistered(MUTE), 'in the call, the mute keys are Capy’s')
      await h.expect(
        () =>
          /Audio only/.test(document.querySelector('#pane-call .call__pill')?.textContent || ''),
        'the call says audio only'
      )
      await h.untilFile('b-camera', 120000)
      await h.sleep(4000)
      const bruno = await h.tile('Bruno')
      h.check(bruno && !bruno.video, 'Bruno’s camera is on, and none of it comes in')
      await h.shot('call-audio-only')

      const muted = () =>
        h.js(() => document.querySelector('#pane-call .call__mic')?.classList.contains('is-muted'))
      const before = await muted()
      h.win.webContents.send('call:key', { action: 'mute' })
      await h.poll(async () => (await muted()) !== before, 'the mute keys flip the microphone')
      h.win.webContents.send('call:key', { action: 'mute' })
      await h.poll(async () => (await muted()) === before, 'and flip it back')

      await h.clickSelector('#pane-call .call__overflow')
      await h.until(
        () => !!document.querySelector('.menu .call-more__audio'),
        'the audio only item'
      )
      await h.shot('call-more')
      await h.clickSelector('.menu .call-more__audio')
      await h.poll(
        async () => (await h.tile('Bruno'))?.video === true,
        'Bruno’s picture comes in again',
        60000
      )
      await h.shot('call-video-back')

      await h.clickSelector('#pane-call .call__camera')
      await h.expect(
        () => !document.querySelector('#pane-call .call__camera')?.classList.contains('is-muted'),
        'the camera turns on once audio only is off'
      )
      await h.clickSelector('#pane-call .call__overflow')
      await h.clickSelector('.menu .call-more__audio')
      await h.expect(
        () => document.querySelector('#pane-call .call__camera')?.classList.contains('is-muted'),
        'audio only turned on mid-call stops the camera'
      )

      await h.leaveCall()
      await h.poll(() => !globalShortcut.isRegistered(MUTE), 'out of the call, the keys go back')
      h.signal('a-done')
    },

    async b(h) {
      await pair.guest(h, ROOM(h), `Bruno ${h.tag}`)
      await h.untilFile('a-in-call', 180000)
      await h.joinCall({ camera: true })
      h.signal('b-camera')
      await h.untilFile('a-done', 240000)
    }
  }
}
