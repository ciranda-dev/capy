import * as events from './events.js'
import { t } from './i18n.js'
import { icon } from './ui/icons.js'
import { onMe } from './me.js'
import { isProtecting } from './views/chat/secure.js'
import { isRinging } from './views/call/ring.js'
import { isBusy as cameraBusy } from './views/chat/recorder.js'
import './views/chat/voice.js'
import { isSending } from './views/chat/files.js'
import { isRecording as voiceBusy } from './views/chat/voice-record.js'

const LOOK_MS = 2000

let inCall = false
let said = ''
let last = null

function facts() {
  return {
    call: inCall,
    ringing: isRinging(),
    recording: cameraBusy() || voiceBusy(),
    sending: isSending()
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
    localStorage.setItem(SEEN, version)
  } catch {}
}

export async function postpone() {
  try {
    return Boolean(await window.bridge?.autoUpdate?.('postpone'))
  } catch {
    return false
  }
}

export async function state() {
  if (last) return last
  try {
    return (await window.bridge?.autoUpdate?.('status')) || null
  } catch {
    return null
  }
}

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

export function putOff(state) {
  return state?.phase === 'due' && state.dueAt > Date.now()
}

export function heldByCall(state) {
  return (
    (state?.phase === 'due' || state?.phase === 'countdown') &&
    (state.waitingFor === 'call' || state.waitingFor === 'ringing')
  )
}
