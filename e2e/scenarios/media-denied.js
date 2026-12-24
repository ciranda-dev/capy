const MIC =
  "Capy can't use the microphone. Allow it in System Settings → Privacy & Security → Microphone."
const CAMERA =
  "Capy can't use the camera. Allow it in System Settings → Privacy & Security → Camera."
const MIC_MANAGED =
  "Capy can't use the microphone. It's turned off on this Mac by its administrator or by Screen Time."
const CAMERA_MANAGED =
  "Capy can't use the camera. It's turned off on this Mac by its administrator or by Screen Time."

module.exports = {
  order: 32,
  plan: [['a']],
  speech: false,
  roles: {
    async a(h) {
      if (process.platform !== 'darwin') return h.check(true, 'only a Mac asks the system first')
      const { systemPreferences } = require('electron')
      const asked = []
      let now = 'not-determined'
      const status = systemPreferences.getMediaAccessStatus.bind(systemPreferences)
      systemPreferences.getMediaAccessStatus = (kind) => (kind === 'screen' ? status(kind) : now)
      systemPreferences.askForMediaAccess = (kind) => {
        asked.push(kind)
        return Promise.resolve(false)
      }
      const settings = require('../lib/settings')(h)
      await h.signUp(`Ana ${h.tag}`)
      await h.js(() => {
        window.__captures = 0
        const devices = navigator.mediaDevices
        const open = devices.getUserMedia.bind(devices)
        devices.getUserMedia = (constraints) => {
          window.__captures++
          return open(constraints)
        }
      })

      async function says(camera, mic, what) {
        await settings.open('Audio & video')
        await h.expect(
          (text) => document.querySelector('.av-preview__text')?.textContent === text,
          what + ': the camera says so',
          { args: [camera] }
        )
        await h.clickSelector('.av-mic .av-test')
        await h.expect(
          (text) =>
            [...document.querySelectorAll('.av-hint')].some((el) => el.textContent === text),
          what + ': the microphone says so, not a silent meter',
          { args: [mic] }
        )
      }

      await says(CAMERA, MIC, 'refused at the prompt')
      h.check(
        asked.includes('camera') && asked.includes('microphone'),
        'the system was asked for: ' + asked.join(', ')
      )
      await settings.close()
      now = 'restricted'
      const before = asked.length
      await says(CAMERA_MANAGED, MIC_MANAGED, 'turned off by whoever manages the Mac')
      h.check(asked.length === before, 'a managed Mac shows no prompt')
      h.check((await h.js(() => window.__captures)) === 0, 'nothing was captured')
    }
  }
}
