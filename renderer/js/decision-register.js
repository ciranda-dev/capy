import * as bus from './bus.js'
import * as ai from './ai.js'
import * as events from './events.js'
import * as settings from './settings.js'
import * as privacy from './privacy.js'
import { getMe, onMe } from './me.js'
import { t } from './i18n.js'
import { toast } from './ui/toast.js'
import { chirp } from './media/tones.js'
import { roomName } from './views/schedule/state.js'
import { listOf, safely } from './safe.js'

const CHECK_EVERY = 60 * 1000
const SAID = 10000

const listeners = new Set()
const waiting = new Map()
const asking = new Map()
let identity = null

export function onChange(fn) {
  listeners.add(fn)
}

function changed() {
  for (const fn of listeners) safely(fn)()
}

const keyOf = (roomId, callId, id) => roomId + '/' + callId + '/' + id
const askedKey = (roomId, review) => keyOf(roomId, review.callId, review.id) + '/' + review.due
const inRoom = (roomId, key) => key.startsWith(roomId + '/')

function mine(name, empty) {
  const me = getMe()
  return (me && settings.get(name)[me.key]) || empty
}

function keep(name, value) {
  const me = getMe()
  if (me) settings.set(name, { ...settings.get(name), [me.key]: value })
}

bus.on(
  'decision-written',
  safely(async ({ roomId, callId, id, text, others }) => {
    const key = keyOf(roomId, callId, id)
    const token = {}
    asking.set(key, token)
    dismissConflict(roomId, callId, id)
    const candidates = listOf(others).filter(
      (other) => other.text.toLowerCase() !== text.toLowerCase()
    )
    if (candidates.length === 0) return
    if (!ai.lastKnownStatus()) await ai.status()
    if (!ai.hasEmbedModel()) return
    const matches = await ai.related([text, ...candidates.map((other) => other.text)])
    if (asking.get(key) !== token) return
    asking.delete(key)
    if (matches.length === 0) return
    keep('decisionConflicts', {
      ...mine('decisionConflicts', {}),
      [key]: matches.map((match) => candidates[match.i])
    })
    changed()
    toast(t('This decision may contradict an earlier one.'), {
      action: { label: t('Review'), run: () => openDecisions(roomId, callId) },
      duration: SAID
    })
  })
)

export function conflictsOf(roomId, callId, id) {
  return listOf(mine('decisionConflicts', {})[keyOf(roomId, callId, id)])
}

export function dismissConflict(roomId, callId, id) {
  const all = { ...mine('decisionConflicts', {}) }
  if (!(keyOf(roomId, callId, id) in all)) return
  delete all[keyOf(roomId, callId, id)]
  keep('decisionConflicts', all)
  changed()
}

function keepAsked(roomId, reviews) {
  const due = new Set(reviews.map((review) => askedKey(roomId, review)))
  keep(
    'stillTrueAsked',
    mine('stillTrueAsked', []).filter((key) => !inRoom(roomId, key) || due.has(key))
  )
}

function keepConflicts(roomId, standing) {
  const all = Object.entries(mine('decisionConflicts', {}))
  keep(
    'decisionConflicts',
    Object.fromEntries(all.filter(([key]) => !inRoom(roomId, key) || standing.has(key)))
  )
}

bus.on(
  'decision-reviews',
  safely(({ roomId, reviews }) => {
    waiting.set(roomId, listOf(reviews))
    keepAsked(roomId, waiting.get(roomId))
    check()
  })
)
bus.on(
  'decisions',
  safely(({ roomId, groups }) => {
    const standing = listOf(groups).flatMap((group) =>
      listOf(group.decisions).map((decision) => keyOf(roomId, group.callId, decision.id))
    )
    keepConflicts(roomId, new Set(standing))
  })
)
for (const type of ['room-left', 'room-erased']) {
  bus.on(
    type,
    safely(({ roomId }) => {
      waiting.delete(roomId)
      keepAsked(roomId, [])
      keepConflicts(roomId, new Set())
    })
  )
}
bus.on(
  'rooms',
  safely(({ rooms }) => {
    const ids = new Set(listOf(rooms).map((room) => room.id))
    for (const roomId of waiting.keys()) if (!ids.has(roomId)) waiting.delete(roomId)
  })
)
// the worker sends reviews again only when they change, so a profile edit keeps them
onMe((me) => {
  const key = me ? me.key : null
  if (key === identity) return
  identity = key
  waiting.clear()
  asking.clear()
})
setInterval(safely(check), CHECK_EVERY)

export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
}

function check() {
  if (!getMe()) return
  const day = today()
  const asked = mine('stillTrueAsked', [])
  for (const [roomId, reviews] of waiting) {
    for (const review of reviews) {
      const key = askedKey(roomId, review)
      if (review.due > day || asked.includes(key)) continue
      keep('stillTrueAsked', [...asked, key])
      remind(roomId, review)
      return // one at a time: the next comes at the next check
    }
  }
}

function remind(roomId, review) {
  if (window.bridge.notify && !settings.get('dnd') && settings.get('notifications') !== false) {
    // with the privacy screen on, a notification says no words
    const hidden = privacy.on()
    window.bridge.notify({
      roomId,
      panel: 'decisions',
      callId: review.callId,
      title: hidden ? t('Decision reminder') : t('Still true?'),
      body: hidden ? '' : review.text + ' · ' + roomName(roomId),
      silent: true
    })
    if (settings.get('sound') !== false) chirp()
  }
  toast(t('Still true? “{text}”', { text: review.text }), {
    action: { label: t('Review'), run: () => openDecisions(roomId, review.callId) },
    duration: SAID
  })
}

function openDecisions(roomId, callId) {
  events.emit('open-panel', { roomId, panel: 'decisions', callId })
}
