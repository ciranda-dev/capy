const kit = require('../../lib/kit')
const { ROOM, AFTER, MAX_CLIP, LEAST_SECONDS } = require('./consts')
const { fmt, install } = require('./panel')

// After a restart: the poster (a frame of it), then it plays from the start
async function again(h, sel) {
  h.check((await h.booted()) === 'main', 'opens signed in')
  await h.roomOpen(ROOM(h), 60000)
  await h.focus()
  await install(h)
  await h.expectMessage(AFTER, 60000)
  // a poster is asked for once its bubble is on screen
  await h.js((clip) => document.querySelector(clip)?.scrollIntoView({ block: 'center' }), sel)
  await h.expect(
    (clip) => {
      const poster = document.querySelector(clip + ' .clip__poster')
      return poster && !poster.hidden && poster.naturalWidth > 0
    },
    'the video message is still there, with its poster',
    { ms: 60000, args: [sel] }
  )
  const poster = await h.js(
    (clip) => window.lumaOf(document.querySelector(clip + ' .clip__poster')),
    sel
  )
  h.check(poster.max > 30, `the poster isn't black (${fmt(poster)})`)
  await fits(h, sel)
  await h.clickSelector(sel + ' .clip__play')
  await playing(h, sel, 'it still plays after the restart')
  await notBlack(h, sel, 'its picture')
}

// The clip's video plays: it has a picture and its time goes on
async function playing(h, sel, what) {
  const first = await h.until(
    (clip) => {
      const video = document.querySelector(clip + ' video')
      return video && !video.paused && video.videoWidth > 0 && video.currentTime > 0
        ? video.currentTime
        : null
    },
    what + ' (a picture)',
    { ms: 60000, args: [sel] }
  )
  await h.expect(
    (clip, from) => {
      const video = document.querySelector(clip + ' video')
      return !video.error && video.currentTime > from + 0.4
    },
    what,
    { ms: 20000, args: [sel, first] }
  )
}

// A frame of the playing video, drawn on a canvas, isn't black
async function notBlack(h, sel, what) {
  const light = await h.js((clip) => window.lumaOf(document.querySelector(clip + ' video')), sel)
  h.check(light.max > 30 && light.mean > 8, `${what} isn't black (${fmt(light)})`)
}

// The bubble is as wide as its video (with its padding), and the video fills the player
async function fits(h, sel) {
  const box = await h.js((clip) => {
    const element = document.querySelector(clip)
    const video = element.querySelector('video')
    const poster = element.querySelector('.clip__poster')
    const bubble = element.closest('.bubble').getBoundingClientRect()
    const player = element.getBoundingClientRect()
    const width = video.videoWidth || poster.naturalWidth
    const height = video.videoHeight || poster.naturalHeight
    return {
      bubble: bubble.width,
      player: player.width,
      ratio: player.width / player.height,
      video: width / height,
      width,
      height
    }
  }, sel)
  h.check(
    box.bubble <= box.player + 12 && Math.abs(box.ratio - box.video) < 0.03,
    `the bubble fits its video (bubble ${Math.round(box.bubble)}px, player ${Math.round(box.player)}px at ${box.ratio.toFixed(2)}, video ${box.width}×${box.height})`
  )
}

// The clip's pieces as the worker serves them, their bytes over its length: at that rate the
// 10 MB a video message can be last at least LEAST_SECONDS
async function underLimit(h, { roomId, clipId }) {
  const clip = await h.poll(
    async () => {
      const answer = await kit.ask(h, { type: 'get-clip', roomId, clipId }, 'clip', (m) => {
        return m.clipId === clipId
      })
      return answer.done && answer.fragments.length > 0 && answer
    },
    'the video message whole in my worker',
    30000,
    1000
  )
  // Each piece from the blob server, as the player fetches it
  const bytes = await h.js(
    async (links) => {
      let total = 0
      for (const link of links) total += (await (await fetch(link)).arrayBuffer()).byteLength
      return total
    },
    clip.fragments.map((piece) => piece.link)
  )
  const seconds = clip.fragments.length // one-second pieces
  const rate = bytes / seconds
  h.log(`video message: ${bytes} bytes in ${seconds} pieces, ${Math.round(rate / 1000)} kB/s`)
  h.check(bytes > 0 && bytes <= MAX_CLIP, `it holds at most 10 MB (${bytes} bytes)`)
  h.check(
    MAX_CLIP / rate >= LEAST_SECONDS,
    `at that rate 10 MB last ${Math.round(MAX_CLIP / rate)} s, at least ${LEAST_SECONDS} s`
  )
}

module.exports = { again, playing, notBlack, fits, underLimit }
