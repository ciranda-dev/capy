import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import { qrSvg, qrMark, inviteChip } from '../../ui/trust.js'
import { clock } from '../../lock.js'
import { attempt, numberOf, report, safely, textOf } from '../../safe.js'
import { el, append, button } from './ui.js'
import { iconOf, platformName, phaseOf } from './device-facts.js'
import { deviceLabel, isCode, typeName } from '../../device-label.js'
import { askLock, lockReasonOf } from './lock.js'
import { getMe } from '../../me.js'
import {
  askSendState,
  cancelSend,
  expectSend,
  nameOfSend,
  onSendState,
  sendFailed,
  sendLeft,
  sendState,
  sendStopFailed,
  sendTile,
  sendViewOf
} from './words-send.js'

const CLOSES_AFTER = 3000
const WORDS_WAIT = 20000
const HOUR = 60 * 60 * 1000
const NONE = { state: 'none', expires: 0, name: '', platform: '', code: '', slow: false }
const UNUSED = ['none', 'open', 'cancelled']

let made = null
let state = { ...NONE }
let open = null
const listeners = new Set()

bus.on('device-link', (message) => {
  const link = textOf(message?.link, 1000)
  if (!link.startsWith('capy://device/')) return
  made = {
    link,
    expires: Math.min(numberOf(message.expires, 0), Date.now() + HOUR),
    size: numberOf(message.size, 0),
    rows: Array.isArray(message.rows) ? message.rows : []
  }
  changed()
})

bus.on('device-link-state', (message) => {
  state = {
    state: textOf(message?.state, 20) || 'none',
    expires: Math.min(numberOf(message?.expires, 0), Date.now() + HOUR),
    name: textOf(message?.name, 100),
    platform: textOf(message?.platform, 20),
    code: isCode(message?.code) ? message.code : '',
    slow: message?.slow === true
  }
  changed()
})

function changed() {
  attempt(() => open?.paint(), null)
  for (const fn of listeners) attempt(() => fn(state), null)
}

export function linkState() {
  return state
}

