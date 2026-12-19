// Your microphone in the call: muting, your voice going out, its level and transcript, and
// everyone else's voice coming in
import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { getMe } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { toast } from '../../ui/toast.js'
import { startMic } from '../../media/mic.js'
import { startSending, createPlayer, toBase64, fromBase64 } from '../../media/voice.js'
import { createTranscriber } from '../../media/transcriber.js'
import { secureOf } from '../chat/secure.js'
import { attempt } from '../../safe.js'
import { t } from '../../i18n.js'
import { MIC_ERRORS } from './lobby.js'
import { roomId, render, renderDock, captions, root, BAR_BUTTON, el } from '../call.js'
import { callBegan, callStart, callIds, showSpeaking } from './people.js'
import { meTile } from './tiles.js'
import { captioned } from './transcript.js'

export let mic = null // your microphone while it's on: { stream, setMuted, muted, stop }
let micStarting = false
export let level = 0
export let talking = false // what your voice detector says
let sender = null // your voice going out while the mic is on: { setPaused, stop }
export let player = null // everyone else's voice coming in while you're in the call
let seq = 0 // numbers your frames, so the others can drop late or doubled ones
let mutedWarned = false // "You're muted" was said already in this mute
let silentTimer = null // counting a silence from the microphone
let silentWarned = false // "We can't hear your microphone" was said in this silence
const SILENT_AFTER = 12000 // ms of silence from an unmuted mic before that
export const levels = new Map() // identity key -> their voice's level, kept across redraws
let transcriber = null // your utterances turned into the call's transcript, while the mic is on

// The lobby's open mic becomes the call's: it listens from now on and starts sending
export async function adoptMic(open) {
  mic = open
  mic.setOnLevel(showLevel)
  mic.onEnded(showMicGone)
  try {
    const started = await startSending(mic.stream, sendFrame, {
      onVoice: setTalking,
      onSamples: (samples) => transcriber?.frame(samples),
      onBroken: showVoiceBroken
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
  bus.on('audio', (message) => {
    if (!player || message.roomId !== roomId) return
    // A frame that doesn't decode costs that frame, not the listeners or frames after it
    attempt(() => player.push(message.from, message.seq, message.at, fromBase64(message.data)))
  })
}

// A new mute or mic: "You're muted" and the silence may be said again
export function resetWarnings() {
  mutedWarned = false
  stopSilenceWatch()
}

export function closePlayer() {
  try {
    player?.close()
  } finally {
    player = null
  }
}

// The first press opens the microphone; then it mutes and unmutes
async function toggleMic(button) {
  if (micStarting) return
  if (mic) {
    muteMic(!mic.muted) // muted: nothing goes out, and you're not talking
    render()
    renderDock()
    focusMic(button)
    return
  }
  micStarting = true
  try {
    mic = await startMic(showLevel, { onEnded: showMicGone })
    sender = await startSending(mic.stream, sendFrame, {
      onVoice: setTalking,
      onSamples: (samples) => transcriber?.frame(samples),
      onBroken: showVoiceBroken
    })
    startTranscriber()
    if (!roomId) stopMic() // left the call while macOS was asking
  } catch (err) {
    stopMic()
    const message = MIC_ERRORS[err.name] || t("Couldn't open the microphone.")
    if (button) showTip(button, message)
    else toast(message) // switched from the devices menu, which is gone by now
  } finally {
    micStarting = false
  }
  render()
  renderDock()
  focusMic(button)
}

export function stopMic() {
  resetWarnings()
  if (sender) sender.stop()
  sender = null
  if (transcriber) transcriber.stop() // what you were saying still makes it to the transcript
  transcriber = null
  if (!mic) return
  const old = mic
  mic = null
  old.stop()
  if (roomId) render()
}

// The track stays open while muted, so the detector still hears you and says you're muted
export function muteMic(value) {
  if (!mic) return
  mic.setMuted(value)
  sender?.setPaused(value)
  resetWarnings()
}

// The voice encoder gave up: the mic goes, so turning it on again starts a new one
function showVoiceBroken() {
  if (!mic) return
  stopMic()
  toast(t('Your voice stopped going out. Turn the microphone on again.'))
}

// Unplugged, or taken by the system
function showMicGone() {
  if (!mic) return
  stopMic()
  toast(t('Your microphone went away. Plug it back in, or pick another one.'))
}

// Another microphone was picked: the open one is swapped, muted or not
export async function switchMic() {
  if (!mic) return
  const muted = mic.muted
  stopMic()
  await toggleMic(null)
  if (mic && muted) {
    muteMic(true)
    render()
  }
}

// With "Transcribe my voice" off, only when you spoke goes in (for the insights), no words
function startTranscriber() {
  if (transcriber || !roomId || secureOf(roomId)) return // a secure room has no transcript
  const id = roomId
  transcriber = createTranscriber({
    clock: () => Date.now() - (callBegan.get(id) ?? callStart()),
    transcribing: () => settings.get('transcribe') !== false,
    // the last utterance's words come back after you left, and belong to the call they were said in
    tag: () => callIds.get(id),
    onSegment: (segment, saidIn) => {
      const callId = saidIn ?? callIds.get(id)
      if (callId) bus.send('add-segment', { roomId: id, callId, ...segment })
      // your own captions come straight from here, not back from the room
      const me = getMe()
      if (me && segment.text && callId === callIds.get(id)) {
        captioned.add(me.key + ':' + segment.startMs)
        captions.add({ key: me.key, id: segment.startMs, text: segment.text, lang: segment.lang })
      }
    }
  })
}

function sendFrame(bytes, frame) {
  if (!roomId) return
  const at = frame?.at ?? Date.now() >>> 0
  const number = frame?.seq ?? (seq = (seq + 1) >>> 0)
  bus.send('audio', { roomId, seq: number, at, data: toBase64(bytes) })
}

// Muted, the detector still hears you here: that's how the call says "You're muted" while you speak
function setTalking(value) {
  const audible = value && !mic?.muted
  talking = audible
  transcriber?.talking(audible)
  if (roomId) bus.send('speaking', { roomId, speaking: audible })
  if (value && mic?.muted && !mutedWarned) {
    mutedWarned = true
    toast(t("You're muted. Unmute to be heard."))
  }
  showSpeaking()
}

export async function startPlayer(id) {
  try {
    const started = await createPlayer(showLevelOf)
    if (roomId === id && !player) player = started
    else started.close() // left, or joined another call, while it started
  } catch (err) {
    console.error('voice player:', err.message)
    // Nobody would be heard, and nothing would say why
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

// Said once per silence; any sound above the room's floor starts the count again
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

// The mic button was drawn again: the keyboard goes to the new one, in the call or in the dock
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
  button.addEventListener('click', () => toggleMic(button))
  return button
}
