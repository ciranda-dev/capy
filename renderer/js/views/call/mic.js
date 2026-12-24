import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { getMe } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { toast } from '../../ui/toast.js'
import { chime } from '../../media/tones.js'
import { startMic } from '../../media/mic.js'
import { startSending, createPlayer, toBase64, fromBase64 } from '../../media/voice.js'
import { createTranscriber } from '../../media/transcriber.js'
import { hintsFor } from '../../glossary.js'
import { createRoomAudio } from '../../media/room-audio.js'
import { roomOn, heard } from '../../room-voices.js'
import { secureOf } from '../chat/secure.js'
import { attempt, report } from '../../safe.js'
import { t } from '../../i18n.js'
import { MIC_ERRORS } from './lobby.js'
import { roomId, render, renderDock, captions, root, BAR_BUTTON, el } from '../call.js'
import { callBegan, callStart, callIds, showSpeaking } from './people.js'
import { meTile } from './tiles.js'
import { captioned } from './transcript.js'

export let mic = null
let starting = null // the microphone being opened: whatever stops the mic drops it, so it never opens in a later call
let switchAgain = false
export let level = 0
export let talking = false
let sender = null
export let player = null
export let soundPlayer = null
let soundStarting = false
let soundFailed = null
let seq = 0
let mutedWarned = false
let silentTimer = null
let silentWarned = false
const SILENT_AFTER = 12000
export const levels = new Map()
let transcriber = null
let holding = false
let holdFailed = false
let roomAudio = null
let roomChecked = null

export async function adoptMic(open) {
  mic = open
  mic.setOnLevel(showLevel)
  mic.onEnded(showMicGone)
  try {
    const started = await startSending(mic.stream, sendFrame, {
      onVoice: setTalking,
      onSamples,
      onBroken: showVoiceBroken,
      onSlow: showNoiseSlow
    })
    if (mic === open && roomId) {
      sender = started
      startTranscriber()
    } else started.stop()
  } catch (err) {
    console.error('voice:', err.message)
    if (mic === open) {
      stopMic()
      toast(t("Couldn't open the microphone."))
    }
  }
  render()
}

export function mountMic() {
  settings.onChange('noiseSuppression', () => switchMic().catch(report))
  bus.on('audio', (message) => {
    if (!player || message.roomId !== roomId) return
    attempt(() => player.push(message.from, message.seq, message.at, fromBase64(message.data)))
  })
  bus.on('screen-audio', (message) => {
    if (message.roomId !== roomId) return
    if (soundPlayer) {
      attempt(() =>
        soundPlayer.push(message.from, message.seq, message.at, fromBase64(message.data))
      )
    } else if (!soundStarting && soundFailed !== roomId) startSoundPlayer(roomId)
  })
}

export function resetWarnings() {
  mutedWarned = false
  holdFailed = false
  stopSilenceWatch()
}

export function closePlayer() {
  attempt(() => soundPlayer?.close())
  soundPlayer = null
  try {
    player?.close()
  } finally {
    player = null
  }
}

// a shared screen's sound has its own numbers, so it never shares a voice's queue
async function startSoundPlayer(id) {
  soundStarting = true
  try {
    const started = await createPlayer(() => {})
    if (roomId === id && !soundPlayer) soundPlayer = started
    else started.close()
  } catch (err) {
    console.error('screen sound player:', err.message)
    soundFailed = id
    if (roomId === id) toast(t("You can't hear the shared screen: its sound couldn't start."))
  } finally {
    soundStarting = false
  }
}

async function toggleMic(button, focus = true) {
  if (starting) return
  if (mic) {
    muteMic(!mic.muted)
    render()
    renderDock()
    if (focus) focusMic(button)
    return
  }
  const mine = {}
  starting = mine
  let opened = null
  try {
    opened = await startMic(showLevel, { onEnded: () => mic === opened && showMicGone() })
    if (starting !== mine || !roomId) {
      opened.stop()
      return false
    }
    mic = opened
    const started = await startSending(mic.stream, sendFrame, {
      onVoice: setTalking,
      onSamples,
      onBroken: showVoiceBroken,
      onSlow: showNoiseSlow
    })
    if (starting !== mine) {
      started.stop()
      return false
    }
    sender = started
    startTranscriber()
  } catch (err) {
    if (starting !== mine) return false
    stopMic()
    const message = MIC_ERRORS[err.name] || t("Couldn't open the microphone.")
    if (button) showTip(button, message)
    else toast(message)
  } finally {
    if (starting === mine) starting = null
  }
  render()
  renderDock()
  if (focus) focusMic(button)
  if (switchAgain) {
    switchAgain = false
    switchMic().catch(report)
  }
}

export async function flipMic() {
  if (!roomId) return
  holding = false
  holdFailed = false
  await toggleMic(null, false)
  if (!document.hasFocus()) chime(mic && !mic.muted ? 'unmute' : 'mute')
}

export async function holdToTalk(down) {
  if (!roomId || down === holding) return
  if (down && ((mic && !mic.muted) || starting)) return
  if (down && !mic && holdFailed) {
    if (!document.hasFocus()) chime('mute')
    return
  }
  holding = down
  if (!down) {
    muteMic(true)
  } else if (mic) {
    muteMic(false)
  } else {
    if ((await toggleMic(null, false)) === false) return
    // a microphone that won't open is tried again only by hand, not at every press
    if (!mic) {
      holdFailed = true
      if (!document.hasFocus()) chime('mute')
    }
    if (!holding) muteMic(true)
  }
  render()
  renderDock()
}

