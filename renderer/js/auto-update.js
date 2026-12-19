// What this window knows that holds an automatic update restart, sent to the main process (electron/autoupdate.js), which
// keeps the schedule (workers/lib/autoupdate.js). A call lives in this page, and so do the ring of a call starting and a
// voice or video message being recorded: main hears each change at once and, for recordings, a look every 2 s. Main sends
// the schedule back as 'auto-update' events (the update card's countdown, About's line), and 'auto-update-apply' when the
// countdown ran out: the card runs Restart now.
import * as events from './events.js'
import { t } from './i18n.js'
import { icon } from './ui/icons.js'
import { onMe } from './me.js'
import { isProtecting } from './views/chat/secure.js'
import { isRinging } from './views/call/ring.js'
import { isBusy as cameraBusy } from './views/chat/recorder.js'
// still loaded here, so every module loads in the order it did
import './views/chat/voice.js'
import { isSending } from './views/chat/files.js'
import { isRecording as voiceBusy } from './views/chat/voice-record.js'

const LOOK_MS = 2000

let inCall = false
let said = ''
let last = null // the last 'auto-update' state main sent

function facts() {
  return {
    call: inCall,
    ringing: isRinging(),
    recording: cameraBusy() || voiceBusy(),
    sending: isSending() // files from the composer on their way
  }
}

function send() {
  const now = facts()
  const key = JSON.stringify(now)
  if (key === said) return
  said = key
  window.bridge?.autoUpdateFacts?.(now)
}

export function start() {
  events.on('call-state', (next) => {
    inCall = Boolean(next)
    send()
  })
  events.on('auto-update', (state) => {
    last = state
  })
  setInterval(send, LOOK_MS)
  send()
  onMe((me) => {
    if (me) cameBack()
  })
}

// ---- Back after a restart by itself (the window was out of sight, the person away): once,
// the come-over strip across the top says so, with Dismiss. Never over onboarding or a secure
// room: then it waits for the next time the rooms are on screen
const SEEN = 'capy:auto-updated-seen'
let strip = null
let asked = false

async function cameBack() {
  if (asked || strip) return
  asked = true
  let came = null
  try {
    came = await window.bridge?.autoUpdate?.('back')
  } catch {}
  const version = String(window.bridge?.pkg?.()?.version || '')
  if (!came?.version || came.version.replace(/^v/, '') !== version.replace(/^v/, '')) return
  try {
    if (localStorage.getItem(SEEN) === version) return
  } catch {}
  const show = () => {
    if (isProtecting()) return setTimeout(show, 5000)
    showBack(version)
  }
  show()
}

function showBack(version) {
  const root = document.createElement('div')
  root.className = 'report-strip come-over come-over--updated'
  root.setAttribute('role', 'status')
  const mark = document.createElement('span')
  mark.className = 'report-strip__icon'
  mark.append(icon('check'))
  const text = document.createElement('span')
  text.className = 'report-strip__text come-over__text'
  text.append(
    ...sentence(t('Updated to {version} while you were away.'), { version: 'v' + version })
  )
  const dismiss = document.createElement('button')
  dismiss.type = 'button'
  dismiss.className = 'btn btn--sm btn--icon btn--quiet report-strip__close'
  dismiss.setAttribute('aria-label', t('Dismiss'))
  dismiss.title = t('Dismiss')
  dismiss.append(icon('x'))
  const off = onMe((me) => {
    if (me === false) close()
  })
  function close() {
    off()
    root.remove()
    strip = null
  }
  dismiss.addEventListener('click', () => {
    try {
      localStorage.setItem(SEEN, version)
    } catch {}
    close()
  })
  root.append(mark, text, dismiss)
  document.body.append(root)
  strip = root
  try {
    localStorage.setItem(SEEN, version) // once: not again at the next launch either
  } catch {}
}

// Not now, from the card: true when it put the restart off
export async function postpone() {
  try {
    return Boolean(await window.bridge?.autoUpdate?.('postpone'))
  } catch {
    return false
  }
}

// The schedule as main last said it, or asked for (Settings → About)
export async function state() {
  if (last) return last
  try {
    return (await window.bridge?.autoUpdate?.('status')) || null
  } catch {
    return null
  }
}

// A sentence whose {placeholders} are times or versions: nodes, each value in a .mono span (ltr,
// tabular, isolated in Arabic by rtl.css). `text` is already translated, its placeholders left:
// sentence(t('… after {time}.'), { time })
export function sentence(text, vars = {}) {
  const out = []
  let at = 0
  for (const match of text.matchAll(/\{(\w+)\}/g)) {
    if (match.index > at) out.push(text.slice(at, match.index))
    if (match[1] in vars) {
      const mono = document.createElement('span')
      mono.className = 'mono'
      mono.textContent = vars[match[1]]
      out.push(mono)
    } else {
      out.push(match[0])
    }
    at = match.index + match[0].length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

export function minutes(ms) {
  const seconds = Math.max(0, Math.ceil((ms || 0) / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

// Put off with Not now: the earliest next moment is later than now
export function putOff(state) {
  return state?.phase === 'due' && state.dueAt > Date.now()
}

// A call holds it in its automatic window (2 h passed): it restarts after the call by itself
export function heldByCall(state) {
  return (
    (state?.phase === 'due' || state?.phase === 'countdown') &&
    (state.waitingFor === 'call' || state.waitingFor === 'ringing')
  )
}
