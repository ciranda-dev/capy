// A voice message coming in says how it's coming, as a photo does (files-progress.js). Ana and
// Bruno share a room; Bruno looks at another room while Ana records and sends a voice message, so
// his device has the message and its key but none of its pieces. Ana quits. Bruno opens the room:
// the voice message says "No device connected to you has it yet" under its waveform, its Play is
// disabled with that reason as its title. Ana comes back: the pieces come, the line goes and Play
// works.
const fs = require('fs')
const path = require('path')
const kit = require('../lib/kit')

const ROOM = (h) => `Voice progress ${h.tag}`
const ELSEWHERE = (h) => `Elsewhere ${h.tag}`
const MIC = '#pane-chat form.composer button.composer__action'
const VOICE = '#pane-chat .bubble--voice .voice'

module.exports = {
  order: 41,
  plan: [[['a', { until: 'b-waiting' }, 'a-back'], 'b']],
  timeout: 420000,
  speech: { a: 'ana' },
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-elsewhere', 240000)
      await h.focus()
      await h.until(
        (sel) => document.querySelector(sel)?.getAttribute('aria-label') === 'Record voice message',
        'the mic button',
        { args: [MIC] }
      )
      await h.clickSelector(MIC)
      await h.expect(
        (sel) => document.querySelector(sel).closest('form').classList.contains('composer--voice'),
        'the mic starts a recording',
        { args: [MIC] }
      )
      await h.sleep(5000)
      await h.clickSelector(MIC) // Stop: into its review
      await h.until(
        (sel) => document.querySelector(sel)?.getAttribute('aria-label') === 'Send voice message',
        'its review',
        { args: [MIC] }
      )
      await h.clickSelector(MIC) // Send
      await h.expect(
        (sel) => document.querySelectorAll(sel + '.is-ready').length === 1,
        'my voice message is in the room, with all its pieces here',
        { ms: 60000, args: [VOICE] }
      )
      await h.sleep(3000) // its end reaches Bruno's log
      h.signal('voice-sent')
      // Bruno has the message and its key, then Ana goes
      await h.untilFile('b-has-it', 180000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await h.createRoom(ELSEWHERE(h)) // the voice message's room isn't on screen
      h.signal('b-elsewhere')
      await h.untilFile('voice-sent', 240000)
      await h.poll(
        () => [...kit.messagesOf(h, roomId).values()].some((m) => m.voice && !m.locked),
        'the voice message, open, while another room is on screen',
        120000,
        500
      )
      await h.sleep(4000) // and its end
      h.check(true, 'the message and its key are here')
      h.signal('b-has-it')
      await h.poll(() => kit.othersOnline(h, roomId) === 0, 'ana to go offline', 120000)
      await h.poll(
        () => /Worker exited/.test(readLog(path.join(h.work, 'a.log'))),
        "ana's app to quit",
        60000,
        500
      )
      h.check(true, "ana's app has quit")

      await h.openRoom(ROOM(h))
      await h.js((sel) => {
        window.seenStates = []
        const look = () => {
          const line = document.querySelector(sel + ' .files-status')
          const state = line && !line.hidden ? line.dataset.state : 'hidden'
          if (window.seenStates.at(-1) !== state) window.seenStates.push(state)
        }
        new MutationObserver(look).observe(document.getElementById('pane-chat'), {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true
        })
        look()
      }, VOICE)
      await h.expect(
        (sel) => {
          const voice = document.querySelector(sel)
          const line = voice?.querySelector('.files-status')
          const text = line?.querySelector('.files-status__text').textContent.trim() || ''
          const play = voice?.querySelector('.voice__play')
          return (
            line &&
            !line.hidden &&
            line.dataset.state === 'waiting' &&
            /^No device connected to you has it yet$/.test(text) &&
            voice.getAttribute('aria-busy') === 'true' &&
            play.disabled &&
            play.title === text &&
            !voice.classList.contains('is-ready')
          )
        },
        'the voice message says it waits for ana, and Play waits with it',
        { ms: 60000, args: [VOICE] }
      )
      await h.sleep(4000)
      h.check(
        await h.js((sel) => document.querySelector(sel + ' .voice__play').disabled, VOICE),
        'still waiting, Play stays disabled'
      )
      h.signal('b-waiting')

      // Ana is back: the pieces come and it plays
      await h.expect(
        (sel) => {
          const voice = document.querySelector(sel)
          return (
            voice.classList.contains('is-ready') &&
            !voice.querySelector('.voice__play').disabled &&
            voice.querySelector('.files-status').hidden &&
            voice.getAttribute('aria-busy') === 'false'
          )
        },
        'the voice message is ready once all of it is here',
        { ms: 240000, args: [VOICE] }
      )
      const states = await h.js(() => window.seenStates)
      h.log('states seen: ' + states.join(' → '))
      h.check(states.includes('waiting') && states.at(-1) === 'hidden', 'waiting, then gone')
      await h.clickSelector(VOICE + ' .voice__play')
      await h.expect(
        (sel) => {
          const audio = document.querySelector(sel + ' audio')
          return audio && !audio.paused && audio.currentTime > 0.5
        },
        'it plays',
        { ms: 30000, args: [VOICE] }
      )
      h.signal('b-done')
    },

    async 'a-back'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.untilFile('b-done', 300000)
    }
  }
}

function readLog(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}
