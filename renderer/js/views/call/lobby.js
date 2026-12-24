import * as settings from '../../settings.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { getMe, tagOf } from '../../me.js'
import { lastTimeCard } from './last-time.js'
import { startMic } from '../../media/mic.js'
import { openCamera } from '../../media/camera.js'
import * as backdrop from '../../media/backdrop.js'
import { openPopover, statusChip } from '../../ui/backdrop.js'
import { applySpeaker } from '../../media/tones.js'
import { openPrepare } from '../schedule/prepare.js'
import { t, liveWords, lang } from '../../i18n.js'
import { report, attempt, within } from '../../safe.js'
import { createLobbyCard } from './connection.js'
import { someoneElseOnline, startAloneNote } from '../chat/secure.js'
import { snapSlot, snapLine, unavailable } from '../../ui/snap-note.js'
import { choose, onDevicesChange } from '../../media/devices.js'
import {
  micDenied,
  cameraDenied,
  micManaged,
  cameraManaged,
  cameraBusy
} from '../../media/denied.js'
import { fitLabel } from '../../ui/fit.js'
import { toast } from '../../ui/toast.js'
import { ASK_AGAIN } from './ask-model.js'
import {
  deviceFields,
  fillDevices,
  transcribeField,
  audioOnlyField,
  roomField
} from './lobby-fields.js'
import { drawAsk, drawFaces, names } from './lobby-ask.js'
import { el } from '../call.js'
import { callNote } from './record-model.js'

const OPENING_WAIT = 20000

export const MIC_ERRORS = liveWords(() => ({
  NotAllowedError: micDenied(),
  SecurityError: micManaged(),
  NotFoundError: t('No microphone found. Plug one in and try again.')
}))
export const CAMERA_ERRORS = liveWords(() => ({
  NotAllowedError: cameraDenied(),
  SecurityError: cameraManaged(),
  NotFoundError: t('No camera found.'),
  NotReadableError: cameraBusy(),
  BackgroundUnavailable: t(
    'Not available on this computer: Capy can’t use its graphics for this (no WebGL2).'
  )
}))

