import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { clock } from '../../lock.js'
import { onMe } from '../../me.js'
import { attempt, numberOf, report, safely, textOf } from '../../safe.js'
import { deviceLabel, isCode } from '../../device-label.js'
import { el, button } from './ui.js'
import { getDevices } from './device-list.js'
import { askLock } from './lock.js'

const START_FOR = 15000
const HOUR = 60 * 60 * 1000
const BUSY = ['starting', 'waiting', 'asked', 'sending']
const KEY = /^[0-9a-f]{64}$/
const SEND_NONE = {
  state: 'none',
  device: '',
  name: '',
  platform: '',
  code: '',
  expires: 0,
  slow: false
}

let state = { ...SEND_NONE }
let failed = ''
let stopFailed = ''
let locking = false
let startTimer = null
let open = null
const listeners = new Set()

export function sendStateOf(message) {
  const platform = textOf(message?.platform, 20)
  const code = isCode(message?.code) ? message.code : ''
  const device = textOf(message?.device, 64)
  const name = textOf(message?.name, 100)
  return {
    state: textOf(message?.state, 20) || 'none',
    device: KEY.test(device) ? device : '',
    name: name || code ? deviceLabel({ name, platform, code }) : '',
    platform,
    code,
    expires: Math.min(numberOf(message?.expires, 0), Date.now() + HOUR),
    slow: message?.slow === true
  }
}

bus.on('words-send-state', (message) => {
  state = sendStateOf(message)
  if (!state.code && state.device) {
    const listed = (getDevices() || []).find((device) => device && device.key === state.device)
    if (listed?.code) state.code = listed.code
  }
  failed = stopFailed = ''
  clearTimeout(startTimer)
  changed()
})

bus.on('error', (message) => {
  if (message?.request === 'words-send-cancel') {
    stopFailed = t('Couldn’t stop it. Try again.')
    changed()
    return
  }
  if (message?.request !== 'words-send-start') return
  clearTimeout(startTimer)
  stopped(t(textOf(message.message, 300) || 'Something went wrong. Try again.'))
})

onMe((me) => {
  if (me) return
  clearTimeout(startTimer)
  state = { ...SEND_NONE }
  failed = stopFailed = ''
  changed()
})

function stopped(why) {
  failed = why
  if (state.state === 'starting') state = { ...state, state: 'none' }
  changed()
}

function changed() {
  attempt(() => open?.paint(), null)
  for (const fn of listeners) attempt(() => fn(state), null)
}

export function sendState() {
  return state
}

export function sendFailed() {
  return failed
}

export function sendStopFailed() {
  return stopFailed
}

export function isSendBusy() {
  return locking || isSending()
}

export function expectSend(code) {
  if (isSending() && state.code !== code) return
  if (!code || state.code !== code) state = { ...SEND_NONE, code: isCode(code) ? code : '' }
  failed = stopFailed = ''
  changed()
}