export function onLinkState(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function isDialogOpen() {
  return open !== null
}

export function answer(accept, words = false) {
  bus.send(
    'device-link-answer',
    accept === true && words === true ? { accept: true, words: true } : { accept: accept === true }
  )
}

const askKeyOf = (now) => [now.platform, now.code, now.name, now.expires].join(':')

export async function acceptAsk(words = false) {
  const asked = askKeyOf(state)
  const name = askerOf(state)
  let reason = 'failed'
  try {
    reason = await askLock(
      words
        ? {
            touch: t('send your recovery words'),
            pin: t('Enter your PIN to send your 24 words to the new device.'),
            confirm: {
              title: t('Add {name} and send it your 24 words?', { name }),
              body: t(
                'It gets your rooms and messages, and can then add devices and show the words.'
              )
            }
          }
        : {
            touch: t('add a device'),
            pin: t('Enter your PIN to add a device.'),
            confirm: {
              title: t('Add {name}?', { name }),
              body: t('It gets your rooms and messages.')
            }
          }
    )
  } catch (err) {
    report(err)
  }
  if (state.state !== 'asked' || askKeyOf(state) !== asked) return 'stale'
  if (reason === 'ok') answer(true, words)
  return reason
}

export function askerOf(state) {
  return state.code
    ? deviceLabel({ platform: state.platform, code: state.code })
    : typeName(state.platform)
}

export function askerKindOf(state) {
  const kind = platformName(state.platform)
  return kind === typeName(state.platform) ? '' : kind
}

function canShare() {
  return window.bridge?.platform === 'darwin' && typeof window.bridge?.shareLink === 'function'
}

export function askLinkState() {
  bus.send('get-device-link')
}

export function openDeviceLink({ fresh = false } = {}) {
  if (open) {
    if (!fresh) return
    made = null
    state = { ...NONE }
    bus.send('device-link-start')
    attempt(() => open.paint(), null)
    return
  }
  const live = made && ['live', 'asked', 'busy'].includes(phaseOf(state.state))
  if (fresh || !live) {
    made = null
    state = { ...NONE }
    bus.send('device-link-start')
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
  const dialog = el('dialog', 'set-modal dlink')
  dialog.setAttribute('aria-labelledby', 'dlink-title')
  const close = el('button', 'btn btn--icon btn--quiet set-modal__close')
  close.type = 'button'
  close.setAttribute('aria-label', t('Close'))
  close.title = t('Close')
  close.append(icon('x'))
  const title = el('h2', 'set-modal__title')
  title.id = 'dlink-title'
  const sub = el('div', 'dlink__sub')
  const stage = el('div', 'dlink__stage')
  const chip = el('div', 'dlink__chip')
  const foot = el('p', 'dlink__foot')
  foot.setAttribute('aria-live', 'off')
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')
  const actions = el('div', 'actions')
  dialog.append(close, title, sub, stage, chip, foot, status, actions)

  const copyLabel = fitLabel([t('Copy link'), t('Copied'), t("Couldn't copy")])
  const copy = button('', 'btn btn--primary trust-qr__copy')
  const linkIcons = el('span', 'trust-qr__icons')
  linkIcons.setAttribute('aria-hidden', 'true')
  linkIcons.append(icon('link'), icon('check'))
  copy.append(linkIcons, copyLabel.element)
  copy.setAttribute('aria-live', 'polite')
  const share = button('', 'btn btn--primary')
  share.append(icon('share'), el('span', '', t('Share')))
  const decline = button(t('Decline'), 'btn btn--quiet')
  const acceptLabel = fitLabel([t('Accept'), t('Adding…')])
  const accept = button('', 'btn btn--primary')
  accept.append(icon('check'), acceptLabel.element)
  const closeButton = button(t('Close'), 'btn btn--quiet')
  const closeEnd = button(t('Close'), 'btn')
  const again = button('', 'btn btn--primary')
  again.append(icon('qr'), el('span', '', t('Make a new link')))
  const stopWords = button(t('Stop sending'), 'btn btn--quiet')
  const wordsBox = el('input', 'check')
  wordsBox.type = 'checkbox'
  wordsBox.id = 'dlink-words'
  const wordsRow = el('label', 'check-row dlink__words')
  wordsRow.htmlFor = wordsBox.id
  wordsRow.append(wordsBox, el('span', '', t('Also send the 24 words to this device')))
  wordsRow.hidden = getMe()?.words !== true
  const lockLine = el('p', 'input-hint is-invalid dlink__lock')
  lockLine.setAttribute('aria-live', 'polite')
  let locking = false
  let sentWords = false
  let expected = false
  let wordsLate = false
  let wordsTimer = null

  let copiedTimer = null
  copy.addEventListener(
    'click',
    safely(async () => {
      if (!made) return
      let ok = true
      try {
        await navigator.clipboard.writeText(made.link)
      } catch {
        ok = false
      }
      clearTimeout(copiedTimer)
      copy.classList.toggle('is-copied', ok)
      copyLabel.show(ok ? t('Copied') : t("Couldn't copy"))
      copiedTimer = setTimeout(
        safely(() => {
          copy.classList.remove('is-copied')
          copyLabel.show(t('Copy link'))
        }),
        1600
      )
    })
  )
  share.addEventListener(
    'click',
    safely(async () => {
      if (!made || !canShare()) return
      const box = attempt(() => share.getBoundingClientRect(), null)
      await window.bridge.shareLink(made.link, box ? { x: box.left, y: box.bottom } : null)
    })
  )
  decline.addEventListener(
    'click',
    safely(() => answer(false))
  )
  accept.addEventListener(
    'click',
    safely(async () => {
      if (locking) return
      lockLine.textContent = ''
      const words = wordsBox.checked && getMe()?.words === true
      locking = true
      accept.disabled = decline.disabled = wordsBox.disabled = true
      let reason = 'failed'
      try {
        reason = await acceptAsk(words)
      } finally {
        locking = false
        accept.disabled = decline.disabled = wordsBox.disabled = false
      }
      if (!dialog.open || reason === 'stale') return
      if (reason !== 'ok') {
        lockLine.textContent = lockReasonOf(reason)
        return
      }
      accept.disabled = decline.disabled = true
      sentWords = words
    })
  )
  stopWords.addEventListener(
    'click',
    safely(() => {
      stopWords.disabled = true
      cancelSend()
    })
  )
  const offWords = onSendState(() => {
    if (sentWords && state.state === 'added') attempt(paint, null)
  })
  for (const one of [close, closeButton, closeEnd]) {
    one.addEventListener(
      'click',
      safely(() => dialog.close())
    )
  }
  again.addEventListener(
    'click',
    safely(() => {
      made = null
      state = { ...NONE }
      bus.send('device-link-start')
      paint()
    })
  )
  dialog.addEventListener(
    'click',
    safely((event) => {
      if (event.target === dialog) dialog.close()
    })
  )
  let failed = ''
  const offError = bus.on('error', (message) => {
    if (message?.request !== 'device-link-start' && message?.request !== 'device-link-answer') {
      return
    }
    failed = t(textOf(message.message, 300) || 'Something went wrong. Try again.')
    accept.disabled = decline.disabled = false
    attempt(paint, null)
  })

  let drawnQr = null
  let shown = ''
  let closeTimer = null
  let tickTimer = null

  function left() {
    const expires = state.expires || made?.expires || 0
    return clock(Math.max(0, expires - Date.now()))
  }

  function timed(key, rest = '') {
    const marker = '\u0001'
    const text = t(key, { time: marker })
    const [before, after = ''] = text.split(marker)
    const time = el('b', '', left())
    time.dir = 'ltr'
    foot.replaceChildren(before, time, after + (rest ? ' ' + rest : ''))
  }

  function steps() {
    const list = el('ol', 'dlink__steps')
    const first = el('li')
    const second = el('li')
    const marker = ['\u0001', '\u0002']
    const text = t('On the new device, open Capy and choose {first} → {second}.', {
      first: marker[0],
      second: marker[1]
    })
    const [a, rest = ''] = text.split(marker[0])
    const [b, c = ''] = rest.split(marker[1])
    const line = el('span')
    line.append(
      a,
      el('strong', '', t('I already use Capy')),
      b,
      el('strong', '', t('Link to my account')),
      c
    )
    first.append(el('b', '', '1'), line)
    second.append(
      el('b', '', '2'),
      el('span', '', t('Scan this code with it, or send it this link.'))
    )
    list.append(first, second)
    return list
  }

  function says() {
    const box = el('div', 'dlink__says')
    const copyBox = el('div')
    const name = el('div', 'dlink__says-name dev-name', askerOf(state))
    append(
      copyBox,
      el('div', 'dlink__says-label', t('Says it is')),
      name,
      el('div', 'dlink__says-kind', askerKindOf(state))
    )
    box.append(icon(iconOf(state.platform)), copyBox)
    return box
  }

  function seek(line) {
    const tile = el('div', 'stage stage--asked')
    const rings = el('div', 'ob-seek')
    rings.setAttribute('aria-hidden', 'true')
    rings.append(
      el('span', 'ob-seek__ring'),
      el('span', 'ob-seek__ring ob-seek__ring--late'),
      el('span', 'ob-seek__dot')
    )
    tile.append(rings, el('p', 'stage__line', line))
    return tile
  }

  function ended(kind, iconName, lines) {
    const tile = el('div', 'stage stage--' + kind)
    tile.append(icon(iconName))
    for (const [text, strong] of lines) {
      tile.append(el('p', 'stage__line' + (strong ? ' stage__line--strong' : ''), text))
    }
    return tile
  }

  function actionsOf(...buttons) {
    actions.replaceChildren(...buttons.filter(Boolean))
  }

  function linkActions(on) {
    copy.disabled = share.disabled = !on
    actions.classList.toggle('actions--fill', canShare())
    actionsOf(copy, canShare() ? share : null)
  }

  function paint() {
    const phase = phaseOf(state.state)
    const name = askerOf(state)
    chip.classList.add('is-off')
    foot.className = 'dlink__foot'
    actions.classList.remove('actions--fill')
    clearTimeout(closeTimer)
    if (phase === 'live' || phase === 'none') {
      sentWords = expected = wordsLate = false
      clearTimeout(wordsTimer)
    }
    if (phase !== 'asked') {
      wordsBox.checked = false
      lockLine.textContent = ''
    }
    if (state.state === 'added' && sentWords && !expected) {
      expected = true
      expectSend(state.code)
      askSendState()
      clearTimeout(wordsTimer)
      wordsTimer = setTimeout(
        safely(() => {
          wordsLate = true
          paint()
        }),
        WORDS_WAIT
      )
    }
    let say = ''
    if (failed) {
      title.textContent = t('Add a device')
      sub.replaceChildren(el('p', '', failed))
      stage.replaceChildren(ended('no', 'alert', [[failed, true]]))
      drawnQr = null
      foot.replaceChildren()
      actionsOf(closeButton, again)
      say = failed
      failed = ''
    } else if (phase === 'busy') {
      title.textContent = t('Adding {name}', { name })
      sub.replaceChildren(
        el(
          'p',
          '',
          t(
            'You accepted it. It gets your rooms and messages once it’s added: keep Capy open on both devices until then.'
          )
        )
      )
      drawnQr = null
      foot.replaceChildren()
      if (state.slow && state.state === 'accepting') {
        stage.replaceChildren(
          ended('warn', 'alert', [
            [t('{name} hasn’t answered yet.', { name }), true],
            [
              t('Keep Capy open on both devices, on a network. If nothing comes, make a new link.'),
              false
            ]
          ])
        )
        actionsOf(closeButton, again)
        say = t('{name} hasn’t answered yet.', { name })
      } else {
        const line =
          state.state === 'adding'
            ? t('Adding it to your account…')
            : t('Waiting for {name} to answer…', { name })
        stage.replaceChildren(seek(line))
        accept.disabled = decline.disabled = true
        accept.setAttribute('aria-busy', 'true')
        acceptLabel.show(t('Adding…'))
        actionsOf(decline, accept)
        say = line
      }
    } else if (phase === 'asked') {
      title.textContent = t('Add this device?')
      sub.replaceChildren(
        el(
          'p',
          '',
          t(
            'A device used your link and asks to be added. Accept only if it is yours, asking right now: it then gets your rooms and messages.'
          )
        )
      )
      const tile = el('div', 'stage stage--asked')
      tile.append(
        says(),
        el('p', 'stage__line', t('This is what the device says it is. Not yours? Decline.')),
        wordsRow,
        lockLine
      )
      stage.replaceChildren(tile)
      drawnQr = null
      timed('{time} left to answer.')
      accept.disabled = decline.disabled = wordsBox.disabled = locking
      accept.setAttribute('aria-busy', 'false')
      acceptLabel.show(t('Accept'))
      actionsOf(decline, accept)
      say = t('Add this device?')
    } else if (state.state === 'added' && sentWords) {
      const words = sendState()
      const ours = !!words.code && words.code === state.code
      const view =
        (ours && sendViewOf(words, nameOfSend(words), sendFailed())) ||
        (wordsLate
          ? {
              tone: 'no',
              icon: 'alert',
              lines: [
                [t('The words didn’t go to {name}.', { name }), true],
                [t('Send them from Recovery words → Send to another device.'), false]
              ],
              busy: false
            }
          : sendViewOf({ state: 'starting' }, name))
      if (ours && words.state !== 'none') clearTimeout(wordsTimer)
      title.textContent = t('{name} is added.', { name })
      sub.replaceChildren(
        el(
          'p',
          '',
          t(
            'Your 24 words go to it next. It asks there first: open Capy on it and accept. Keep Capy open here until then.'
          )
        )
      )
      stage.replaceChildren(sendTile(view))
      drawnQr = null
      const time = ours ? sendLeft(words) : ''
      foot.textContent = sendStopFailed() || (time ? t('{time} left to answer.', { time }) : '')
      stopWords.disabled = !view.busy
      actionsOf(view.busy ? stopWords : null, closeEnd)
      say = view.lines[0][0]
    } else if (state.state === 'added') {
      title.textContent = t('Add a device')
      sub.replaceChildren(
        el(
          'p',
          '',
          t(
            'Your rooms and messages are going over to it. Keep Capy open here a while; both need to be open at the same time.'
          )
        )
      )
      const tile = ended('ok', 'check', [[t('{name} is added.', { name }), false]])
      tile.insertBefore(
        append(el('div', 'stage__who'), el('span', 'dev-name', name)),
        tile.lastChild
      )
      stage.replaceChildren(tile)
      drawnQr = null
      foot.className = 'dlink__foot dlink__foot--ok'
      foot.textContent = t('Done. This closes by itself.')
      actionsOf(null, closeEnd)
      say = t('{name} is added.', { name })
      closeTimer = setTimeout(() => dialog.open && dialog.close(), CLOSES_AFTER)
    } else if (['declined', 'expired', 'two', 'failed'].includes(state.state)) {
      title.textContent = t('Add a device')
      foot.className = 'dlink__foot dlink__foot--no'
      if (state.state === 'declined') {
        sub.replaceChildren(steps())
        stage.replaceChildren(
          ended('no', 'x', [[t('Nothing of your account went to that device.'), false]])
        )
        foot.textContent = t('Declined. The link doesn’t work any more.')
      } else if (state.state === 'expired') {
        sub.replaceChildren(steps())
        stage.replaceChildren(ended('off', 'clock', [[t('Nobody used it in 10 minutes.'), false]]))
        foot.className = 'dlink__foot'
        foot.textContent = t('Expired. This link doesn’t work any more.')
      } else if (state.state === 'two') {
        sub.replaceChildren(
          el(
            'p',
            '',
            t(
              'A second device used the link while the first was still waiting. Capy refused both, so a copied link can’t slip in beside yours.'
            )
          )
        )
        stage.replaceChildren(
          ended('warn', 'alert', [
            [t('Two devices tried to use this link. Make a new one.'), true],
            [t('Send the new one only to your own device.'), false]
          ])
        )
        foot.textContent = t('Neither device was added.')
      } else {
        sub.replaceChildren(steps())
        stage.replaceChildren(ended('no', 'alert', [[t('Something went wrong. Try again.'), true]]))
        foot.textContent = t('Neither device was added.')
      }
      drawnQr = null
      actionsOf(closeButton, again)
      say = foot.textContent
    } else if (state.state === 'taken') {
      title.textContent = t('Add a device')
      sub.replaceChildren(steps())
      if (state.slow) {
        stage.replaceChildren(
          ended('warn', 'alert', [
            [t('It hasn’t reached this computer yet.'), true],
            [
              t(
                'Keep Capy open on both devices, on a network. If the new device says it can’t reach this one, press Try again there.'
              ),
              false
            ]
          ])
        )
        say = t('It hasn’t reached this computer yet.')
      } else {
        stage.replaceChildren(seek(t('A device took the link and is connecting…')))
        say = t('A device took the link and is connecting…')
      }
      drawnQr = null
      timed('Waiting for the new device · {time} left.')
      linkActions(false)
    } else {
      title.textContent = t('Add a device')
      sub.replaceChildren(steps())
      if (made && drawnQr !== made.link) {
        const code = qrSvg(made)
        code.setAttribute('aria-label', t('QR code of the device link'))
        attempt(() => qrMark(code, made.size), null)
        const card = el('div', 'trust-qr__card')
        card.dir = 'ltr'
        card.append(code)
        stage.replaceChildren(card)
        drawnQr = made.link
      } else if (!made) {
        stage.replaceChildren(el('p', 'trust-qr__wait', t('Drawing the code…')))
        drawnQr = null
      }
      if (made) {
        chip.classList.remove('is-off')
        if (!chip.firstChild || chip.dataset.link !== made.link) {
          chip.replaceChildren(inviteChip(made.link, t('Device link')))
          chip.dataset.link = made.link
        }
        timed(
          'Works once, for {time} more.',
          t('Whoever uses it asks to be added as you: send it only to your own device.') +
            ' ' +
            t('Closing this ends it while nobody has used it.')
        )
      } else {
        foot.replaceChildren()
      }
      linkActions(!!made)
    }
    if (say && say !== status.textContent) status.textContent = say
    const now = phase + (state.slow ? ':slow' : '')
    if (now !== shown) {
      shown = now
      const target =
        phase === 'asked' ? decline : phase === 'live' || phase === 'none' ? copy : null
      if (target && !target.disabled) attempt(() => target.focus(), null)
      else if (phase !== 'busy' || state.slow) {
        attempt(() => actions.lastElementChild?.focus(), null)
      }
    }
  }

  function tick() {
    if (sentWords && state.state === 'added') {
      const time = sendState().code === state.code ? sendLeft() : ''
      if (time && !sendStopFailed()) foot.textContent = t('{time} left to answer.', { time })
      return
    }
    const phase = phaseOf(state.state)
    if (!['live', 'asked', 'busy', 'none'].includes(phase)) return
    const time = foot.querySelector('b')
    if (time) time.textContent = left()
  }

  dialog.addEventListener('close', () => {
    clearInterval(tickTimer)
    clearTimeout(closeTimer)
    clearTimeout(copiedTimer)
    offError()
    offWords()
    clearTimeout(wordsTimer)
    open = null
    if (UNUSED.includes(state.state)) {
      bus.send('device-link-cancel')
      made = null
      state = { ...NONE }
    }
    attempt(() => dialog.remove(), null)
    if (returnFocus && returnFocus.isConnected) attempt(() => returnFocus.focus(), null)
    for (const fn of listeners) attempt(() => fn(state), null)
  })

  document.body.append(dialog)
  try {
    dialog.showModal()
  } catch (err) {
    report(err)
    dialog.remove()
    throw err
  }
  paint()
  tickTimer = setInterval(safely(tick), 1000)
  return { close: () => dialog.close(), paint }
}
