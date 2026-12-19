// A photo goes as you saw it: a fake camera with a red mark on its left. The camera panel shows it
// as a mirror, so the mark is on the right there; the photo the shutter draws, the preview before
// Send and the photo bruno gets all have it on the right too, as on screen. So does a video message
// recorded from the same camera. Ana turns Settings → Audio & video's "Send photos and videos as
// you see them" off: the panel is still a mirror, as every self view is, but the photo to check and
// the one bruno gets have the mark on the left, as the camera sees it.
const pair = require('../lib/pair')
const flows = require('../lib/flows')

const ROOM = (h) => `Mirror ${h.tag}`
const PANEL = '#pane-chat .recorder'
const BUTTON = '#pane-chat form.composer .composer__video'
const PHOTOS = '#pane-chat .bubble--files[data-id] .files-cell'
const SWITCH = 'Send photos and videos as you see them'
const WIDTH = 640 // the fake camera's picture
const HEIGHT = 360

module.exports = {
  order: 46,
  plan: [['a', 'b']],
  timeout: 480000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()
      await install(h)
      await h.js(`(${fakeCamera})()`)

      // The panel: a camera that faces you is a mirror, the mark on the right
      await h.clickSelector(BUTTON)
      await ready(h, 'the camera panel opens, ready')
      await h.clickSelector(PANEL + ' .recorder__mode[data-mode="photo"]')
      await photoReady(h, 'Photo is ready')
      const panel = await sideOnScreen(h, PANEL + ' .recorder__preview')
      h.check(
        panel !== null && panel > 0.5,
        `the panel is a mirror: the mark is on the right (${fmt(panel)})`
      )

      // The shutter: the photo to check is what the panel showed, not the camera's raw frame
      await h.clickSelector(PANEL + ' .recorder__record')
      const still = await h.expect(
        (sel) => {
          const panel = document.querySelector(sel)
          const img = panel.querySelector('.recorder__still')
          return panel.dataset.state === 'review' && !img.hidden && img.naturalWidth > 0
            ? { width: img.naturalWidth, height: img.naturalHeight, side: window.redSideOf(img) }
            : null
        },
        'the photo shows to check',
        { ms: 15000, args: [PANEL] }
      )
      h.check(
        still.width === WIDTH && still.height === HEIGHT,
        `the photo is the camera's whole frame (${still.width}×${still.height})`
      )
      h.check(
        still.side !== null && still.side > 0.5,
        `the photo to check has the mark on the right, as the panel showed it (${fmt(still.side)})`
      )
      await h.clickSelector(PANEL + ' .recorder__send')
      await h.expect((sel) => document.querySelector(sel).hidden, 'Send closes the panel', {
        ms: 30000,
        args: [PANEL]
      })
      const on = await mine(h, 'the first photo is in my room')
      h.signal('on-photo', on)
      await h.untilFile('b-on', 120000)

      // A video message from the same camera: recorded mirrored, so its own check has the mark
      // on the right too. The panel opens as it was last used (a photo), so Video is picked
      await h.clickSelector(BUTTON)
      await ready(h, 'the panel opens, ready')
      await h.clickSelector(PANEL + ' .recorder__mode[data-mode="video"]')
      await videoReady(h, 'the panel is on Video, ready')
      await h.clickSelector(PANEL + ' .recorder__record')
      await h.expect(
        (sel) => document.querySelector(sel).dataset.state === 'recording',
        'it records',
        { ms: 30000, args: [PANEL] }
      )
      await h.sleep(2000)
      await h.clickSelector(PANEL + ' .recorder__record')
      const take = await h.expect(
        (sel) => {
          const panel = document.querySelector(sel)
          const video = panel.querySelector('.recorder__take')
          if (panel.dataset.state !== 'review' || video.hidden || video.readyState < 2) return null
          const side = window.redSideOf(video)
          return side === null ? null : { side, width: video.videoWidth, height: video.videoHeight }
        },
        'the recording shows to check',
        { ms: 30000, args: [PANEL] }
      )
      h.check(
        take.side > 0.5,
        `the video message to check has the mark on the right, as it was recorded (${fmt(take.side)})`
      )
      h.log(`recording ${take.width}×${take.height}`)
      await h.clickSelector(PANEL + ' .recorder__cancel')
      await h.expect((sel) => document.querySelector(sel).hidden, 'Discard closes the panel', {
        args: [PANEL]
      })

      // The switch off: the panel still shows a mirror, as a call's own tile does, but what's
      // taken and sent is as the camera has it
      await flows.openSettings(h, 'Audio & video')
      await h.click(SWITCH)
      h.check(
        await h.js(
          () => JSON.parse(localStorage.getItem('capy:settings') || '{}').sendAsSeen === false
        ),
        'the switch is off, kept on this device'
      )
      await flows.backToRooms(h)
      await h.clickSelector(BUTTON)
      await ready(h, 'the camera panel opens again, ready')
      await h.clickSelector(PANEL + ' .recorder__mode[data-mode="photo"]')
      await photoReady(h, 'Photo is ready again')
      const stillPanel = await sideOnScreen(h, PANEL + ' .recorder__preview')
      h.check(
        stillPanel !== null && stillPanel > 0.5,
        `with the switch off the panel is still a mirror (${fmt(stillPanel)})`
      )
      await h.clickSelector(PANEL + ' .recorder__record')
      const raw = await h.expect(
        (sel) => {
          const panel = document.querySelector(sel)
          const img = panel.querySelector('.recorder__still')
          return panel.dataset.state === 'review' && !img.hidden && img.naturalWidth > 0
            ? window.redSideOf(img)
            : null
        },
        'the photo shows to check',
        { ms: 15000, args: [PANEL] }
      )
      h.check(
        raw !== null && raw < 0.5,
        `with the switch off the photo has the mark on the other side, as the camera sees it (${fmt(raw)})`
      )
      await h.clickSelector(PANEL + ' .recorder__send')
      await h.expect((sel) => document.querySelector(sel).hidden, 'Send closes the panel', {
        ms: 30000,
        args: [PANEL]
      })
      const off = await mine(h, 'the second photo is in my room', on)
      h.signal('off-photo', off)
      await h.untilFile('b-off', 120000)
      h.signal('a-done')
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.focus()
      await install(h)

      const on = await h.untilFile('on-photo', 240000)
      const right = await photoSide(h, on)
      h.check(
        right !== null && right > 0.5,
        `the photo bruno gets has the mark on the right, as ana saw it (${fmt(right)})`
      )
      h.signal('b-on')

      const off = await h.untilFile('off-photo', 240000)
      const left = await photoSide(h, off)
      h.check(
        left !== null && left < 0.5,
        `with the switch off, the photo bruno gets has the mark on the other side (${fmt(left)})`
      )
      h.signal('b-off')
      await h.untilFile('a-done', 120000)
    }
  }
}

