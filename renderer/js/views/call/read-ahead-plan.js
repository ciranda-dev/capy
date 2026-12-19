// "Catch me up", read ahead: the parts that need no model or page: which call the AI worker reads ahead, and when it reads it again. Pure, so test/read-ahead-plan.js can run it.
//
// The call is the one whose lobby the person opened (they are about to join it): never a call only because it goes on in the room on screen. And only while this device is in no call, the room isn't a secure one, "Catch me up" is on, the model is on this computer and light enough to write by itself (follow.js's offer otherwise), and this window hasn't been in that call (a catch-up when you come back starts where you left, which the read doesn't share). A read that began in the lobby goes on through Join and is kept for the catch-up (read-ahead.js).
import { CATCHUP_MIN_WORDS, LIVE_MIN_WORDS } from './follow-plan.js'

export const READ_EVERY_MS = 3 * 60 * 1000 // a read again, at most this often, while it grows

// { roomId, callId } of the call to read ahead, or null. `lobby`: the room whose call's lobby is
// open, or null; `call`: that room's call going on, { callId, people } (people: how many are in
// it); `secure`, `on`, `model` and `light` booleans; `wasIn`: whether this window has been in that
// call
export function targetOf({ lobby, inCall, call, secure, on, model, light, wasIn }) {
  if (!lobby || inCall || secure || !on || !model || !light) return null
  if (!call || typeof call.callId !== 'string' || !call.callId) return null
  if (!Number.isInteger(call.people) || call.people < 1 || wasIn) return null
  return { roomId: lobby, callId: call.callId }
}

export function sameTarget(a, b) {
  return a === b || (!!a && !!b && a.roomId === b.roomId && a.callId === b.callId)
}

// Whether the call is to be read now: enough said for a catch-up, and after a read, enough new
// said and READ_EVERY_MS gone. `last`: { words, at } of the last read, or null
export function readDue({ words, last = null, now }) {
  if (!Number.isFinite(words) || words < CATCHUP_MIN_WORDS) return false
  if (!last) return true
  return words - last.words >= LIVE_MIN_WORDS && now - last.at >= READ_EVERY_MS
}
