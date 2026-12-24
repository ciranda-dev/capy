import * as settings from '../../settings.js'
import { report } from '../../safe.js'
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
import { el, hero, panel, tile, button, switchRow, row, rows, keys, settingSwitch } from './ui.js'
import {
  MUTE,
  TALK,
  muteShortcut,
  talkKey,
  shortcutNames,
  talkName,
  shortcutOf,
  talkKeyOf
} from '../../keys.js'
import { openCamera as openCallCamera } from '../../media/camera.js'
import * as backdrop from '../../media/backdrop.js'
import { createPicker, statusChip } from '../../ui/backdrop.js'
import {
  micDenied,
  cameraDenied,
  micManaged,
  cameraManaged,
  cameraBusy
} from '../../media/denied.js'

export const id = 'media'
export const label = () => t('Audio & video')
export const blurb = () => t('Mic, camera, speaker')
export const navIcon = 'mic'
export const tone = 1

const MIC_ERRORS = liveWords(() => ({
  NotAllowedError: micDenied(),
  SecurityError: micManaged(),
  NotFoundError: t('No microphone found. Plug one in and try again.')
}))
const CAMERA_ERRORS = liveWords(() => ({
  NotAllowedError: cameraDenied(),
  SecurityError: cameraManaged(),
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

  const testMicLabel = fitLabel([t('Test your mic'), t('Stop')])
  const testMic = button('', 'btn av-test')
  testMic.append(icon('mic'), testMicLabel.element)
  const hearMicLabel = fitLabel([t('Hear my mic'), t('Stop hearing')])
  const hearMic = button('', 'btn av-test')
  hearMic.append(icon('volume'), hearMicLabel.element)
  hearMic.setAttribute('aria-pressed', 'false')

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
  const hearingHint = el('p', 'set-hint av-hint av-hearing-hint fit-line')
  const micTest = el('div', 'av-row av-mic')
  micTest.append(testMic, hearMic, meter)
  const micSnap = snapSlot('av-snap', { title: false })
  const noise = switchRow({
    key: 'noiseSuppression',
    title: t('Noise suppression'),
    description: t(
      'Takes out typing, fans and traffic around you, on this computer, before your voice goes out.'
    ),
    icon: 'mic',
    tone: 2
  })
  const cameraSnap = snapSlot('av-snap', { title: false })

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
  const chipSlot = el('div', 'av-preview__chip')
  const preview = el('div', 'av-preview')
  preview.append(video, shade, chipSlot, badge)
  let stream = null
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
  const mirror = switchRow({
    key: 'sendAsSeen',
    title: t('Send photos and videos as you see them'),
    description: t('Off, photos and videos go as the camera sees them.'),
    icon: 'switchCamera',
    tone: 2
  })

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
      hearingHint,
      noise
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
    keysPanel(),
    el('p', 'av-note', t('Calls use these. You can also switch them during a call.'))
  )

  let shown = false
  let micHandle = null
  let micOpening = false
  let monitor = null
  let monitorTurn = 0
  let hearing = false
  let cameraTurn = 0
  let context = null
  let offDevices = null
  let offNoise = null

  paintMic()
  paintHear()

  async function refresh() {
    let lists
    try {
      lists = await listDevices()
    } catch {
      return
    }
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

  async function startMonitorFor(handle) {
    const turn = ++monitorTurn
    if (monitor) monitor.stop()
    monitor = null
    try {
      const next = await startMonitor(handle.stream, { playing: hearing })
      if (turn !== monitorTurn || micHandle !== handle || !shown) return next.stop()
      next.setPlaying(hearing)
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
      if (shown) micHandle = handle
      else handle.stop()
      if (micHandle === handle) startMonitorFor(handle)
      refresh()
    } catch (err) {
      micHint.className = 'set-hint av-hint is-invalid'
      micHint.textContent = MIC_ERRORS[err.name] || t("Couldn't open the microphone.")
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
    openMic()
  })

  function rebuildMonitor() {
    if (micHandle) startMonitorFor(micHandle)
  }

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

  backdrop.onStatus((from, status) => {
    if (from !== stream || !shown) return
    showChip()
    if (status.status === 'slow') backdrop.slowShown(from, () => backdrop.save({ mode: 'off' }))
    if (status.status === 'failed') {
      closeStream()
      cameraOff(t('Your camera went off: the background effect couldn’t keep up.'))
    }
  })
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
      offNoise = settings.onChange('noiseSuppression', rebuildMonitor)
      refresh()
      openCamera()
    },
    hide() {
      if (!shown) return
      shown = false
      cameraTurn++
      closeStream()
      closeMic()
      micSnap.clear()
      cameraSnap.clear()
      if (offDevices) offDevices()
      offDevices = null
      if (offNoise) offNoise()
      offNoise = null
      if (context) context.close()
      context = null
    }
  }
}