// The side of the mark in what the window shows at `selector`, from capturePage's pixels (CSS
// transforms included): 0 at the left, 1 at the right. A red mark is the channel that is high
// with the other two low, whether the bitmap comes BGRA or RGBA
async function sideOnScreen(h, selector) {
  const rect = await h.until(
    (sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect()
      return r?.width > 0 && r?.height > 0
        ? {
            x: Math.ceil(r.left),
            y: Math.ceil(r.top),
            width: Math.floor(r.width),
            height: Math.floor(r.height)
          }
        : null
    },
    `${selector} on screen`,
    { args: [selector] }
  )
  const image = await h.win.webContents.capturePage(rect)
  const pixels = image.resize({ width: 160, height: 90 }).toBitmap()
  const width = Math.round(pixels.length / 4 / 90)
  let sum = 0
  let count = 0
  for (let at = 0; at < pixels.length; at += 4) {
    const one = pixels[at]
    const two = pixels[at + 1]
    const three = pixels[at + 2]
    const red = (one > 140 && two < 90 && three < 90) || (three > 140 && one < 90 && two < 90)
    if (!red) continue
    sum += (at / 4) % width
    count++
  }
  return count > 20 ? sum / count / (width - 1) : null
}

// Ana's newest photo message, by the name its cell shows; `not` is the one she sent before,
// which stays in the room, so the new one is the first with another name
function mine(h, what, not = '') {
  return h.expect(
    (sel, old) => {
      const cell = [...document.querySelectorAll(sel)]
        .filter((el) => el.closest('.bubble--mine') && /^Photo .+\.jpg$/.test(el.title))
        .pop()
      return cell &&
        cell.title !== old &&
        !cell.querySelector('img')?.classList.contains('is-preview')
        ? cell.title
        : null
    },
    what,
    { ms: 60000, args: [PHOTOS, not] }
  )
}

