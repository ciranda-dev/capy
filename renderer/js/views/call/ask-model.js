// Ask to join: what the lobby says while the room's switch is on and you are no owner or admin
// there, and when the owner's and the admins' devices chime and notify for someone who asks. No
// imports (test/ask-model.js evaluates it as it is): the words are the views' (call/lobby.js,
// call/asks.js), picked by the names this returns, so every one of them goes through t() there.

export const ASK_AGAIN = 60 // s after a denial before the button asks again (the worker holds it too)
export const ASKING_FOR = 2000 // ms "Asking…" shows before "Waiting…"
export const UNLINKED_FOR = 10000 // ms this device reaches nobody of the room before the lobby says so
export const CHIME_AGAIN = 60000 // ms: someone who asks again within it doesn't chime again
export const KEPT_ROWS = 6 // rows the card shows before "and {count} more"

// The lobby's heading, who line and button. phase: 'before' (nothing asked yet), 'waiting'
// (asked; `since` when) or 'denied' (`until` when the button asks again); people: how many are
// in the call; hosts: how many owners and admins are in it; online: how many are online in the
// room; heard: an owner's or an admin's device said it saw the ask; connected: this device
// reaches someone of the room, as measured (`unlinkedSince` past UNLINKED_FOR says it doesn't)
export function lobbyState({
  phase = 'before',
  since = 0,
  until = 0,
  now = 0,
  people = 0,
  hosts = 0,
  online = 0,
  heard = false,
  unlinkedSince = null
} = {}) {
  if (phase === 'denied') {
    const left = Math.max(0, Math.ceil((until - now) / 1000))
    return { heading: 'denied', who: 'denied', button: left > 0 ? 'againIn' : 'again', left }
  }
  if (phase === 'waiting') {
    const button = now - since < ASKING_FOR ? 'asking' : 'waiting'
    let who
    if (unlinkedSince !== null && now - unlinkedSince >= UNLINKED_FOR) who = 'unlinked'
    else if (hosts === 1) who = 'oneHost'
    else if (hosts === 2) who = 'twoHosts'
    else if (hosts > 2) who = 'hostsInCall'
    else if (online > 0) who = heard ? 'reached' : 'waiting'
    else who = 'noneOnline'
    return { heading: 'waiting', who, button, left: 0 }
  }
  let who
  if (people > 0) who = people === 1 ? 'oneInCall' : 'inCall'
  else who = online > 0 ? 'nobody' : 'nobodyNoHost'
  return { heading: 'ask', who, button: 'ask', left: 0 }
}

// What a Join for the room's call is now (the ring's card, the header's pill, a meeting's Join):
// 'join' while nothing holds you; 'ask' while the room's Ask to join does (its switch on, you no
// owner or admin there and not let into its call), so it says Ask to join and leads to the lobby's
// ask; 'denied' while the minute after a denial runs ({ left } seconds of it), when there is no Join
// at all, or its countdown
export function joinModeOf({ holds = false, deniedAt = null, now = 0 } = {}) {
  if (!holds) return { mode: 'join', left: 0 }
  const left = deniedAt === null ? 0 : Math.ceil((deniedAt + ASK_AGAIN * 1000 - now) / 1000)
  return left > 0 ? { mode: 'denied', left } : { mode: 'ask', left: 0 }
}

// A countdown as the button says it, in mono: 0:59
export function clockOf(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

// Who waits, in the order this device first saw them, the first first: [{ key, call, ms, older }]
// as the worker sends them, each with `at` (when, on this clock) kept from the list before, so a
// row keeps its place on every redraw; older: in the call on an app that can't ask. A list that
// isn't one, or a row that isn't, is nobody
export function asksOf(sent, before = [], now = 0) {
  const known = new Map(before.map((row) => [row.key, row.at]))
  const out = []
  for (const row of Array.isArray(sent) ? sent : []) {
    if (!row || typeof row.key !== 'string' || !/^[0-9a-f]{64}$/.test(row.key)) continue
    if (out.some((one) => one.key === row.key)) continue
    const ms = Number.isFinite(row.ms) && row.ms >= 0 ? row.ms : 0
    out.push({
      key: row.key,
      call: String(row.call ?? ''),
      at: known.get(row.key) ?? now - ms,
      older: row.older === true
    })
  }
  return out.sort((a, b) => a.at - b.at)
}

// When the owner's and the admins' devices chime and notify: once per new asker (a chime not again
// for someone who asks again within CHIME_AGAIN), one notification per asker per call, ever (none
// for a re-ask after a denial). Kept on this device only, never sent
export function createGate() {
  const chimed = new Map() // `${room} ${key}` -> when it last chimed
  const notified = new Set() // `${room} ${call} ${key}`
  return {
    chime(room, key, now) {
      const id = room + ' ' + key
      const last = chimed.get(id)
      if (last !== undefined && now - last < CHIME_AGAIN) return false
      chimed.set(id, now)
      return true
    },
    notify(room, call, key) {
      const id = room + ' ' + call + ' ' + key
      if (notified.has(id)) return false
      notified.add(id)
      return true
    },
    // a room's call is over: nothing of who asked in it stays
    forget(room) {
      for (const id of [...chimed.keys()]) if (id.startsWith(room + ' ')) chimed.delete(id)
      for (const id of [...notified]) if (id.startsWith(room + ' ')) notified.delete(id)
    },
    clear() {
      chimed.clear()
      notified.clear()
    }
  }
}