export function stopMic() {
  resetWarnings()
  starting = null
  switchAgain = false
  holding = false
  if (sender) sender.stop()
  sender = null
  if (transcriber) transcriber.stop()
  transcriber = null
  roomAudio?.stop()
  roomAudio = null
  roomChecked = null
  if (!mic) return
  const old = mic
  mic = null
  old.stop()
  if (roomId) render()
}

export function muteMic(value) {
  if (!mic) return
  mic.setMuted(value)
  sender?.setPaused(value)
  resetWarnings()
}

function showVoiceBroken() {
  if (!mic) return
  stopMic()
  toast(t('Your voice stopped going out. Turn the microphone on again.'))
}

function showNoiseSlow() {
  toast(t('Noise suppression is off for this call: this computer couldn’t keep up.'))
}

function showMicGone() {
  if (!mic) return
  stopMic()
  toast(t('Your microphone went away. Plug it back in, or pick another one.'))
}

export async function switchMic() {
  if (starting) {
    switchAgain = true
    return
  }
  if (!mic) return
  const muted = mic.muted
  const held = holding
  stopMic()
  if ((await toggleMic(null)) === false) return
  holding = held
  if (mic && muted) {
    muteMic(true)
    render()
  }
}

function startTranscriber() {
  if (transcriber || !roomId || secureOf(roomId)) return
  const id = roomId
  transcriber = createTranscriber({
    clock: () => Date.now() - (callBegan.get(id) ?? callStart()),
    transcribing: () => settings.get('transcribe') !== false,
    tag: () => callIds.get(id),
    terms: () => hintsFor(id),
    onSegment: (segment, saidIn) => {
      const callId = saidIn ?? callIds.get(id)
      if (callId) bus.send('add-segment', { roomId: id, callId, ...segment })
      const me = getMe()
      if (me && segment.text && callId === callIds.get(id)) {
        captioned.add(me.key + ':' + segment.startMs)
        captions.add({ key: me.key, id: segment.startMs, text: segment.text, lang: segment.lang })
      }
    }
  })
}

function onSamples(samples) {
  transcriber?.frame(samples)
  if (!roomId || secureOf(roomId)) return
  if (mic?.muted || settings.get('transcribe') === false) {
    roomAudio?.pause()
    return
  }
  const callId = callIds.get(roomId)
  const me = getMe()
  if (!callId || !me) return
  if (roomAudio?.callId !== callId) {
    if (roomChecked?.callId !== callId) roomChecked = { callId, on: roomOn(roomId) }
    if (!roomChecked.on) return
    roomAudio?.stop()
    const id = roomId
    roomAudio = createRoomAudio({
      clock: () => Date.now() - (callBegan.get(id) ?? callStart()),
      space: me.key + '/' + id,
      callId
    })
    heard(id, callId)
    bus.send('set-call-voices', { roomId: id, on: true })
  }
  roomAudio.frame(samples)
}

function sendFrame(bytes, frame) {
  if (!roomId) return
  const at = frame?.at ?? Date.now() >>> 0
  const number = frame?.seq ?? (seq = (seq + 1) >>> 0)
  bus.send('audio', { roomId, seq: number, at, data: toBase64(bytes) })
}

function setTalking(value) {
  const audible = value && !mic?.muted
  talking = audible
  transcriber?.talking(audible)
  if (roomId) bus.send('speaking', { roomId, speaking: audible })
  if (value && mic?.muted && !mutedWarned && settings.get('pushToTalk') !== true) {
    mutedWarned = true
    toast(t("You're muted. Unmute to be heard."))
  }
  showSpeaking()
}

export async function startPlayer(id) {
  try {
    const started = await createPlayer(showLevelOf)
    if (roomId === id && !player) player = started
    else started.close()
  } catch (err) {
    console.error('voice player:', err.message)
    if (roomId === id) {
      toast(
        t("You can't hear the others: the sound couldn't start. Leave the call and join again.")
      )
    }
  }
}

export function showLevelOf(key, value) {
  levels.set(key, value)
  const card = root.querySelector(`[data-tile="${window.CSS.escape('person:' + key)}"]`)
  if (!card) return
  card.style.setProperty('--level', value.toFixed(3))
}

export function showLevel(value) {
  level = value
  if (meTile) meTile.style.setProperty('--level', value.toFixed(3))
  watchSilence(value)
}

function watchSilence(value) {
  if (!mic || mic.muted) return stopSilenceWatch()
  if (value > 0.02) {
    silentWarned = false
    if (silentTimer) clearTimeout(silentTimer)
    silentTimer = null
    return
  }
  if (silentTimer || silentWarned) return
  silentTimer = setTimeout(() => {
    silentTimer = null
    if (!mic || mic.muted || silentWarned) return
    silentWarned = true
    toast(t("We can't hear your microphone. Check it in Settings → Audio & video."))
  }, SILENT_AFTER)
}

function stopSilenceWatch() {
  if (silentTimer) clearTimeout(silentTimer)
  silentTimer = null
  silentWarned = false
}

function focusMic(button) {
  const inDock = button?.classList.contains('call-dock__mic')
  document.querySelector(inDock ? '.call-dock__mic' : '.call__mic')?.focus()
}

export function micButton(className = BAR_BUTTON + ' call__mic') {
  const on = !!mic && !mic.muted
  const button = el('button', className + (on ? '' : ' is-muted'))
  button.type = 'button'
  button.setAttribute('aria-pressed', String(!on))
  button.setAttribute(
    'aria-label',
    !mic ? t('Turn on microphone') : mic.muted ? t('Unmute') : t('Mute')
  )
  button.title = button.getAttribute('aria-label')
  button.append(icon(on ? 'mic' : 'micOff'))
  button.addEventListener('click', () => {
    holding = false
    holdFailed = false
    toggleMic(button)
  })
  return button
}
