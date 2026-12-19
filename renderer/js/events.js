// Events between the views of this window, so they don't import each other.
// Names in use: 'open-room' { roomId }, 'new-room', 'copy-invite',
// 'open-settings' { tab }, 'open-call' { roomId } (join that call, or show it), 'show-call'
// (back to the call you're in), 'leave-call', 'reply' { roomId, text }, 'mark-read'
// { roomId }, 'app-state' (the chat's summary for the tray and Dock), 'app-closing' (the
// app is quitting), 'context-menu' { element, items } (what the right-click found,
// for the views that know it: the message under the pointer and its items), 'update' { state,
// percent… } (over-the-air updates), 'call-state' { roomId, name } | null (the call you're in),
// 'secure-state' true | false (a secure room comes on screen or leaves it), 'context-command'
// { id, value } (a row of the right-click menu only the views do: Edit, Translate),
// 'edit-message' { roomId, id, thread } (one of your messages edited in the composer
// beside it, the thread's when `thread`)
import { report } from './safe.js'

const listeners = new Map()

export function on(name, fn) {
  if (!listeners.has(name)) listeners.set(name, new Set())
  listeners.get(name).add(fn)
  return () => listeners.get(name).delete(fn)
}

// Every listener hears it, whatever another one does: one that throws (or rejects) is reported
// to the error log (errors.js) and the rest still run, so one view's bug can't stop another
export function emit(name, data) {
  for (const fn of listeners.get(name) || []) {
    try {
      const result = fn(data)
      if (result && typeof result.then === 'function') result.then(undefined, report)
    } catch (err) {
      report(err)
    }
  }
}
