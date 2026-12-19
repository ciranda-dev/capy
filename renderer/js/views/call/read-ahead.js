import * as ai from '../../ai.js'
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { onMe } from '../../me.js'
import { attempt, report, safely, listOf } from '../../safe.js'
import { secureOf, shownOf } from '../chat/secure.js'
import { transcriptOf, totalWords } from './follow-plan.js'
import { targetOf, sameTarget, readDue } from './read-ahead-plan.js'

const CHECK_MS = 30 * 1000

export function createReadAhead({ callOf, inCallOf, wasIn, nameOf, namesOf }) {
  let target = null
  let segments = null
  let last = null
  let job = null
  let kept = null
  let timer = null
  let soon = null

  function check() {
    const lobby = shownOf('lobby')
    const call = lobby ? attempt(() => callOf(lobby), null) : null
    const next = targetOf({
      lobby,
      inCall: inCallOf() !== null,
      call,
      secure: !!secureOf(lobby),
      on: settings.get('catchUp') !== false,
      model: ai.hasModel('llm'),
      light: attempt(() => ai.inCallWeight(), 'unknown') === null,
      wasIn: !!call && attempt(() => wasIn(call.callId), true)
    })
    if (!sameTarget(next, target)) {
      if (!target || inCallOf() !== target.roomId) stopJob()
      if (kept && inCallOf() !== kept.roomId) forget()
      target = next
      segments = null
      last = null
      if (target) askTranscript()
    } else maybeRead()
    schedule()
  }

  function later() {
    clearTimeout(soon)
    soon = setTimeout(safely(check), 0)
  }

  function schedule() {
    clearTimeout(timer)
    timer = target ? setTimeout(safely(check), CHECK_MS) : null
  }

  function askTranscript() {
    bus.send('get-notes', { roomId: target.roomId, callId: target.callId })
  }

  function maybeRead() {
    if (!target || job || segments === null) return
    const words = attempt(() => totalWords(segments), 0)
    if (!readDue({ words, last, now: performance.now() })) return
    const mine = target
    const transcript = transcriptOf(segments, (key) => nameOf(mine.roomId, key))
    const handle = ai.readAhead(mine.callId, transcript, listOf(namesOf(mine.roomId)), {
      secure: !!secureOf(mine.roomId)
    })
    job = { target: mine, handle }
    handle.promise
      .then(
        safely((answer) => {
          if (job?.handle !== handle) return
          job = null
          last = { words: answer?.primed ? words : Infinity, at: performance.now() }
          if (answer?.primed) kept = mine
        })
      )
      .catch((err) => {
        if (job?.handle !== handle) return
        job = null
        if (err?.cancelled) return
        if (err?.noModel) last = { words: Infinity, at: performance.now() }
        else {
          report(err)
          last = { words, at: performance.now() }
        }
      })
  }

  function stopJob() {
    if (job) attempt(() => job.handle.cancel())
    job = null
  }

  function forget() {
    if (kept) attempt(() => ai.dropReadAhead(kept.callId))
    kept = null
  }

  bus.on('notes', ({ roomId, callId, segments: list }) => {
    if (!target || roomId !== target.roomId || callId !== target.callId) return
    segments = listOf(list)
    attempt(maybeRead)
  })
  bus.on('calls', ({ roomId, calls }) => {
    const list = listOf(calls)
    if (kept && roomId === kept.roomId) {
      const call = list.find((item) => item?.id === kept.callId)
      if (call && call.endedAt !== null && call.endedAt !== undefined) forget()
    }
    if (!target || roomId !== target.roomId) return
    const call = list.find((item) => item?.id === target.callId)
    if (call && segments !== null && call.segments !== segments.length) askTranscript()
  })
  bus.on('call', later)
  events.on('call-state', later)
  events.on('shown', ({ place }) => {
    if (place === 'lobby') later()
  })
  settings.onChange('catchUp', later)
  ai.onStatus(later)
  onMe((me) => {
    if (me !== false) return
    stopJob()
    target = null
    segments = null
    last = null
    kept = null
    attempt(() => ai.dropReadAhead())
    schedule()
  })

  return { check }
}