export function openLobby(
  root,
  {
    room,
    people,
    camera: withCamera,
    meeting,
    secure = null,
    members = () => [],
    asking = null,
    onJoin,
    onCancel
  }
) {
  const state = {
    micOn: settings.get('joinWithMic') !== false,
    cameraOn:
      settings.get('audioOnly') !== true && (withCamera ?? settings.get('joinWithCamera') === true),
    mic: null,
    camera: null,
    micError: '',
    cameraError: '',
    micUnavailable: false,
    cameraUnavailable: false,
    people,
    closed: false,
    joining: false,
    micOpening: null,
    cameraOpening: null,
    ask: null,
    askTimer: null,
    emptyTimer: null
  }

  const header = el('header', 'call__header')
  const pill = el('span', 'chip chip--accent call__pill lobby__pill')
  pill.append(icon('video'), document.createTextNode(t('Before you join')))
  const title = el('div', 'call__title')
  const sub = el('span', 'call__sub')
  const name = (room.name || t('Room')) + (meeting?.title ? ' · ' + meeting.title : '')
  title.append(el('span', 'call__room', name), sub)
  const cancel = el('button', 'btn btn--quiet call__chat', t('Cancel'))
  cancel.type = 'button'
  cancel.addEventListener('click', () => onCancel())
  header.append(pill, title)
  if (meeting?.meetingId && !secure) {
    const prepare = el('button', 'btn call__chat lobby__prepare', t('Prepare me'))
    prepare.type = 'button'
    prepare.setAttribute('aria-haspopup', 'dialog')
    prepare.prepend(icon('sparkle'))
    prepare.addEventListener('click', () =>
      openPrepare({
        roomId: room.id,
        meetingId: meeting.meetingId,
        occurrence: meeting.occurrence,
        title: meeting.title || room.name
      })
    )
    header.append(prepare)
  }
  header.append(cancel)

  const preview = el('div', 'lobby__preview')
  const video = el('video', 'lobby__video')
  video.muted = true
  video.playsInline = true
  video.autoplay = true
  const me = getMe()
  const placeholder = el('div', 'lobby__off')
  placeholder.append(
    avatar({ key: me?.key, name: me?.name || '?', look: me?.look ?? 0, size: 112 }),
    el('p', 'lobby__off-text')
  )
  const micToggle = toggle('mic', 'micOff')
  const camToggle = toggle('video', 'videoOff')
  const backdropButton = el(
    'button',
    'btn btn--icon btn--round btn--lg btn--stage lobby__toggle lobby__backdrop'
  )
  backdropButton.type = 'button'
  backdropButton.setAttribute('aria-haspopup', 'dialog')
  backdropButton.setAttribute('aria-expanded', 'false')
  backdropButton.append(icon('backdrop'))
  let popover = null
  backdropButton.addEventListener('click', () => {
    if (popover && !popover.closed) {
      popover.close()
      return
    }
    if (backdrop.unavailable()) return
    popover = openPopover(backdropButton, {
      secure: !!secure,
      cameraOn: () => state.cameraOn && !!state.camera,
      osBlur: () => backdrop.systemBlur(state.camera)
    })
  })
  const chipSlot = el('div', 'lobby__chip')
  const bar = el('div', 'lobby__bar')
  bar.append(micToggle, camToggle, backdropButton)
  preview.append(video, placeholder, chipSlot, bar)

  const meter = el('div', 'lobby__meter')
  const meterIcon = el('span', 'lobby__meter-icon')
  const levelBars = el('span', 'lobby__levels')
  const levelRow = el('span', 'lobby__level')
  const levelTrack = el('span', 'lobby__level-bar')
  levelTrack.setAttribute('role', 'meter')
  levelTrack.setAttribute('aria-label', t('Microphone level'))
  levelTrack.setAttribute('aria-valuemin', '0')
  levelTrack.setAttribute('aria-valuemax', '100')
  levelTrack.append(el('i', 'lobby__level-fill'))
  levelRow.append(levelTrack)
  levelBars.append(levelRow)
  meter.append(meterIcon, levelBars)
  const meterText = el('p', 'lobby__meter-text')

  const snap = snapSlot('lobby__snap', { title: false })

  const stage = el('section', 'lobby__stage')
  stage.append(preview, meter, meterText, snap.element)

  const heading = el('h2', 'lobby__title')
  const who = el('p', 'lobby__who')
  who.id = 'lobby-who'
  who.setAttribute('role', 'status')
  who.setAttribute('aria-live', 'polite')
  const alone = () => !!secure && state.people.length === 0 && !someoneElseOnline(members())
  // what the call already records or keeps, before anyone joins it
  const note = el('p', 'chip chip--danger lobby__note')
  const faces = el('div', 'lobby__faces')
  const join = el('button', 'btn btn--primary btn--lg lobby__join')
  join.type = 'button'
  const askLabel = fitLabel([t('Ask to join'), t('Asking…'), t('Waiting…'), t('Ask again')])
  const asks = () => !!asking && attempt(() => asking.applies(), false)
  const left = asking ? attempt(() => asking.deniedFor?.() || 0, 0) : 0
  if (left > 0) {
    state.ask = { phase: 'denied', until: performance.now() + left * 1000 }
    tickAsk()
  }
  join.addEventListener('click', () => {
    if (asks() || state.ask) return askNow()
    joinNow()
  })
  function askNow() {
    if (state.joining || state.closed) return
    const now = performance.now()
    if (state.ask?.phase === 'waiting') return
    if (state.ask?.phase === 'denied' && now < state.ask.until) return
    state.ask = { phase: 'waiting', since: now }
    state.asked = true
    attempt(() => asking.send())
    tickAsk()
    draw()
  }
  function tickAsk() {
    clearInterval(state.askTimer)
    state.askTimer = setInterval(() => {
      if (state.closed || !state.ask) return clearInterval(state.askTimer)
      draw()
    }, 1000)
  }
  async function joinNow() {
    if (state.joining || alone()) return
    state.joining = true
    await within(
      Promise.allSettled([state.micOpening, state.cameraOpening]),
      OPENING_WAIT,
      'devices'
    ).catch(() => {})
    if (state.closed) return
    if (alone()) {
      state.joining = false
      return
    }
    settings.set('joinWithMic', state.micOn)
    if (settings.get('audioOnly') !== true) settings.set('joinWithCamera', state.cameraOn)
    const handed = {
      mic: state.micOn ? state.mic : null,
      camera: state.cameraOn ? state.camera : null,
      audioOnly: settings.get('audioOnly') === true
    }
    onJoin(handed)
  }

  const fields = deviceFields((kind, id) => pick(kind, id))
  const refreshDevices = () => fillDevices(fields.selects, state)

  const transcribe = transcribeField(secure)
  const audio = audioOnlyField((on) => {
    if (!on || !state.cameraOn) return
    state.cameraOn = false
    closeCam()
    draw()
  })
  const voices = secure ? null : roomField(room.id)

  const lastTime =
    meeting && !secure
      ? lastTimeCard({
          roomId: room.id,
          meetingId: meeting.meetingId,
          occurrence: meeting.occurrence,
          who: (key) => {
            const me = getMe()
            if (me && key === me.key) return { ...me, me: true }
            return members().find((person) => person.key === key) || { key, tag: tagOf(key) }
          }
        })
      : null

  const side = el('aside', 'lobby__side')
  const link = attempt(() => createLobbyCard(room.id), null)
  side.append(
    ...[
      heading,
      who,
      note,
      faces,
      join,
      link?.element,
      fields.element,
      audio.element,
      secure ? null : transcribe.element,
      voices?.element
    ].filter(Boolean)
  )

  const body = el('div', 'lobby')
  body.append(stage, side)
  const top = lastTime ? el('div', 'lobby__last') : null
  top?.append(lastTime.element)
  root.replaceChildren(...[header, top, body].filter(Boolean))

  micToggle.addEventListener('click', () => {
    state.micOn = !state.micOn
    if (state.micOn) openMic()
    else {
      closeMic()
      state.micUnavailable = false
      checkSnap()
    }
    draw()
  })
  camToggle.addEventListener('click', () => {
    state.cameraOn = !state.cameraOn
    if (state.cameraOn && settings.get('audioOnly') === true) {
      settings.set('audioOnly', false)
      audio.sync()
    }
    if (state.cameraOn && state.backdropStopped) backdrop.save({ mode: 'off' })
    state.backdropStopped = false
    if (state.cameraOn) openCam()
    else {
      closeCam()
      state.cameraUnavailable = false
      checkSnap()
    }
    draw()
  })

  function checkSnap() {
    const kinds = []
    if (state.micOn && state.micUnavailable) kinds.push('microphone')
    if (state.cameraOn && state.cameraUnavailable) kinds.push('camera')
    if (kinds.length === 0) return snap.clear()
    snap.check(kinds).then(() => {
      if (!state.closed) draw()
    })
  }

  function openMic() {
    state.micOpening = openMicNow()
    return state.micOpening
  }

  // each open has its turn, so one that comes back late never stays beside a newer one
  let micTurn = 0
  let cameraTurn = 0

  async function openMicNow() {
    closeMic()
    const turn = micTurn
    state.micError = ''
    state.micUnavailable = false
    try {
      const mic = await startMic(showLevel, {
        onEnded: () => {
          if (state.mic !== mic) return
          state.mic = null
          state.micError = t('Your microphone went away. Pick another one.')
          showLevel(0)
          draw()
        }
      })
      if (state.closed || !state.micOn || turn !== micTurn) return mic.stop()
      state.mic = mic
      refreshDevices()
    } catch (err) {
      if (turn !== micTurn) return
      state.micError = MIC_ERRORS[err.name] || t("Couldn't open the microphone.")
      state.micUnavailable = unavailable(err)
    }
    checkSnap()
    draw()
  }

  function closeMic() {
    micTurn++
    if (state.mic) state.mic.stop()
    state.mic = null
    showLevel(0)
  }

  function openCam() {
    state.cameraOpening = openCamNow()
    return state.cameraOpening
  }

  async function openCamNow() {
    closeCam()
    const turn = cameraTurn
    state.cameraError = ''
    state.cameraUnavailable = false
    try {
      const stream = await openCamera()
      if (state.closed || !state.cameraOn || turn !== cameraTurn) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      state.camera = stream
      video.srcObject = stream
      showChip()
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (state.camera !== stream || state.closed) return
        closeCam()
        state.cameraError = t('The camera went away. Plug it back in, or pick another one.')
        draw()
      })
      refreshDevices()
    } catch (err) {
      if (turn !== cameraTurn) return
      state.cameraError = CAMERA_ERRORS[err.name] || t("Couldn't open the camera.")
      state.cameraUnavailable = unavailable(err)
    }
    checkSnap()
    draw()
  }

  function closeCam() {
    cameraTurn++
    if (state.camera) for (const track of state.camera.getTracks()) track.stop()
    state.camera = null
    video.srcObject = null
    showChip()
  }

  function showChip() {
    const status = backdrop.statusOf(state.camera)
    chipSlot.replaceChildren(...[statusChip(status)].filter(Boolean))
  }

  const offBackdropStatus = backdrop.onStatus((stream, status) => {
    if (stream !== state.camera || state.closed) return
    showChip()
    if (status.status === 'slow') {
      backdrop.slowShown(stream, () => {
        if (state.closed) return
        backdrop.save({ mode: 'off' })
      })
    }
    if (status.status === 'failed') {
      closeCam()
      state.cameraOn = false
      state.backdropStopped = true
      draw()
    }
  })

  const offBackdrop = backdrop.onChange(() => {
    if (state.closed) return
    drawBackdrop()
    const stream = state.camera
    if (!stream || !state.cameraOn) return
    backdrop
      .retune(stream)
      .then((live) => {
        if (!live && stream === state.camera && !state.closed) openCam()
        else showChip()
      })
      .catch(report)
  })

  function drawBackdrop() {
    const missing = backdrop.unavailable()
    const current = backdrop.current()
    const words = backdrop.modeWords(current)
    backdropButton.classList.toggle('is-on', current.mode !== 'off' && !missing)
    const label = missing
      ? t('Not available on this computer: Capy can’t use its graphics for this (no WebGL2).')
      : t('Background: {mode}', { mode: words })
    backdropButton.setAttribute('aria-label', missing ? t('Background') + ': ' + label : label)
    backdropButton.title = label
    if (missing) backdropButton.setAttribute('aria-disabled', 'true')
    else backdropButton.removeAttribute('aria-disabled')
  }

  function pick(kind, id) {
    choose(kind, id)
    if (kind === 'audioinput' && state.micOn) openMic()
    if (kind === 'videoinput' && state.cameraOn) openCam()
    if (kind === 'audiooutput') applySpeaker()
  }

  function showLevel(value) {
    const level = Math.min(1, Math.max(0, value || 0))
    levelTrack.style.setProperty('--level', level.toFixed(3))
    levelTrack.setAttribute('aria-valuenow', String(Math.round(level * 100)))
    meter.classList.toggle('is-speaking', level > 0.18)
  }

  function draw() {
    const cameraLive = state.cameraOn && !!state.camera
    const held = snap.held()?.kinds || []
    const micError = held.includes('microphone') ? snapLine(['microphone']) : state.micError
    const cameraError = held.includes('camera') ? snapLine(['camera']) : state.cameraError
    preview.classList.toggle('is-live', cameraLive)
    placeholder.querySelector('.lobby__off-text').textContent = state.cameraOn
      ? cameraError || t('Opening your camera…')
      : state.backdropStopped
        ? t('Your camera went off: the background effect couldn’t keep up.')
        : t('Your camera is off')
    drawBackdrop()
    setToggle(
      micToggle,
      state.micOn,
      state.micOn ? t('Turn off microphone') : t('Turn on microphone')
    )
    setToggle(
      camToggle,
      state.cameraOn,
      state.cameraOn ? t('Turn off camera') : t('Turn on camera')
    )

    meterIcon.replaceChildren(icon(state.micOn ? 'mic' : 'micOff'))
    meter.classList.toggle('is-off', !state.micOn || !!micError)
    meterText.textContent = !state.micOn
      ? t('You’ll join muted')
      : micError ||
        (state.mic ? t('Say something to test your mic') : t('Opening your microphone…'))

    const others = state.people
    const start = others.length === 0
    note.textContent = callNote(
      others.map((person) => ({ ...person, name: person.name || '#' + person.tag })),
      t,
      lang
    )
    note.hidden = !note.textContent
    sub.textContent = start
      ? t('Nobody is in the call yet')
      : t('{count} in call', { count: others.length })
    if (state.ask && !attempt(() => asking.on(), false)) {
      if (state.ask.phase === 'waiting') attempt(() => asking.cancel())
      state.ask = null
      clearInterval(state.askTimer)
    }
    if (state.ask || asks()) {
      drawAsk({ asking, state, heading, who, faces, join, askLabel }, others)
      return
    }
    join.classList.remove('is-busy')
    join.removeAttribute('aria-busy')
    heading.textContent = start ? t('Start a call?') : t('Ready to join?')
    const waiting = alone()
    who.textContent = waiting
      ? startAloneNote()
      : start
        ? room.name
          ? t('Everyone in {room} who has Capy open sees the call and can join.', {
              room: room.name
            })
          : t('Everyone in the room who has Capy open sees the call and can join.')
        : others.length === 1 && others[0].name === t('You (other device)')
          ? t('Your other device is in the call.')
          : others.length === 1
            ? t('{names} is in the call.', { names: names(others) })
            : t('{names} are in the call.', { names: names(others) })
    drawFaces(faces, others)
    join.replaceChildren(
      icon('phone'),
      document.createTextNode(start ? t('Start call') : t('Join call'))
    )
    if (waiting) {
      join.setAttribute('aria-disabled', 'true')
      join.setAttribute('aria-describedby', 'lobby-who')
      join.title = startAloneNote()
    } else {
      join.removeAttribute('aria-disabled')
      join.removeAttribute('aria-describedby')
      join.removeAttribute('title')
    }
  }

  draw()
  refreshDevices()
  if (state.micOn) openMic()
  if (state.cameraOn) openCam()
  const offDevices = onDevicesChange(refreshDevices)
  join.focus()

  return {
    update(people) {
      state.people = people
      clearTimeout(state.emptyTimer)
      const asked = attempt(() => asking?.asked(), null)
      if (state.ask?.phase === 'waiting' && people.length === 0 && asked && asked !== 'new') {
        state.emptyTimer = setTimeout(() => {
          if (state.closed || state.people.length > 0 || state.ask?.phase !== 'waiting') return
          state.ask = null
          attempt(() => asking.cancel())
          draw()
        }, 3000)
      }
      draw()
    },
    answered({ answer } = {}) {
      if (state.closed || !state.ask) return draw()
      if (answer === 'admit' && state.ask.phase === 'waiting') {
        state.ask = null
        clearInterval(state.askTimer)
        joinNow()
        return
      }
      if (answer === 'deny') {
        state.ask = { phase: 'denied', until: performance.now() + ASK_AGAIN * 1000 }
        tickAsk()
      }
      draw()
    },
    refused(message) {
      if (state.closed || state.ask?.phase !== 'waiting') return
      state.ask = null
      clearInterval(state.askTimer)
      toast(t(String(message || '')))
      draw()
    },
    close({ handedOver = false } = {}) {
      state.closed = true
      clearInterval(state.askTimer)
      clearTimeout(state.emptyTimer)
      if (state.asked && !handedOver) attempt(() => asking.cancel())
      lastTime?.close()
      link?.close()
      offDevices()
      transcribe.close()
      voices?.close()
      offBackdrop()
      offBackdropStatus()
      popover?.close()
      if (!handedOver) {
        closeMic()
        closeCam()
      }
    }
  }
}

function toggle(on, off) {
  const button = el('button', 'btn btn--icon btn--round btn--lg btn--stage lobby__toggle')
  button.type = 'button'
  button.dataset.on = on
  button.dataset.off = off
  return button
}

function setToggle(button, on, label) {
  button.classList.toggle('is-muted', !on)
  button.setAttribute('aria-pressed', String(!on))
  button.setAttribute('aria-label', label)
  button.title = label
  button.replaceChildren(icon(on ? button.dataset.on : button.dataset.off))
}
