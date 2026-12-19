// "Catch me up", read ahead: once you open the lobby of a call that goes on, while this window is in no call, the AI
// worker on this computer reads the call's transcript so far into the model's cache (workers/qvac.js catchup-prime), so
// that when you join, the "Catch me up" card starts writing sooner. Never only because a call goes on in the room on
// screen. A read that began in the lobby goes on through Join and is kept for the catch-up. Nothing is shown and
// nothing is sent: the transcript is the room's, on this device already, and what the model read stays in a file QVAC
// keeps on this computer until the catch-up used it, the call ends, the lobby closes without you joining, you log out,
// or ten minutes pass with no new read. Never in a secure room, never started while you are in a call, never a
// download. Which call and when: read-ahead-plan.js
import * as ai from '../../ai.js'
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { onMe } from '../../me.js'
import { attempt, report, safely, listOf } from '../../safe.js'
import { secureOf, shownOf } from '../chat/secure.js'
import { transcriptOf, totalWords } from './follow-plan.js'
import { targetOf, sameTarget, readDue } from './read-ahead-plan.js'

const CHECK_MS = 30 * 1000 // ms between looks at whether a read is due

// callOf(roomId) → { callId, people } of that room's call going on, or null; inCallOf() → the room
// whose call this window is in, or null; wasIn(callId) → whether this window has been in that call;
// nameOf(roomId, key) → the name people see; namesOf(roomId) → the names of who is in its call
export function createReadAhead({ callOf, inCallOf, wasIn, nameOf, namesOf }) {
  let target = null // { roomId, callId } read ahead now
  let segments = null // its transcript, as the worker last gave it
  let last = null // { words, at } of its last read
  let job = null // { target, handle } of the read going on
  let kept = null // { roomId, callId } read and not forgotten yet
  let timer = null
  let soon = null

  function check() {
    // the room whose call's lobby is open (you're about to join), never only the room on screen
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
      // you joined the call being read: the read goes on (the catch-up waits for it) and stays
      if (!target || inCallOf() !== target.roomId) stopJob()
      // what was read goes, unless you joined that call: its catch-up uses it once
      if (kept && inCallOf() !== kept.roomId) forget()
      target = next
      segments = null
      last = null
      if (target) askTranscript()
    } else maybeRead()
    schedule()
  }

  // A look once what is going on now is over: Join closes the lobby before it opens the call, and
  // that moment in between is neither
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
    if (!readDue({ words, last, now: Date.now() })) return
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
          // past one request a catch-up goes in parts, which a read doesn't serve: not again
          last = { words: answer?.primed ? words : Infinity, at: Date.now() }
          if (answer?.primed) kept = mine
        })
      )
      .catch((err) => {
        if (job?.handle !== handle) return
        job = null
        // the minutes or Ask took the model: the next look tries again. No model: nothing more
        if (err?.cancelled) return
        if (err?.noModel) last = { words: Infinity, at: Date.now() }
        else {
          report(err)
          last = { words, at: Date.now() }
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
  // newer segments of the call read ahead: asked again; the call read ahead ended: it goes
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
  bus.on('call', later) // who is in each room's call (call.js keeps it first)
  events.on('call-state', later)
  events.on('shown', ({ place }) => {
    if (place === 'lobby') later()
  })
  settings.onChange('catchUp', later)
  ai.onStatus(later)
  // a log out: nothing read stays for an identity that isn't here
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