export function onSendState(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function isSending(now = state) {
  return BUSY.includes(now.state)
}

export function askSendState() {
  bus.send('get-words-send')
}

export function cancelSend() {
  bus.send('words-send-cancel')
}

export function nameOfSend(now = state, devices = getDevices()) {
  const listed = (devices || []).find((device) => device && device.key === now.device)
  return listed?.name || now.name || t('your other device')
}

export async function sendWordsTo(device) {
  if (isSendBusy() || !KEY.test(device?.key || '')) return 'busy'
  locking = true
  changed()
  let reason = 'failed'
  try {
    reason = await askLock({
      touch: t('send your recovery words'),
      pin: t('Enter your PIN to send your 24 words to another device.'),
      confirm: {
        title: t('Send your 24 words to {name}?', { name: device.name }),
        body: t('It asks there first, then can add devices and show the words, as this one does.')
      }
    })
  } finally {
    locking = false
    changed()
  }
  if (reason !== 'ok') return reason
  failed = stopFailed = ''
  state = {
    ...SEND_NONE,
    state: 'starting',
    device: device.key,
    name: device.name,
    platform: device.platform,
    code: device.code
  }
  changed()
  openWordsSend()
  // a worker away holds the message until it is back, so only the wait below says it didn't answer
  bus.send('words-send-start', { device: device.key })
  clearTimeout(startTimer)
  startTimer = setTimeout(() => {
    if (state.state !== 'starting' || state.device !== device.key) return
    stopped(t('Capy didn’t answer. Try again.'))
    askSendState()
  }, START_FOR)
  return 'ok'
}

export function sendViewOf(now, name = nameOfSend(now), error = '') {
  const hint = t('Open Capy on {name}: it asks there before it takes the words.', { name })
  if (error) return { tone: 'no', icon: 'alert', lines: [[error, true]], busy: false }
  if (now.state === 'starting') {
    return { tone: 'asked', seek: true, lines: [[t('Getting ready…'), false]], busy: true }
  }
  if (now.state === 'waiting' && now.slow) {
    return {
      tone: 'warn',
      icon: 'alert',
      lines: [
        [t('{name} hasn’t answered yet.', { name }), true],
        [hint, false]
      ],
      busy: true
    }
  }
  if (now.state === 'waiting') {
    return {
      tone: 'asked',
      seek: true,
      lines: [
        [t('Waiting for {name}…', { name }), true],
        [hint, false]
      ],
      busy: true
    }
  }
  if (now.state === 'asked') {
    return {
      tone: 'asked',
      seek: true,
      lines: [[t('{name} is asking whether to take them. Answer there.', { name }), false]],
      busy: true
    }
  }
  if (now.state === 'sending') {
    return {
      tone: 'asked',
      seek: true,
      lines: [[t('Sending your 24 words to {name}…', { name }), false]],
      busy: true
    }
  }
  if (now.state === 'sent') {
    return {
      tone: 'ok',
      icon: 'check',
      lines: [[t('{name} keeps your 24 words now.', { name }), true]],
      busy: false
    }
  }
  if (now.state === 'declined') {
    return {
      tone: 'no',
      icon: 'x',
      lines: [[t('Declined on {name}. The words didn’t go.', { name }), true]],
      busy: false
    }
  }
  if (now.state === 'expired') {
    return {
      tone: 'off',
      icon: 'clock',
      lines: [
        [t('Nobody answered on {name} in 10 minutes.', { name }), true],
        [t('The words didn’t go.'), false]
      ],
      busy: false
    }
  }
  if (now.state === 'cancelled') {
    return {
      tone: 'off',
      icon: 'x',
      lines: [[t('Stopped. The words didn’t go.'), true]],
      busy: false
    }
  }
  if (now.state === 'failed') {
    return {
      tone: 'no',
      icon: 'alert',
      lines: [[t('Something went wrong. The words didn’t go to {name}.', { name }), true]],
      busy: false
    }
  }
  if (now.state === 'none') return null
  return {
    tone: 'no',
    icon: 'alert',
    lines: [[t('Something went wrong. Try again.'), true]],
    busy: false
  }
}

export function sendTile(view) {
  const tile = el('div', 'stage stage--' + view.tone)
  if (view.seek) {
    const rings = el('div', 'ob-seek')
    rings.setAttribute('aria-hidden', 'true')
    rings.append(
      el('span', 'ob-seek__ring'),
      el('span', 'ob-seek__ring ob-seek__ring--late'),
      el('span', 'ob-seek__dot')
    )
    tile.append(rings)
  } else {
    tile.append(icon(view.icon))
  }
  for (const [text, strong] of view.lines) {
    tile.append(el('p', 'stage__line' + (strong ? ' stage__line--strong' : ''), text))
  }
  return tile
}

export function sendLeft(now = state) {
  return now.expires > 0 && ['waiting', 'asked'].includes(now.state)
    ? clock(Math.max(0, now.expires - Date.now()))
    : ''
}

export function openWordsSend() {
  if (open) {
    attempt(() => open.paint(), null)
    return
  }
  try {
    open = build()
  } catch (err) {
    report(err)
    open = null
  }
}

function build() {
  const returnFocus = attempt(() => document.activeElement, null)
  const dialog = el('dialog', 'set-modal dlink words-send')
  dialog.setAttribute('aria-labelledby', 'words-send-title')
  const close = el('button', 'btn btn--icon btn--quiet set-modal__close')
  close.type = 'button'
  close.setAttribute('aria-label', t('Close'))
  close.title = t('Close')
  close.append(icon('x'))
  const title = el('h2', 'set-modal__title', t('Send your 24 words'))
  title.id = 'words-send-title'
  const stage = el('div', 'dlink__stage')
  const foot = el('p', 'dlink__foot')
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')
  const actions = el('div', 'actions')
  dialog.append(close, title, stage, foot, status, actions)

  const stop = button(t('Stop sending'), 'btn btn--quiet')
  const done = button(t('Close'), 'btn')
  stop.addEventListener(
    'click',
    safely(() => {
      stop.disabled = true
      cancelSend()
    })
  )
  for (const one of [close, done]) {
    one.addEventListener(
      'click',
      safely(() => dialog.close())
    )
  }
  dialog.addEventListener(
    'click',
    safely((event) => {
      if (event.target === dialog) dialog.close()
    })
  )

  let shown = ''
  function paint() {
    const name = nameOfSend()
    const view = sendViewOf(state, name, failed)
    if (!view) {
      stage.replaceChildren()
      foot.textContent = ''
      actions.replaceChildren(done)
      return
    }
    stage.replaceChildren(sendTile(view))
    const left = sendLeft()
    foot.className = 'dlink__foot' + (stopFailed ? ' dlink__foot--no' : '')
    foot.textContent = stopFailed || (left ? t('{time} left to answer.', { time: left }) : '')
    stop.disabled = !view.busy
    actions.replaceChildren(...(view.busy ? [stop, done] : [done]))
    const say = view.lines[0][0]
    if (say !== status.textContent) status.textContent = say
    const now = state.state + ':' + view.busy
    if (now !== shown) {
      shown = now
      attempt(() => actions.lastElementChild?.focus(), null)
    }
  }

  const tick = setInterval(
    safely(() => {
      const left = sendLeft()
      if (left && !stopFailed) foot.textContent = t('{time} left to answer.', { time: left })
    }),
    1000
  )
  dialog.addEventListener('close', () => {
    clearInterval(tick)
    open = null
    attempt(() => dialog.remove(), null)
    if (returnFocus && returnFocus.isConnected) attempt(() => returnFocus.focus(), null)
  })
  document.body.append(dialog)
  try {
    dialog.showModal()
  } catch (err) {
    clearInterval(tick)
    dialog.remove()
    throw err
  }
  paint()
  return { close: () => dialog.close(), paint }
}
