// The AI that follows a call on a computer with Whisper but no LLM: this device's ~/.qvac/models
// holds only the transcription model, so people are transcribed and the notes model is missing. Ana
// talks in a call; Bruno joins late. Where an AI would write, the app says so plainly and offers
// Settings: the Catch me up card, the "So far" view next to the transcript and the chapters of the
// call's notes each say a model is needed on this computer, "Open Settings" goes to Settings →
// Notes & AI, and nothing downloads by itself.
const fs = require('fs')
const os = require('os')
const path = require('path')

const ROOM = (h) => `Nomodel ${h.tag}`
const WHISPER = '349b783b1e1a0ebc_ggml-base-q8_0.bin'
const VAD = 'dd850e3b81539045_ggml-silero-v5.1.2.bin' // the voice activity model Whisper loads with

module.exports = {
  order: 43,
  plan: [['a', 'b']],
  timeout: 900000,
  before(ctx) {
    // A device with Whisper on it and nothing else: QVAC's models live in ~/.qvac/models
    const models = path.join(ctx.work, 'home', '.qvac', 'models')
    fs.mkdirSync(models, { recursive: true })
    for (const file of [WHISPER, VAD]) {
      fs.symlinkSync(path.join(os.homedir(), '.qvac', 'models', file), path.join(models, file))
    }
    ctx.env.HOME = path.join(ctx.work, 'home')
  },
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      await h.clickSelector('.call-ins__tabs [data-panel-tab="transcript"]')
      await h.until(
        () => {
          const time = document.querySelector('#pane-call .call__time')?.textContent || ''
          const [m, s] = time.split(':').map(Number)
          const words = [...document.querySelectorAll('#pane-call .call-live__text')]
            .map((el) => el.textContent.trim().split(/\s+/).length)
            .reduce((sum, n) => sum + n, 0)
          return m * 60 + s >= 105 && words >= 75 ? words : null
        },
        'the call to be 105 s old with 75 words in its transcript',
        { ms: 300000 }
      )
      h.signal('late')
      await h.untilFile('b-left')
      await h.leaveCall()
      await h.untilFile('b-done')
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('late', 600000)
      await h.openRoom(ROOM(h))
      await h.joinCall()

      // Catch me up: no model, said plainly, with a way to Settings
      const card = await h.until(
        () => {
          const box = document.querySelector('#pane-call .follow:not([hidden]) .follow-card')
          if (!box || box.dataset.phase === 'writing') return null
          return {
            phase: box.dataset.phase,
            text: box.querySelector('.follow-card__text')?.textContent.trim(),
            buttons: [...box.querySelectorAll('.follow-card__actions .btn')].map((b) =>
              b.textContent.trim()
            )
          }
        },
        'the Catch me up card',
        { ms: 120000 }
      )
      await h.shot('catch-me-up-no-model')
      h.check(card.phase === 'no-model', `the card is in its no-model state: ${card.phase}`)
      h.check(
        /needs a model\. Download one/.test(card.text) && /Settings → Notes & AI/.test(card.text),
        `it says so plainly: "${card.text}"`
      )
      h.check(card.buttons.join() === 'Not now,Open Settings', `and offers ${card.buttons.join()}`)
      await h.clickSelector('#pane-call .follow-card__actions .btn--quiet')
      await h.expect(
        () => document.querySelector('#pane-call .follow')?.hidden === true,
        'Not now closes the card'
      )

      // So far: the same
      await h.clickSelector('.call-ins__tabs [data-panel-tab="transcript"]')
      await h.clickSelector('#pane-call .follow-mode__btn[data-view="sofar"]')
      const sofar = await h.until(
        () => {
          const body = document.querySelector('#pane-call .follow-sofar')
          const text = body?.querySelector('.follow-sofar__text')?.textContent.trim()
          return text ? { text, open: !!body.querySelector('.follow-sofar__settings') } : null
        },
        'the "so far" to say it needs a model',
        { ms: 60000 }
      )
      await h.shot('so-far-no-model')
      h.check(
        /needs a model\. Download one/.test(sofar.text) && sofar.open,
        `the "so far" says a model is needed and offers Settings: "${sofar.text.slice(0, 80)}"`
      )
      await h.clickSelector('#pane-call .follow-sofar__settings')
      await h.until(
        () => document.querySelector('.set-main .ai-models'),
        'Settings → Notes & AI to open'
      )
      h.check(true, 'Open Settings goes to Settings → Notes & AI')
      const catchUp = await h.js(() => {
        const row = [...document.querySelectorAll('.set-main .set-item')].find((r) =>
          /Catch me up when I join late/.test(r.querySelector('.set-item__name')?.textContent || '')
        )
        return row ? row.querySelector('.switch')?.getAttribute('aria-checked') : null
      })
      h.check(catchUp === 'true', 'Settings has the "Catch me up when I join late" switch, on')
      const downloading = await h.js(() => document.querySelectorAll('.ai-model.is-busy').length)
      h.check(downloading === 0, 'nothing downloaded by itself')

      // Back to the call from the dock, and out of it
      await require('../lib/settings')(h).close()
      const onCall = await h.js(() => document.getElementById('pane')?.dataset.pane === 'call')
      if (!onCall) await h.clickSelector('#call-dock .call-dock__back')
      await h.leaveCall()
      h.signal('b-left')

      // The call's notes: chapters need a model too
      await h.clickSelector('#pane-chat li.call-card button.call-card__open', { timeout: 120000 })
      await h.click('Transcript', { within: '#pane-notes .notes__tabs' })
      // this computer's own run waits a few seconds after the call, then finds no model
      const chapters = await h.until(() => {
        const box = document.querySelector('#pane-notes .notes-chapters')
        if (!box || box.querySelector('.notes-chapters__after')) return null
        const text = box?.querySelector('.notes-chapters__text')?.textContent.trim()
        return text ? { text, button: box.querySelector('.btn')?.textContent.trim() } : null
      }, 'the chapters to say they need a model')
      await h.shot('chapters-no-model')
      h.check(
        /need a model\. Download one/.test(chapters.text) && chapters.button === 'Open Settings',
        `the chapters say a model is needed and offer Settings: "${chapters.text.slice(0, 80)}"`
      )
      h.signal('b-done')
    }
  }
}