// The side of the mark in the photo bruno's app shows under this name
function photoSide(h, name) {
  return h.expect(
    (sel, file) => {
      const cell = [...document.querySelectorAll(sel)].find((el) => el.title === file)
      const img = cell?.querySelector('img')
      if (!img || img.classList.contains('is-preview') || !img.naturalWidth) return null
      return window.redSideOf(img)
    },
    `ana's photo (${name}) arrives`,
    { ms: 120000, args: [PHOTOS, name] }
  )
}

function ready(h, what) {
  return h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      return panel && !panel.hidden && panel.dataset.state === 'ready'
    },
    what,
    { ms: 30000, args: [PANEL] }
  )
}

function photoReady(h, what) {
  return h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      const video = panel.querySelector('.recorder__preview')
      return (
        panel.dataset.state === 'ready' && panel.dataset.mode === 'photo' && video.videoWidth > 0
      )
    },
    what,
    { ms: 30000, args: [PANEL] }
  )
}

function videoReady(h, what) {
  return h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      const video = panel.querySelector('.recorder__preview')
      return (
        panel.dataset.state === 'ready' && panel.dataset.mode === 'video' && video.videoWidth > 0
      )
    },
    what,
    { ms: 30000, args: [PANEL] }
  )
}

function fmt(side) {
  return side === null ? 'no mark' : 'at ' + side.toFixed(2)
}

function install(h) {
  return h.js(`window.redSideOf = ${redSideOf}; true`)
}

// In the page: a fake camera with a red mark on its left, as a real one would see it. Every
// getUserMedia that asks for video gets a fresh capture of the same canvas, so opening another
// camera or closing the panel doesn't stop the picture. A canvas captured with nothing drawn
// since gives that capture no frame at all (Chromium sends one only for a canvas that changed),
// so the scene is painted again every 100 ms, as a camera would keep sending it
function fakeCamera() {
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 360
  const context = canvas.getContext('2d')
  const paint = () => {
    context.fillStyle = '#202030'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#ff3b30'
    context.fillRect(0, 0, 110, canvas.height)
  }
  paint()
  setInterval(paint, 100)
  window.__fakeCamera = canvas
  const media = navigator.mediaDevices
  const real = media.getUserMedia.bind(media)
  // A video message has the microphone's sound in it (the panel plays it back as video/webm with
  // vp8 and opus), so a request for audio too gets the page's real (fake) microphone beside it
  media.getUserMedia = async (constraints = {}) => {
    if (!constraints.video) return real(constraints)
    const stream = canvas.captureStream(10)
    if (constraints.audio) {
      for (const track of (await real({ audio: constraints.audio })).getAudioTracks()) {
        stream.addTrack(track)
      }
    }
    return stream
  }
}

// In the page: where the red mark sits in an image or a video's frame, 0 at its left and 1 at
// its right (null when there's no mark yet)
function redSideOf(el) {
  const width = el.videoWidth || el.naturalWidth
  const height = el.videoHeight || el.naturalHeight
  if (!width || !height) return null
  const canvas = document.createElement('canvas')
  canvas.width = 80
  canvas.height = 45
  const context = canvas.getContext('2d', { willReadFrequently: true })
  try {
    context.drawImage(el, 0, 0, canvas.width, canvas.height)
  } catch {
    return null
  }
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data
  let sum = 0
  let count = 0
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const at = (y * canvas.width + x) * 4
      if (data[at] > 140 && data[at + 1] < 90 && data[at + 2] < 90) {
        sum += x
        count++
      }
    }
  }
  return count > 5 ? sum / count / (canvas.width - 1) : null
}
