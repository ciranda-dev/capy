import * as settings from './settings.js'
import * as ai from './ai.js'

const NAMES_KEPT = 12
const CALLS_KEPT = 20

export function roomOn(roomId) {
  return (
    settings.get('transcribe') !== false &&
    listOf(settings.get('roomVoices')).includes(roomId) &&
    ai.roomFits()
  )
}

export function setRoomOn(roomId, on) {
  const rooms = listOf(settings.get('roomVoices')).filter((id) => id !== roomId)
  settings.set('roomVoices', on ? [...rooms, roomId] : rooms)
}

export function heard(roomId, callId) {
  const calls = listOf(settings.get('roomHeard'))
  if (calls.some((entry) => entry.callId === callId)) return
  settings.set('roomHeard', [...calls, { roomId, callId }].slice(-CALLS_KEPT))
}

export function wasHeard(callId) {
  return listOf(settings.get('roomHeard')).some((entry) => entry.callId === callId)
}

export function forget(callId) {
  const calls = listOf(settings.get('roomHeard'))
  settings.set(
    'roomHeard',
    calls.filter((entry) => entry.callId !== callId)
  )
}

export function forgetRoom(roomId) {
  const calls = listOf(settings.get('roomHeard'))
  const { [roomId]: gone, ...names } = settings.get('voiceNames') || {}
  settings.set(
    'roomHeard',
    calls.filter((entry) => entry.roomId !== roomId)
  )
  settings.set('voiceNames', names)
  setRoomOn(roomId, false)
  return calls.filter((entry) => entry.roomId === roomId).map((entry) => entry.callId)
}

export function forgetAll() {
  settings.set('roomHeard', [])
  settings.set('voiceNames', {})
  settings.set('roomVoices', [])
}

export function namesIn(roomId) {
  return listOf(settings.get('voiceNames')?.[roomId]).filter((name) => typeof name === 'string')
}

export function keepNames(roomId, names) {
  const kept = [...new Set([...names, ...namesIn(roomId)])].slice(0, NAMES_KEPT)
  settings.set('voiceNames', { ...settings.get('voiceNames'), [roomId]: kept })
}

function listOf(value) {
  return Array.isArray(value) ? value : []
}
