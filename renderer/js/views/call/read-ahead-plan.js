import { CATCHUP_MIN_WORDS, LIVE_MIN_WORDS } from './follow-plan.js'

export const READ_EVERY_MS = 3 * 60 * 1000

export function targetOf({ lobby, inCall, call, secure, on, model, light, wasIn }) {
  if (!lobby || inCall || secure || !on || !model || !light) return null
  if (!call || typeof call.callId !== 'string' || !call.callId) return null
  if (!Number.isInteger(call.people) || call.people < 1 || wasIn) return null
  return { roomId: lobby, callId: call.callId }
}

export function sameTarget(a, b) {
  return a === b || (!!a && !!b && a.roomId === b.roomId && a.callId === b.callId)
}

export function readDue({ words, last = null, now }) {
  if (!Number.isFinite(words) || words < CATCHUP_MIN_WORDS) return false
  if (!last) return true
  return words - last.words >= LIVE_MIN_WORDS && now - last.at >= READ_EVERY_MS
}
