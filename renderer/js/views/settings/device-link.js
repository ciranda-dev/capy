// Add a device, on the device that keeps the 24 words: a dialog of one size in every state. The worker makes the link
// (workers/lib/link.js): a QR code and capy://device/…, which works once, for 10 minutes. Copy and Share side by side
// (Share where the system has a share sheet, macOS; Copy alone elsewhere), and no Cancel link: closing the dialog (X,
// Escape, a click outside) ends a link nobody used yet, so an unused link never stays open; one a device took runs its
// course. When a device uses it, the dialog asks "Add this device?" with the type and platform the device gave of itself
// (never a name; its code comes once it's added, from its writer), Decline first; Accept sends it the account. Each step
// says itself as the worker's link takes it (connecting, Accept, waiting for the new device, adding it, added), and a
// wait on the new device that lasts (the worker's `slow`) says what to try. No lock is asked first: the open, unlocked
// app is enough (the maintainer's call). If the dialog is closed when a device asks, the room list shows the same
// question as a card (views/chat/ask-cards.js), never both. Also the link's state for that card: linkState(),
// onLinkState(fn), answer(accept)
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

const CLOSES_AFTER = 3000 // ms the dialog says "added" before it goes by itself
const HOUR = 60 * 60 * 1000
const NONE = { state: 'none', expires: 0, name: '', platform: '', code: '', slow: false }
// The states of a link nobody used yet (a new link's 'cancelled' is the one before it): closing
// the dialog ends it
const UNUSED = ['none', 'open', 'cancelled']

let made = null // the link this device shows: { link, expires, size, rows }
let state = { ...NONE }
let open = null // the dialog on screen: { close(), paint() }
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
    slow: message?.slow === true // the new device hasn't come for a while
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

// The person's answer, from the dialog or the room list's card
export function answer(accept) {
  bus.send('device-link-answer', { accept: accept === true })
}

// What the device that used the link is: its type, from the platform it says ("iPhone"), then,
// once it's added, its label with its code ("iPhone · 9kq2xa"), as the list will show it
export function askerOf(state) {
  return state.code
    ? deviceLabel({ platform: state.platform, code: state.code })
    : typeName(state.platform)
}

// Its platform's name under its type, when that says more than the type ("iOS" under "iPhone",
// nothing under "Windows")
export function askerKindOf(state) {
  const kind = platformName(state.platform)
  return kind === typeName(state.platform) ? '' : kind
}

// Share, where the system has a share sheet (macOS, electron/shell.js); elsewhere Copy alone
function canShare() {
  return window.bridge?.platform === 'darwin' && typeof window.bridge?.shareLink === 'function'
}

// Asks the worker where the link stands (a window that opened again while one lives)
export function askLinkState() {
  bus.send('get-device-link')
}

// Opens the dialog: on the link that lives, or a new one (fresh, or when none lives)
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
  foot.setAttribute('aria-live', 'off') // read once on open; the minutes aren't announced
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')
  // The standard's footer: end-aligned, the way out first, the one that commits last
  const actions = el('div', 'actions')
  dialog.append(close, title, sub, stage, chip, foot, status, actions)

  // The buttons, made once: each keeps the width of its longest label
  const copyLabel = fitLabel([t('Copy link'), t('Copied'), t("Couldn't copy")])
  // Copy link: the QR dialog's own button, its link turning into a check with "Copied" (it stays the
  // primary, trust.css)
  const copy = button('', 'btn btn--primary trust-qr__copy')
  const linkIcons = el('span', 'trust-qr__icons')
  linkIcons.setAttribute('aria-hidden', 'true')
  linkIcons.append(icon('link'), icon('check'))
  copy.append(linkIcons, copyLabel.element)
  copy.setAttribute('aria-live', 'polite')
  // Share beside Copy link, the same size: the system's sheet, where the person picks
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
      copy.classList.toggle('is-copied', ok) // the link turns into the check; the button stays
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
      // the sheet opens under the button (a keyboard's Enter has no pointer there)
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
    safely(() => {
      accept.disabled = decline.disabled = true
      answer(true)
    })
  )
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
  // The worker can't make the link (this device doesn't keep the words, or still waits)
  let failed = ''
  const offError = bus.on('error', (message) => {
    if (message?.request !== 'device-link-start' && message?.request !== 'device-link-answer') {
      return
    }
    failed = t(textOf(message.message, 300) || 'Something went wrong. Try again.')
    accept.disabled = decline.disabled = false
    attempt(paint, null)
  })

  let drawnQr = null // the link whose code is in the stage, so a tick doesn't draw it again
  let shown = '' // the phase drawn, so the focus moves only when it changes
  let closeTimer = null
  let tickTimer = null

  function left() {
    const expires = state.expires || made?.expires || 0
    return clock(Math.max(0, expires - Date.now()))
  }

  // "Works once, for 9:41 more. …": the time in its own <b>, left to right in every language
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

  // Copy link and Share, side by side and the same size (Copy alone where there's no sheet)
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
      // Accepted, each step as the worker takes it: the new device answers with its writer
      // ('accepting'), then this one adds it ('adding'); a new device that doesn't answer says so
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
        // the answer's buttons stay where they were, off, so nothing moves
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
        el('p', 'stage__line', t('This is what the device says it is. Not yours? Decline.'))
      )
      stage.replaceChildren(tile)
      drawnQr = null
      timed('{time} left to answer.')
      accept.disabled = decline.disabled = false
      accept.setAttribute('aria-busy', 'false')
      acceptLabel.show(t('Accept'))
      actionsOf(decline, accept)
      say = t('Add this device?')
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
        // It found this device a while ago and hasn't reached it: what to try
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
      // The link (or the moment before it comes): the code, its two ends, the countdown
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
    // The focus follows what there is to do now: Copy link, Decline, Make a new link, Close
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
    open = null
    // Leaving ends a link nobody used yet (the worker's Cancel: a device that asks with it
    // later hears so); the next Add a device makes a new one
    if (UNUSED.includes(state.state)) {
      bus.send('device-link-cancel')
      made = null
      state = { ...NONE }
    }
    attempt(() => dialog.remove(), null)
    if (returnFocus && returnFocus.isConnected) attempt(() => returnFocus.focus(), null)
    // a device that asks now shows in the room list instead (ask-cards.js)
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
