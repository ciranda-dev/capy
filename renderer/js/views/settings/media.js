// Audio & video: the microphone, camera and speaker calls use, each with a way to try it here: a level meter for the
// mic, a live preview for the camera, a test sound for the speaker. The choices live in the device's settings
// (media/devices.js). Everything this tab opens closes when it's left: no microphone, camera or audio stays on.
import { guardPane } from './dialog.js'
import { startMic } from '../../media/mic.js'
import { startMonitor } from '../../media/monitor.js'
import {
  listDevices,
  chosen,
  choose,
  cameraOf,
  useSpeaker,
  onDevicesChange
} from '../../media/devices.js'
import { icon } from '../../ui/icons.js'
import { select as uiSelect } from '../../ui/select.js'
import { t, liveWords } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import { snapSlot, snapLine, unavailable } from '../../ui/snap-note.js'
import { el, hero, panel, tile, button, switchRow, row } from './ui.js'
import { openCamera as openCallCamera } from '../../media/camera.js'
import * as backdrop from '../../media/backdrop.js'
import { createPicker, statusChip } from '../../ui/backdrop.js'
import { micDenied, cameraDenied, cameraBusy } from '../../media/denied.js'

export const id = 'media'
export const label = () => t('Audio & video')
export const blurb = () => t('Mic, camera, speaker')
export const navIcon = 'mic'
export const tone = 1

const MIC_ERRORS = liveWords(() => ({
  NotAllowedError: micDenied(),
  NotFoundError: t('No microphone found. Plug one in and try again.')
}))
const CAMERA_ERRORS = liveWords(() => ({
  NotAllowedError: cameraDenied(),
  NotFoundError: t('No camera found. Plug one in and try again.'),
  NotReadableError: cameraBusy(),
  BackgroundUnavailable: t(
    'Not available on this computer: Capy can’t use its graphics for this (no WebGL2).'
  )
}))
const EMPTY = liveWords(() => ({
  audioinput: t('No microphone found'),
  videoinput: t('No camera found'),
  audiooutput: t('No speaker found')
}))
const MISSING = liveWords(() => ({
  audioinput: t('Your saved microphone isn’t connected. Calls use the default until it’s back.'),
  videoinput: t('Your saved camera isn’t connected. Calls use another one until it’s back.'),
  audiooutput: t('Your saved speaker isn’t connected. Calls use the default until it’s back.')
}))

export const render = guardPane(build)