function keysPanel() {
  const bridge = window.bridge
  const hint = el('p', 'set-hint av-hint')
  const say = (text, bad = false) => {
    hint.className = 'set-hint av-hint' + (bad ? ' is-invalid' : '')
    hint.textContent = text
  }
  const mute = recorder({
    label: t('Mute or unmute'),
    names: () => (muteShortcut() ? shortcutNames(muteShortcut()) : null),
    read: shortcutOf,
    waiting: t('Press the new keys, like {keys}. Esc keeps the old ones, Delete turns them off.', {
      keys: shortcutNames(MUTE).join(' ')
    }),
    say,
    async save(accelerator) {
      if (accelerator && (await bridge?.freeShortcut?.(accelerator)) === false) {
        return t('Another app uses these keys. Try others.')
      }
      settings.set('muteShortcut', accelerator)
    }
  })
  const talk = recorder({
    label: t('Push to talk key'),
    names: () => [talkName(talkKey())],
    read: talkKeyOf,
    waiting: t('Press a key you don’t type with, like {key} or F13. Esc keeps the old one.', {
      key: talkName(TALK)
    }),
    say,
    save(code) {
      settings.set('talkKey', code)
    }
  })
  const talkRow = row({
    icon: 'hand',
    tone: 2,
    title: t('Push to talk'),
    description:
      t('While you’re muted, hold the key to talk. Let go and you’re muted again.') +
      ' ' +
      t(
        'While you’re in a call, Capy listens only for your push-to-talk key. It keeps no keystrokes.'
      ),
    actions: [talk.button, settingSwitch('pushToTalk', t('Push to talk'))]
  })
  const access = el('div', 'av-row av-access')
  const allow = button(t('Allow in System Settings'), 'btn btn--sm')
  access.append(
    el(
      'p',
      'set-hint av-hint',
      t(
        'To hear the key while you’re in another app, Capy needs Accessibility in System Settings → Privacy & Security.'
      )
    ),
    allow
  )
  access.hidden = true
  const checkAccess = async () => {
    const needed = bridge?.platform === 'darwin' && settings.get('pushToTalk') === true
    access.hidden =
      !needed ||
      (await bridge.talkAccess(false).catch((err) => {
        report(err)
        return false
      })) === true
  }
  allow.addEventListener('click', async () => {
    await bridge.talkAccess(true).catch(report)
    checkAccess()
  })
  settings.onChange('pushToTalk', checkAccess)
  window.addEventListener('focus', checkAccess)
  checkAccess()
  return panel(
    {
      title: t('Keys in calls'),
      description: t(
        'They work from any app while you’re in a call, with Capy in the background too.'
      )
    },
    rows(
      row({
        icon: 'mic',
        tone: 0,
        title: t('Mute or unmute'),
        description: t('Press it once to mute, again to unmute.'),
        actions: [mute.button]
      }),
      talkRow
    ),
    access,
    hint
  )
}

function recorder({ label, names, read, waiting, say, save }) {
  const element = button('', 'btn av-keys')
  let stop = null
  const paint = () => {
    const shown = names()
    element.classList.toggle('is-recording', !!stop)
    element.replaceChildren(
      stop
        ? document.createTextNode(t('Press keys…'))
        : shown
          ? keys(...shown)
          : document.createTextNode(t('Off'))
    )
    element.setAttribute('aria-label', label + ': ' + (shown ? shown.join(' ') : t('Off')))
  }
  const end = () => {
    stop?.()
    stop = null
    paint()
  }
  element.addEventListener('click', () => {
    if (stop) return end()
    const onKey = async (event) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.key === 'Escape') {
        say('')
        return end()
      }
      const off = event.key === 'Backspace' || event.key === 'Delete'
      const value = off ? '' : read(event)
      if (value === null || (off && read === talkKeyOf)) return
      end()
      try {
        const problem = await save(value)
        say(problem || '', !!problem)
      } catch (err) {
        report(err)
        say(t('Couldn’t save these keys. Try again.'), true)
      }
    }
    document.addEventListener('keydown', onKey, true)
    const away = () => {
      say('')
      end()
    }
    element.addEventListener('blur', away)
    stop = () => {
      document.removeEventListener('keydown', onKey, true)
      element.removeEventListener('blur', away)
    }
    say(waiting)
    paint()
  })
  paint()
  return { button: element }
}

function picker(kind, name, iconName) {
  const field = el('div', 'input input--lg av-select')
  const select = uiSelect({ label: name, className: 'input__control av-select__control' })
  field.append(tile(iconName, 0, 'set-tile av-select__tile'), select)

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
    fill(list, inUse = '') {
      const want = chosen(kind) || inUse
      const options = list.map((device) => ({ value: device.id, label: device.label }))
      if (options.length === 0) options.push({ value: '', label: EMPTY[kind] })
      select.setOptions(options)
      select.disabled = list.length === 0
      field.classList.toggle('is-off', list.length === 0)
      const present = list.some((device) => device.id === want)
      select.value = present ? want : list[0]?.id || ''
      missing.textContent = !chosen(kind) || present || list.length === 0 ? '' : MISSING[kind]
    }
  }
}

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
