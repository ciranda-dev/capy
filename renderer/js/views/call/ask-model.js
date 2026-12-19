export const ASK_AGAIN = 60
export const ASKING_FOR = 2000
export const UNLINKED_FOR = 10000
export const CHIME_AGAIN = 60000
export const KEPT_ROWS = 6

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

export function joinModeOf({ holds = false, deniedAt = null, now = 0 } = {}) {
  if (!holds) return { mode: 'join', left: 0 }
  const left = deniedAt === null ? 0 : Math.ceil((deniedAt + ASK_AGAIN * 1000 - now) / 1000)
  return left > 0 ? { mode: 'denied', left } : { mode: 'ask', left: 0 }
}

export function clockOf(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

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

export function createGate() {
  const chimed = new Map()
  const notified = new Set()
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