function build(root) {
  const top = hero({
    eyebrow: t('Audio & video'),
    title: t('Audio & video'),
    lede: t('The microphone, camera and speaker your calls use. Try them here before you join.')
  })

  const mic = picker('audioinput', t('Microphone'), 'mic')
  const camera = picker('videoinput', t('Camera'), 'video')
  const speaker = picker('audiooutput', t('Speaker'), 'volume')
  const pickers = [mic, camera, speaker]

  // Microphone: open it, watch its level, and hear it. The buttons keep the width of their longest label, so nothing
  // beside them moves
  const testMicLabel = fitLabel([t('Test your mic'), t('Stop')])
  const testMic = button('', 'btn av-test')
  testMic.append(icon('mic'), testMicLabel.element)
  const hearMicLabel = fitLabel([t('Hear my mic'), t('Stop hearing')])
  const hearMic = button('', 'btn av-test')
  hearMic.append(icon('volume'), hearMicLabel.element)
  hearMic.setAttribute('aria-pressed', 'false')

  // The meter: one bar, the microphone's level as mic.js reads it
  const track = el('span', 'av-level__track')
  track.setAttribute('role', 'meter')
  track.setAttribute('aria-label', t('Microphone level'))
  track.setAttribute('aria-valuemin', '0')
  track.setAttribute('aria-valuemax', '100')
  track.append(el('i', 'av-level__fill'))
  const levelRow = el('span', 'av-level')
  levelRow.append(track)
  const meter = el('div', 'av-meter')
  meter.append(levelRow)
  const micHint = el('p', 'set-hint av-hint', t('Speak, and the bar moves with your voice.'))
  // The hearing hint's line is kept empty until there is one
  const hearingHint = el('p', 'set-hint av-hint av-hearing-hint fit-line')
  const micTest = el('div', 'av-row av-mic')
  micTest.append(testMic, hearMic, meter)
  // a snap whose microphone or camera plug isn't connected says how to turn it on, in the panel where it failed (its
  // line where the error would be)
  const micSnap = snapSlot('av-snap', { title: false })
  const cameraSnap = snapSlot('av-snap', { title: false })

  // Camera: a live preview while the tab is open
  const video = el('video', 'av-preview__video')
  video.muted = true
  video.playsInline = true
  video.autoplay = true
  video.setAttribute('aria-label', t('Camera preview'))
  const shade = el('div', 'av-preview__shade')
  const shadeIcon = icon('video')
  const shadeTitle = el('p', 'av-preview__title', t('Camera off'))
  const shadeText = el('p', 'av-preview__text', t('Starting the camera…'))
  shade.append(shadeIcon, shadeTitle, shadeText)
  const badge = el('span', 'av-preview__badge', t('Only you see this'))
  // the background effect's state on the preview (getting ready, checking, too slow)
  const chipSlot = el('div', 'av-preview__chip')
  const preview = el('div', 'av-preview')
  preview.append(video, shade, chipSlot, badge)
  let stream = null // the camera preview's, read by the picker as it draws
  // Background in calls: the picker inline, the preview above showing the pick (it opens the camera as a call does)
  const backdropPicker = createPicker({
    inline: true,
    cameraOn: () => !!stream,
    osBlur: () => backdrop.systemBlur(stream)
  })
  const backdropBlock = el('div', 'av-backdrop')
  backdropBlock.append(
    row({
      icon: 'backdrop',
      tone: 0,
      title: t('Background in calls'),
      description: t(
        'Blurs your room or puts a picture behind you, on this computer, before your picture goes out. It can miss what you hold or what’s close to you.'
      )
    }),
    backdropPicker.element,
    el('p', 'set-hint', t('Calls only: photos and video messages go as the camera sees them.'))
  )
  // The camera panel's photos and videos as you see them, a mirror; off, as the camera sees them, for whoever needs a
  // sign or a page to read the right way round
  const mirror = switchRow({
    key: 'sendAsSeen',
    title: t('Send photos and videos as you see them'),
    description: t('Off, photos and videos go as the camera sees them.'),
    icon: 'switchCamera',
    tone: 2
  })

  // Speaker: two short notes through the chosen one
  const testSpeaker = button('', 'btn av-test')
  testSpeaker.append(icon('volume'), t('Play a test sound'))
  const speakerHint = el('p', 'set-hint av-hint', t('Two short notes, through the speaker above.'))
  const speakerTest = el('div', 'av-row')
  speakerTest.append(testSpeaker, speakerHint)

  root.append(
    top.head,
    panel(
      { title: t('Microphone'), description: t('What the people in your calls hear.') },
      mic.field,
      mic.missing,
      micTest,
      micHint,
      micSnap.element,
      hearingHint
    ),
    panel(
      {
        title: t('Camera'),
        description: t('What the people in your calls see when you turn your camera on.')
      },
      camera.field,
      camera.missing,
      preview,
      cameraSnap.element,
      backdropBlock,
      mirror
    ),
    panel(
      { title: t('Speaker'), description: t('Where you hear the people in your calls.') },
      speaker.field,
      speaker.missing,
      speakerTest
    ),
    el('p', 'av-note', t('Calls use these. You can also switch them during a call.'))
  )

  let shown = false
  let micHandle = null // the mic while it's being tested
  let micOpening = false
  let monitor = null // "Hear my mic", while the mic is open
  let monitorTurn = 0 // a newer monitor (or a close) makes an older one throw itself away
  let hearing = false // "Hear my mic" is on
  let cameraTurn = 0 // a newer open (or a hide) makes an older one throw its stream away
  let context = null // the test sound's AudioContext
  let offDevices = null

  paintMic()
  paintHear()

  // The lists, with the choices selected; labels come once the app may use the devices
  async function refresh() {
    let lists
    try {
      lists = await listDevices()
    } catch {
      return
    }
    // The camera picker shows the camera the preview really opened
    for (const item of pickers) {
      item.fill(lists[item.kind], item.kind === 'videoinput' ? cameraOf(stream) : '')
    }
  }

  function paintMic() {
    testMicLabel.show(micHandle ? t('Stop') : t('Test your mic'))
    testMic.replaceChildren(icon(micHandle ? 'micOff' : 'mic'), testMicLabel.element)
    testMic.setAttribute('aria-pressed', String(!!micHandle))
    meter.classList.toggle('is-live', !!micHandle)
    if (!micHandle) setLevel(0)
  }

  // mic.js's level, 0..1
  function setLevel(value) {
    const level = Math.min(1, Math.max(0, value || 0))
    track.style.setProperty('--level', level.toFixed(3))
    track.setAttribute('aria-valuenow', String(Math.round(level * 100)))
  }

  function paintHear() {
    hearMicLabel.show(hearing ? t('Stop hearing') : t('Hear my mic'))
    hearMic.replaceChildren(icon('volume'), hearMicLabel.element)
    hearMic.setAttribute('aria-pressed', String(hearing))
    hearingHint.textContent = hearing
      ? t('Use headphones, so the microphone doesn’t hear the room.')
      : ''
  }

  // "Hear my mic": the microphone played back as it is (media/monitor.js)
  async function startMonitorFor(handle) {
    const turn = ++monitorTurn
    if (monitor) monitor.stop()
    monitor = null
    try {
      const next = await startMonitor(handle.stream, { playing: hearing })
      if (turn !== monitorTurn || micHandle !== handle || !shown) return next.stop()
      next.setPlaying(hearing) // the switch may have changed while it was opening
      monitor = next
    } catch (err) {
      console.error('monitor:', err.message)
    }
  }

  function stopMonitor() {
    monitorTurn++
    if (monitor) monitor.stop()
    monitor = null
  }

  async function openMic() {
    if (micOpening) return
    micOpening = true
    micHint.className = 'set-hint av-hint'
    micHint.textContent = t('Speak, and the bar moves with your voice.')
    micSnap.clear()
    try {
      const handle = await startMic(setLevel, { onEnded: () => closeMic() })
      // Left the tab while macOS was asking: let it go at once
      if (shown) micHandle = handle
      else handle.stop()
      if (micHandle === handle) startMonitorFor(handle)
      refresh()
    } catch (err) {
      micHint.className = 'set-hint av-hint is-invalid'
      micHint.textContent = MIC_ERRORS[err.name] || t("Couldn't open the microphone.")
      // a snap without its microphone plug: its line, calm, and the note under it
      if (unavailable(err) && (await micSnap.check(['microphone']))) {
        micHint.className = 'set-hint av-hint'
        micHint.textContent = snapLine(['microphone'])
      }
    } finally {
      micOpening = false
      paintMic()
      paintHear()
    }
  }

  function closeMic() {
    if (!micHandle) return
    const old = micHandle
    micHandle = null
    hearing = false
    stopMonitor()
    old.stop()
    paintMic()
    paintHear()
  }

  testMic.addEventListener('click', () => {
    if (micHandle) closeMic()
    else openMic()
  })

  // Play the voice back, opening the mic first if it isn't open
  hearMic.addEventListener('click', async () => {
    if (!micHandle) {
      await openMic()
      if (!micHandle) return
    }
    hearing = !hearing
    if (monitor) monitor.setPlaying(hearing)
    paintHear()
  })

  mic.onPick(() => {
    if (!micHandle) return
    closeMic()
    openMic() // the one just picked
  })

  async function openCamera() {
    const turn = ++cameraTurn
    closeStream()
    preview.classList.remove('is-live', 'is-off')
    shadeText.textContent = t('Starting the camera…')
    cameraSnap.clear()
    try {
      const next = await openCallCamera()
      if (turn !== cameraTurn) {
        for (const track of next.getTracks()) track.stop()
        return
      }
      stream = next
      video.srcObject = stream
      video.play().catch(() => {})
      preview.classList.add('is-live')
      showChip()
      backdropPicker.refresh()
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (turn !== cameraTurn) return
          closeStream()
          cameraOff(t('The camera went away. Plug it back in, or pick another one.'))
        })
      }
      refresh()
    } catch (err) {
      if (turn !== cameraTurn) return
      cameraOff(CAMERA_ERRORS[err.name] || t("Couldn't open the camera."))
      // a snap without its camera plug: its line on the preview, and the note under it
      if (unavailable(err) && (await cameraSnap.check(['camera'])) && turn === cameraTurn) {
        cameraOff(snapLine(['camera']))
      }
    }
  }

  function cameraOff(reason) {
    preview.classList.remove('is-live')
    preview.classList.add('is-off')
    shadeText.textContent = reason
  }

  // Stops every track: what turns macOS's green camera light off
  function closeStream() {
    if (stream) for (const track of stream.getTracks()) track.stop()
    stream = null
    video.srcObject = null
    chipSlot.replaceChildren()
    backdropPicker.refresh()
  }

  function showChip() {
    chipSlot.replaceChildren(...[statusChip(backdrop.statusOf(stream))].filter(Boolean))
  }

  // the effect's state; too slow puts Background back to Off (nothing is sent from here)
  backdrop.onStatus((from, status) => {
    if (from !== stream || !shown) return
    showChip()
    if (status.status === 'slow') backdrop.slowShown(from, () => backdrop.save({ mode: 'off' }))
    if (status.status === 'failed') {
      closeStream()
      cameraOff(t('Your camera went off: the background effect couldn’t keep up.'))
    }
  })
  // A new pick: the preview takes it live, or opens the camera again
  backdrop.onChange(() => {
    if (!shown || !stream) return
    const was = stream
    backdrop
      .retune(was)
      .then((live) => {
        if (!live && was === stream && shown) openCamera()
        else showChip()
      })
      .catch(() => {})
  })

  camera.onPick(() => {
    if (shown) openCamera()
  })

  testSpeaker.addEventListener('click', async () => {
    if (!context) context = new window.AudioContext()
    await useSpeaker(context)
    if (context.state === 'suspended') await context.resume()
    playNotes(context)
    testSpeaker.disabled = true
    setTimeout(() => {
      testSpeaker.disabled = false
    }, 900)
  })

  speaker.onPick(() => {
    if (context) useSpeaker(context)
  })

  return {
    show() {
      if (shown) return
      shown = true
      offDevices = onDevicesChange(refresh)
      refresh()
      openCamera()
    },
    hide() {
      if (!shown) return
      shown = false
      cameraTurn++ // an open still on its way stops its own stream
      closeStream()
      closeMic()
      micSnap.clear()
      cameraSnap.clear()
      if (offDevices) offDevices()
      offDevices = null
      if (context) context.close()
      context = null
    }
  }
}

