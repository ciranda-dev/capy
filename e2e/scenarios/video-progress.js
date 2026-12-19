// A video message coming in says how it's coming, as a photo and a voice message do
// (files-progress.js, voice-progress.js). Ana records and sends one while Bruno looks at another
// room, so his device has the message and its key but none of its pieces. Ana quits. Bruno opens
// the room: the video message says "No device connected to you has it yet" over its stage, with no
// poster and its Play disabled with that reason as its title. Ana comes back: the pieces come, the
// line goes, the poster shows and it plays.
const fs = require('fs')
const path = require('path')
const kit = require('../lib/kit')

const ROOM = (h) => `Video progress ${h.tag}`
const ELSEWHERE = (h) => `Elsewhere ${h.tag}`
const CLIP = '#pane-chat .bubble--clip .clip'
const BUTTON = '#pane-chat form.composer .composer__video'
const PANEL = '#pane-chat .recorder'

module.exports = {
  order: 46,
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
      await h.clickSelector(BUTTON)
      await state(h, 'ready')
      await h.clickSelector(PANEL + ' .recorder__record')
      await state(h, 'recording')
      await h.sleep(4000)
      await h.clickSelector(PANEL + ' .recorder__record')
      await state(h, 'review')
      await h.clickSelector(PANEL + ' .recorder__send')
      await h.expect(
        (sel) => {
          const clip = document.querySelector(sel)
          return (
            clip &&
            !clip.classList.contains('is-pending') &&
            !clip.querySelector('.clip__play').disabled
          )
        },
        'my video message is in the room, whole',
        { ms: 60000, args: [CLIP] }
      )
      await h.sleep(3000) // its end reaches Bruno's log
      h.signal('video-sent')
      await h.untilFile('b-has-it', 180000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await h.createRoom(ELSEWHERE(h)) // the video message's room isn't on screen
      h.signal('b-elsewhere')
      await h.untilFile('video-sent', 240000)
      await h.poll(
        () => [...kit.messagesOf(h, roomId).values()].some((m) => m.clip && !m.locked),
        'the video message, open, while another room is on screen',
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
      await h.expect(
        (sel) => {
          const clip = document.querySelector(sel)
          const line = clip?.querySelector('.files-status')
          const text = line?.querySelector('.files-status__text').textContent.trim() || ''
          const play = clip?.querySelector('.clip__play')
          return (
            line &&
            !line.hidden &&
            line.dataset.state === 'waiting' &&
            /^No device connected to you has it yet$/.test(text) &&
            clip.getAttribute('aria-busy') === 'true' &&
            play.disabled &&
            play.title === text &&
            clip.querySelector('.clip__poster').hidden &&
            clip.querySelector('.clip__note').textContent === ''
          )
        },
        'the video message says it waits for ana, with no poster and Play waiting',
        { ms: 60000, args: [CLIP] }
      )
      await h.sleep(4000)
      h.check(
        await h.js((sel) => document.querySelector(sel + ' .clip__play').disabled, CLIP),
        'still waiting, Play stays disabled'
      )
      h.signal('b-waiting')

      // Ana is back: the pieces come, its poster shows and it plays
      await h.expect(
        (sel) => {
          const clip = document.querySelector(sel)
          return (
            !clip.querySelector('.clip__play').disabled &&
            clip.querySelector('.files-status').hidden &&
            clip.getAttribute('aria-busy') === 'false' &&
            !clip.querySelector('.clip__poster').hidden
          )
        },
        'the video message is ready, with its poster, once its pieces are here',
        { ms: 240000, args: [CLIP] }
      )
      await h.clickSelector(CLIP + ' .clip__play')
      await h.expect(
        (sel) => {
          const video = document.querySelector(sel + ' video')
          return !video.error && !video.paused && video.currentTime > 0.5
        },
        'it plays',
        { ms: 30000, args: [CLIP] }
      )
      h.signal('b-done')
    },

    async 'a-back'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.untilFile('b-done', 300000)
    }
  }
}

function state(h, name) {
  return h.expect(
    (sel, want) => document.querySelector(sel)?.dataset.state === want,
    `the recorder is ${name}`,
    { ms: 30000, args: [PANEL, name] }
  )
}

function readLog(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}
