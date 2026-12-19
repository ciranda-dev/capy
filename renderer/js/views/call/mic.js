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

export let mic = null
let micStarting = false
export let level = 0
export let talking = false
let sender = null
export let player = null
let seq = 0
let mutedWarned = false
let silentTimer = null
let silentWarned = false
const SILENT_AFTER = 12000
export const levels = new Map()
let transcriber = null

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
    attempt(() => player.push(message.from, message.seq, message.at, fromBase64(message.data)))
  })
}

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

async function toggleMic(button) {
  if (micStarting) return
  if (mic) {
    muteMic(!mic.muted)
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
    if (!roomId) stopMic()
  } catch (err) {
    stopMic()
    const message = MIC_ERRORS[err.name] || t("Couldn't open the microphone.")
    if (button) showTip(button, message)
    else toast(message)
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
  if (transcriber) transcriber.stop()
  transcriber = null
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

function showMicGone() {
  if (!mic) return
  stopMic()
  toast(t('Your microphone went away. Plug it back in, or pick another one.'))
}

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

function startTranscriber() {
  if (transcriber || !roomId || secureOf(roomId)) return
  const id = roomId
  transcriber = createTranscriber({
    clock: () => Date.now() - (callBegan.get(id) ?? callStart()),
    transcribing: () => settings.get('transcribe') !== false,
    tag: () => callIds.get(id),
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
  button.addEventListener('click', () => toggleMic(button))
  return button
}