// A device select with its icon, kept on the remembered choice. onPick(fn) runs after the
// user picks one (it's saved first)
function picker(kind, name, iconName) {
  // the box is the standard's input (lg, for its tile) and Capy's select its control
  const field = el('div', 'input input--lg av-select')
  const select = uiSelect({ label: name, className: 'input__control av-select__control' })
  field.append(tile(iconName, 0, 'set-tile av-select__tile'), select)

  // The device is missing: the line under the select is kept empty until it is needed
  const missing = el('p', 'input-hint av-hint av-missing')

  let pickFn = () => {}
  select.addEventListener('change', () => {
    choose(kind, select.value)
    missing.textContent = ''
    pickFn()
  })

  return {
    kind,
    field,
    missing,
    onPick(fn) {
      pickFn = fn
    },
    // inUse: the device actually open, when nothing was picked
    fill(list, inUse = '') {
      const want = chosen(kind) || inUse
      const options = list.map((device) => ({ value: device.id, label: device.label }))
      if (options.length === 0) options.push({ value: '', label: EMPTY[kind] })
      select.setOptions(options)
      select.disabled = list.length === 0
      field.classList.toggle('is-off', list.length === 0) // the box says it too, recoloured
      const present = list.some((device) => device.id === want)
      // The system default, or the first camera (cameras have no default of their own)
      select.value = present ? want : list[0]?.id || ''
      missing.textContent = !chosen(kind) || present || list.length === 0 ? '' : MISSING[kind]
    }
  }
}

// Two short soft notes, C5 then G5, like the call's join chime
function playNotes(context) {
  const at = context.currentTime + 0.03
  for (const [offset, freq] of [
    [0, 523.25],
    [0.14, 783.99]
  ]) {
    const osc = context.createOscillator()
    const gain = context.createGain()
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, at + offset)
    gain.gain.linearRampToValueAtTime(0.12, at + offset + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + offset + 0.6)
    osc.connect(gain)
    gain.connect(context.destination)
    osc.start(at + offset)
    osc.stop(at + offset + 0.65)
  }
}
