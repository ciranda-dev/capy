// Chat photos coming in say how they're coming. Ana and Bruno share a room; Bruno looks at another
// room while Ana sends ten photos in one message (each about 9.4 MB of noise, under the 10 MB a
// file in an ordinary message may be, since a bigger one is a big file with a Download card of its
// own; about 94 MB in all, so it takes a while), so his device has the message and its key but none
// of its bytes. Ana quits. Bruno opens the room: the photos are their blurred previews with "No
// device connected to you has it yet" over them, and nothing is requested from the blob server. Ana
// comes back: Bruno's photos come, their progress said as the worker measures it ("Downloading · x
// of y", the message's files together), and the photos themselves show.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { nativeImage } = require('electron')
const kit = require('../lib/kit')

const ROOM = (h) => `Progress ${h.tag}`
const ELSEWHERE = (h) => `Elsewhere ${h.tag}`
const CAPTION = 'The big beach photo'
// pixels: a PNG of opaque noise this big is about 9.4 MB (3 bytes a pixel, the alpha compresses
// away), under SEND_FILE (10 MB)
const SIDE = 1770
const PHOTOS = 10 // in one message (its most): some 94 MB, long enough to measure a speed

module.exports = {
  order: 31,
  plan: [[['a', { until: 'b-waiting' }, 'a-back'], 'b']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-elsewhere', 240000)
      const photos = []
      for (let n = 1; n <= PHOTOS; n++) {
        const photo = path.join(h.work, `big-beach-${n}.png`)
        const bitmap = crypto.randomBytes(SIDE * SIDE * 4)
        for (let i = 3; i < bitmap.length; i += 4) bitmap[i] = 255 // opaque
        fs.writeFileSync(
          photo,
          nativeImage.createFromBitmap(bitmap, { width: SIDE, height: SIDE }).toPNG()
        )
        photos.push(photo)
      }
      const sizes = photos.map((photo) => fs.statSync(photo).size)
      h.check(
        sizes.every((size) => size > 8e6 && size <= 10e6),
        `${PHOTOS} photos of 8 to 10 MB each (${sizes.map((size) => (size / 1e6).toFixed(1)).join(', ')} MB)`
      )
      await kit.sendFiles(h, photos, CAPTION)
      h.signal('photo-sent')
      // Bruno has the message and its key, then Ana goes
      await h.untilFile('b-has-it', 180000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await h.createRoom(ELSEWHERE(h)) // the photo's room isn't on screen
      h.signal('b-elsewhere')
      await h.untilFile('photo-sent', 240000)
      await h.poll(
        () =>
          [...kit.messagesOf(h, roomId).values()].some(
            (m) =>
              m.text === CAPTION &&
              !m.locked &&
              m.files?.length === PHOTOS &&
              m.files.every((file) => !file.big)
          ),
        'the photos message, open, ordinary files, while another room is on screen',
        120000,
        500
      )
      h.check(true, 'the message and its key are here')
      h.signal('b-has-it')
      await h.poll(() => kit.othersOnline(h, roomId) === 0, 'ana to go offline', 120000)
      h.check(true, 'ana is offline')
      // Her app's worker closes its connections last: until it has exited, she may still serve
      await h.poll(
        () => /Worker exited/.test(readLog(path.join(h.work, 'a.log'))),
        "ana's app to quit",
        60000,
        500
      )
      h.check(true, "ana's app has quit")

      // Every state the photo's line goes through, as it changes
      await h.openRoom(ROOM(h))
      await h.js(() => {
        window.seenStates = []
        window.seenTexts = []
        const look = () => {
          const line = document.querySelector('#pane-chat .bubble--files .files-status')
          const state = line && !line.hidden ? line.dataset.state : 'hidden'
          if (window.seenStates.at(-1) !== state) window.seenStates.push(state)
          const text = line?.querySelector('.files-status__text')?.textContent || ''
          if (text && window.seenTexts.at(-1) !== text) window.seenTexts.push(text)
        }
        new MutationObserver(look).observe(document.getElementById('pane-chat'), {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true
        })
        look()
      })
      await h.expect(
        () => {
          const bubble = document.querySelector('#pane-chat .bubble--files')
          const line = bubble?.querySelector('.files-status')
          return (
            line &&
            !line.hidden &&
            line.dataset.state === 'waiting' &&
            /^No device connected to you has it yet$/.test(
              line.querySelector('.files-status__text').textContent.trim()
            ) &&
            bubble.querySelector('.files')?.getAttribute('aria-busy') === 'true' &&
            bubble.querySelector('img.files-cell__img').classList.contains('is-preview')
          )
        },
        'the photo says it waits for ana, over its blurred preview',
        { ms: 60000 }
      )
      await h.sleep(5000)
      h.check(
        await h.js(() =>
          document
            .querySelector('#pane-chat .bubble--files img.files-cell__img')
            .classList.contains('is-preview')
        ),
        'still waiting, the photo stays its preview'
      )
      h.signal('b-waiting')

      // Ana is back: the photo comes
      await h.expect(
        () => {
          const bubble = document.querySelector('#pane-chat .bubble--files')
          const img = bubble?.querySelector('img.files-cell__img')
          return (
            img &&
            !img.classList.contains('is-preview') &&
            img.naturalWidth > 0 &&
            bubble.querySelector('.files-status').hidden &&
            bubble.querySelector('.files').getAttribute('aria-busy') === 'false'
          )
        },
        'the photo shows once all of it is here',
        { ms: 240000 }
      )
      const states = await h.js(() => window.seenStates)
      const texts = await h.js(() => window.seenTexts)
      h.log('states seen: ' + states.join(' → '))
      h.log('lines seen: ' + texts.join(' | '))
      h.check(states.at(-1) === 'hidden', 'the line is gone once it is done')
      const downloading = texts.filter((text) => text.startsWith('Downloading'))
      h.check(
        downloading.every((text) =>
          /^Downloading · [\d.]+ (B|KB|MB) of [\d.]+ MB( · [\d.]+ (B|KB|MB)\/s)?( · about [\d hmins]+ left)?( · from \d+ (device|devices))?$/.test(
            text
          )
        ),
        `its progress said in bytes, and only what was measured (${downloading.length} lines)`
      )
      const quick = downloading.filter((text) => /\/s/.test(text))
      h.log(`lines with a speed: ${quick.length}${quick.length ? ' e.g. ' + quick.at(-1) : ''}`)
      h.check(quick.length > 0, 'and some of them have a speed, measured by the worker')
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
