import * as settings from '../../settings.js'
import { newSince, hasNew, lastOf } from './comments-model.js'

const SEEN = 'commentsSeen'

function seenIn(roomId, callId) {
  return settings.get(SEEN)[roomId]?.[callId]
}

export function newComments(roomId, callId, comments) {
  return newSince(comments, seenIn(roomId, callId))
}

export function anyNew(roomId, call) {
  return hasNew(call.newestComment, seenIn(roomId, call.id))
}

export function markSeen(roomId, callId, comments) {
  const last = lastOf(comments)
  if (!hasNew(last, seenIn(roomId, callId))) return
  const all = settings.get(SEEN)
  settings.set(SEEN, { ...all, [roomId]: { ...all[roomId], [callId]: last } })
}
