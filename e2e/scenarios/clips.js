const pair = require('../lib/pair')
const { ROOM, AFTER, THEIRS, MINE, BUTTON, PANEL, PHOTOS, THEIRS_CLIP } = require('./clips/consts')
const { wholeClip, watchLive } = require('./clips/page')
const {
  install,
  started,
  count,
  ready,
  recordingNow,
  reviewing,
  closed,
  fmt
} = require('./clips/panel')
const { discards, photo } = require('./clips/recording')
const { held, shutterHold } = require('./clips/hold')
const { again, playing, notBlack, fits, underLimit } = require('./clips/playback')

module.exports = {
  order: 45,
  plan: [
    ['a', 'b'],
    ['a-again', 'b-again']
  ],
  timeout: 540000,
  speech: { a: 'ana' },
  cameras: { a: 2 },
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()
      await install(h)

      await h.clickSelector(BUTTON)
      await ready(h, 'the recorder opens on the camera, ready to record')
      const preview = await h.js(() =>
        window.lumaOf(document.querySelector('#pane-chat .recorder__preview'))
      )
      h.check(preview.max > 30, `the preview shows the camera's picture (${fmt(preview)})`)
      const opened = await h.js((sel) => {
        const panel = document.querySelector(sel)
        return {
          mode: panel.dataset.mode,
          status: panel.querySelector('.recorder__status').textContent
        }
      }, PANEL)
      h.check(
        opened.mode === 'video',
        'a click opens it on Video (the mode it was last used in, Video at first)'
      )
      h.check(
        /Nothing is sent until you press Send/.test(opened.status) && !/live/i.test(opened.status),
        `it says nothing is sent until Send (${opened.status})`
      )

      await h.clickSelector(PANEL + ' .recorder__record')
      await recordingNow(h, 'it records, and says nothing is sent yet')
      h.signal('recording')
      await h.untilFile('b-nothing', 120000)
      h.check(
        started(h) === 0 && (await count(h, MINE)) === 0,
        'while it records nothing went to the worker and nothing is in my chat'
      )

      await h.clickSelector(PANEL + ' .recorder__record')
      const review = await reviewing(h, 'Stop shows the recording to check, with its length')
      h.check(
        /^\d:\d\d · Nothing goes to /.test(review.status) &&
          review.discard === 'Discard' &&
          review.again === 'Record again' &&
          review.send === 'Send',
        `with Discard, Record again and Send (${review.status} | ${review.discard} | ${review.again} | ${review.send})`
      )
      await h.js(
        (sel) =>
          document
            .querySelector(sel + ' .recorder__take')
            .play()
            .then(() => true),
        PANEL
      )
      await h.expect(
        (sel) => {
          const video = document.querySelector(sel + ' .recorder__take')
          return !video.error && video.videoWidth > 0 && video.currentTime > 0.5
        },
        'the recording plays in the panel',
        { ms: 20000, args: [PANEL] }
      )
      const take = await h.js(
        (sel) => window.lumaOf(document.querySelector(sel + ' .recorder__take')),
        PANEL
      )
      h.check(take.max > 30, `the recording isn't black (${fmt(take)})`)
      await h.shot('review')
      h.check(started(h) === 0, 'still nothing sent while I check it')

      await h.clickSelector(PANEL + ' .recorder__send')
      await closed(h, 'Send closes the panel')
      const first = await h.waitMessage('clip-started', () => true, 30000, 'clip-started')
      await h.expect(
        wholeClip,
        'my video message is in the room, whole: its badge shows its length',
        { ms: 30000, args: [MINE] }
      )
      await underLimit(h, first)
      await h.sendMessage(AFTER)
      h.signal('sent')
      await h.untilFile('b-done', 240000)

      await discards(h)
      await photo(h)
      const heldId = await held(h, first.clipId)
      await h.untilFile('b-held-done', 240000)
      await shutterHold(h, [first.clipId, heldId])
      await h.untilFile('b-shutter-done', 240000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.untilFile('recording', 240000)
      await h.focus()
      await install(h)
      await h.js(`(${watchLive})()`)
      await h.sleep(3000)
      h.check(
        (await count(h, '#pane-chat .bubble--clip')) === 0,
        "while ana records, nothing of it is in the room's chat"
      )
      h.signal('b-nothing')

      await h.untilFile('sent', 120000)
      await h.expectMessage(AFTER, 60000)
      const badge = await h.expect(
        wholeClip,
        "ana's video message arrives whole: its badge shows its length",
        { ms: 60000, args: [THEIRS] }
      )
      h.log(`length ${badge}`)
      await h.clickSelector(THEIRS + ' .clip__play')
      await playing(h, THEIRS, 'it plays from the start')
      await notBlack(h, THEIRS, 'the recorded picture')
      await fits(h, THEIRS)
      h.check(!(await h.js(() => window.sawLive)), 'it never showed LIVE')

      await h.clickSelector(BUTTON)
      await h.expect(
        (sel) => document.querySelector(sel).dataset.state === 'ready',
        'my camera panel opens, ready',
        { ms: 30000, args: [PANEL] }
      )
      h.check(
        await h.js(
          (sel) =>
            document.querySelector(sel + ' .recorder__flip').hidden &&
            document.querySelector(sel + ' .recorder__camera-select[role="combobox"]').options
              .length === 1,
          PANEL
        ),
        'with one camera there is no Switch camera'
      )
      await h.clickSelector(PANEL + ' .recorder__cancel')
      await closed(h, 'Cancel closes it')
      h.signal('b-done')

      const name = await h.untilFile('photo', 240000)
      const size = await h.expect(
        (sel, file) => {
          const cell = [...document.querySelectorAll(sel)].find((el) => el.title === file)
          const img = cell?.querySelector('img')
          return cell?.closest('.bubble:not(.bubble--mine)') &&
            img &&
            !img.classList.contains('is-preview') &&
            img.naturalWidth > 0
            ? [img.naturalWidth, img.naturalHeight]
            : null
        },
        "ana's photo shows in the room as a photo message, full size",
        { ms: 120000, args: [PHOTOS, name] }
      )
      h.check(size[0] >= 1280, `the photo is the camera's full frame (${size.join('×')})`)
      const light = await h.js(
        (sel, file) =>
          window.lumaOf(
            [...document.querySelectorAll(sel)].find((el) => el.title === file).querySelector('img')
          ),
        PHOTOS,
        name
      )
      h.check(light.max > 30, `the photo isn't black (${fmt(light)})`)

      const clipId = await h.untilFile('held', 240000)
      const sel = THEIRS_CLIP(clipId)
      await h.expect(wholeClip, "ana's held recording is a video message, whole", {
        ms: 120000,
        args: [sel]
      })
      await h.clickSelector(sel + ' .clip__play')
      await playing(h, sel, 'the held video message plays')
      await notBlack(h, sel, 'its picture')
      h.check(
        (await count(h, THEIRS)) === 2,
        'only the two she sent arrived: Record again, Cancel and Discard sent nothing'
      )
      h.signal('b-held-done')

      const shutterId = await h.untilFile('shutter', 240000)
      const third = THEIRS_CLIP(shutterId)
      await h.expect(wholeClip, "ana's shutter hold is a video message, whole", {
        ms: 120000,
        args: [third]
      })
      await h.clickSelector(third + ' .clip__play')
      await playing(h, third, 'the shutter-held video message plays')
      await notBlack(h, third, 'its picture')
      h.check(!(await h.js(() => window.sawLive)), 'no video message ever showed LIVE')
      h.signal('b-shutter-done')
    },

    async 'a-again'(h) {
      await again(h, MINE)
      await h.clickSelector(BUTTON)
      await h.expect(
        (sel) => {
          const panel = document.querySelector(sel)
          return !panel.hidden && panel.dataset.mode === 'video'
        },
        'the camera panel opens on Video, the mode the shutter hold left, after a restart',
        { args: [PANEL] }
      )
      await h.clickSelector(PANEL + ' .recorder__cancel')
      h.signal('a-again-done')
      await h.untilFile('b-again-done', 240000)
    },

    async 'b-again'(h) {
      await again(h, THEIRS)
      h.signal('b-again-done')
      await h.untilFile('a-again-done', 240000)
    }
  }
}
