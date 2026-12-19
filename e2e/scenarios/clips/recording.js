const { BUTTON, PANEL, PHOTOS, MINE } = require('./consts')
const { started, count, ready, recordingNow, reviewing, closed, fmt } = require('./panel')

// Nothing goes until Send: Record again, Cancel while it records and Discard send nothing
async function discards(h) {
  const before = started(h)
  const mine = await count(h, MINE)
  await h.clickSelector(BUTTON)
  await ready(h, 'the panel opens again, ready')
  await h.clickSelector(PANEL + ' .recorder__record')
  await recordingNow(h, 'it records again')
  await h.sleep(1500)
  await h.clickSelector(PANEL + ' .recorder__record')
  await reviewing(h, 'Stop: the recording to check')
  await h.clickSelector(PANEL + ' .recorder__retake')
  await h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      return (
        panel.dataset.state === 'ready' &&
        panel.querySelector('.recorder__take').hidden &&
        !panel.querySelector('.recorder__record').hidden
      )
    },
    'Record again goes back to the camera, the recording gone',
    { ms: 15000, args: [PANEL] }
  )
  await h.clickSelector(PANEL + ' .recorder__record')
  await recordingNow(h, 'it records again, Cancel at hand')
  await h.sleep(1500)
  await h.clickSelector(PANEL + ' .recorder__cancel')
  await closed(h, 'Cancel while it records closes', 10000)
  await h.clickSelector(BUTTON)
  await ready(h, 'the panel opens again, ready')
  await h.clickSelector(PANEL + ' .recorder__record')
  await recordingNow(h, 'it records once more')
  await h.sleep(1500)
  await h.clickSelector(PANEL + ' .recorder__record')
  await reviewing(h, 'Stop: the recording to check')
  await h.clickSelector(PANEL + ' .recorder__cancel')
  await closed(h, 'Discard closes the panel', 10000)
  await h.sleep(3000)
  h.check(
    started(h) === before && (await count(h, MINE)) === mine,
    'Record again, Cancel and Discard sent nothing'
  )
}

// The panel's Photo side: the switch, Switch camera (two cameras here), the shutter, the
// photo to check and Send, which shares it as a photo message
async function photo(h) {
  await h.clickSelector(BUTTON)
  await h.expect(
    (sel) => document.querySelector(sel).dataset.state === 'ready',
    'the panel opens again, ready',
    { ms: 30000, args: [PANEL] }
  )
  await h.clickSelector(PANEL + ' .recorder__mode[data-mode="photo"]')
  const shown = await h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      const radio = panel.querySelector('.recorder__mode[data-mode="photo"]')
      const stream = panel.querySelector('.recorder__preview').srcObject
      return panel.dataset.mode === 'photo' &&
        panel.dataset.state === 'ready' &&
        radio.getAttribute('aria-checked') === 'true' &&
        stream
        ? {
            title: panel.querySelector('.recorder__title').textContent,
            status: panel.querySelector('.recorder__status').textContent,
            audio: stream.getAudioTracks().length
          }
        : null
    },
    'the switch goes to Photo, the camera ready',
    { ms: 30000, args: [PANEL] }
  )
  h.check(
    shown.title === 'Photo' && /check it before/.test(shown.status) && shown.audio === 0,
    `Photo: its title and line, and no microphone (${shown.title}: ${shown.status})`
  )

  // Switch camera: shown with two cameras, it goes to the other one and the list follows
  const before = await h.js((sel) => {
    const panel = document.querySelector(sel)
    return panel.querySelector('.recorder__flip').hidden
      ? null
      : panel.querySelector('.recorder__camera-select[role="combobox"]').value
  }, PANEL)
  h.check(before !== null, 'with two cameras, Switch camera is on the picture')
  await h.clickSelector(PANEL + ' .recorder__flip')
  const switched = await h.expect(
    (sel, from) => {
      const panel = document.querySelector(sel)
      const value = panel.querySelector('.recorder__camera-select[role="combobox"]').value
      const track = panel.querySelector('.recorder__preview').srcObject?.getVideoTracks()[0]
      const saved = JSON.parse(localStorage.getItem('capy:settings') || '{}').cameraId
      return panel.dataset.state === 'ready' &&
        value !== from &&
        track?.getSettings().deviceId === value &&
        saved === value
        ? track.label
        : null
    },
    'Switch camera opens the other camera, the list and Audio & video in step',
    { ms: 30000, args: [PANEL, before] }
  )
  h.log(`camera: ${switched}`)

  await h.clickSelector(PANEL + ' .recorder__record') // the shutter
  const still = await h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      const img = panel.querySelector('.recorder__still')
      const preview = panel.querySelector('.recorder__preview')
      return panel.dataset.state === 'review' &&
        !img.hidden &&
        img.naturalWidth > 0 &&
        !panel.querySelector('.recorder__send').hidden &&
        !panel.querySelector('.recorder__retake').hidden
        ? { width: img.naturalWidth, track: preview.videoWidth }
        : null
    },
    'the photo shows to check, with Retake and Send',
    { ms: 15000, args: [PANEL] }
  )
  h.check(
    still.width === still.track && still.width >= 1280,
    `the photo is the camera's whole frame (${still.width} px, the camera ${still.track})`
  )
  const light = await h.js(
    (sel) => window.lumaOf(document.querySelector(sel + ' .recorder__still')),
    PANEL
  )
  h.check(light.max > 30, `the photo isn't black (${fmt(light)})`)
  await h.clickSelector(PANEL + ' .recorder__send')
  await closed(h, 'Send closes the panel')
  const name = await h.expect(
    (sel) => {
      const cell = [...document.querySelectorAll(sel)].find(
        (el) => el.closest('.bubble--mine') && /^Photo .+\.jpg$/.test(el.title)
      )
      return cell?.title || null
    },
    'my photo is in the room as a photo message',
    { ms: 60000, args: [PHOTOS] }
  )
  h.signal('photo', name)
}

module.exports = { discards, photo }
