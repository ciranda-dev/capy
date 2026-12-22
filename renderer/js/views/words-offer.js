import * as bus from '../bus.js'
import * as events from '../events.js'
import { t } from '../i18n.js'
import { icon } from '../ui/icons.js'
import { clock } from '../lock.js'
import { getMe, onMe } from '../me.js'
import { attempt, numberOf, report, safely, textOf } from '../safe.js'
import { deviceLabel, isCode } from '../device-label.js'
import { el, append, button } from './settings/ui.js'
import { iconOf, platformName } from './settings/device-facts.js'
import { askLock, lockReasonOf } from './settings/lock.js'
import { sendTile } from './settings/words-send.js'

const HOUR = 60 * 60 * 1000
const ID = /^[0-9a-f]{16}$/
export const OFFER_NONE = { state: 'none', id: '', name: '', platform: '', code: '', expires: 0 }

let offer = { ...OFFER_NONE }
let acceptError = ''
let started = false
let open = null
let closedKey = ''
let hiddenKey = ''

export function offerStateOf(message) {
  const from = message?.from && typeof message.from === 'object' ? message.from : {}
  const platform = textOf(from.platform, 20)
  const code = isCode(from.code) ? from.code : ''
  return {
    state: textOf(message?.state, 20) || 'none',
    id: typeof message?.id === 'string' && ID.test(message.id) ? message.id : '',
    name: deviceLabel({ name: textOf(from.name, 100), platform, code }),
    platform,
    code,
    expires: Math.min(numberOf(message?.expires, 0), Date.now() + HOUR)
  }
}

export function offerKeyOf(now) {
  return now.id || now.name + ':' + now.expires
}

export function shouldAsk(now, me, closed = '') {
  return (
    now.state === 'offered' && !lapsed(now) && me?.words === false && offerKeyOf(now) !== closed
  )
}

export function lapsed(now, at = Date.now()) {
  return now.state === 'offered' && now.expires > 0 && at >= now.expires
}

bus.on('words-offer', (message) => {
  const next = offerStateOf(message)
  if (offerKeyOf(next) !== offerKeyOf(offer) || next.state !== 'offered') acceptError = ''
  offer = next
  changed()
})

bus.on('error', (message) => {
  const request = message?.request
  const text = textOf(message?.message, 300) || 'Something went wrong. Try again.'
  if (request === 'words-offer-accept') {
    acceptError = t(text)
    changed()
  } else if (request === 'words-offer-decline' || request === 'get-words-offer') {
    report(new Error(request + ': ' + text))
  }
})

for (const name of ['worker-reconnecting', 'worker-gave-up']) {
  events.on(name, () => {
    if (offer.state === 'none') return
    offer = { ...offer, state: 'lost' }
    changed()
  })
}

onMe((me) => {
  if (!me) {
    offer = { ...OFFER_NONE }
    attempt(() => open?.close(), null)
    return
  }
  if (started && me.words === false) bus.send('get-words-offer')
})

function changed() {
  if (open) return attempt(() => open.paint(), null)
  // hidden while the words came: how it ended is still told
  const ended = ['taken', 'failed'].includes(offer.state) && offerKeyOf(offer) === hiddenKey
  if (ended) hiddenKey = ''
  if (started && (ended || shouldAsk(offer, getMe(), closedKey))) {
    try {
      open = build()
    } catch (err) {
      report(err)
      open = null
    }
  }
}

export function startWordsOffer() {
  started = true
  if (getMe()?.words === false) bus.send('get-words-offer')
  changed()
}

function build() {
  const dialog = el('dialog', 'set-modal dlink words-offer')
  dialog.setAttribute('aria-labelledby', 'words-offer-title')
  const title = el('h2', 'set-modal__title')
  title.id = 'words-offer-title'
  const sub = el('div', 'dlink__sub')
  const stage = el('div', 'dlink__stage')
  const foot = el('p', 'dlink__foot')
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')
  const actions = el('div', 'actions')
  dialog.append(title, sub, stage, foot, status, actions)

  const decline = button(t('Decline'), 'btn btn--quiet')
  const accept = button('', 'btn btn--primary')
  accept.append(icon('check'), el('span', '', t('Accept')))
  const hide = button(t('Hide'), 'btn btn--quiet')
  const done = button(t('Close'), 'btn')
  const note = el('p', 'input-hint is-invalid')
  note.setAttribute('aria-live', 'polite')
  let locking = false
  let lockNote = ''
  let sent = ''
  let shownKey = offerKeyOf(offer)

  decline.addEventListener(
    'click',
    safely(() => {
      bus.send('words-offer-decline')
      sent = offerKeyOf(offer)
      dialog.close()
    })
  )
  accept.addEventListener(
    'click',
    safely(async () => {
      if (locking || offer.state !== 'offered') return
      const key = offerKeyOf(offer)
      const id = offer.id
      locking = true
      lockNote = acceptError = ''
      paint()
      let reason = 'failed'
      try {
        reason = await askLock({
          touch: t('take your recovery words'),
          pin: t('Enter your PIN to accept'),
          confirm: {
            title: t('Take the 24 words from {name}?', { name: offer.name }),
            body: t('This device can then add devices and show the words.')
          }
        })
      } finally {
        locking = false
      }
      if (!dialog.open) return
      if (
        reason === 'ok' &&
        offer.state === 'offered' &&
        offerKeyOf(offer) === key &&
        !lapsed(offer)
      ) {
        bus.send('words-offer-accept', id ? { id } : {})
        sent = key
      } else if (reason !== 'ok') {
        lockNote = lockReasonOf(reason)
      }
      paint()
    })
  )
  for (const one of [hide, done]) {
    one.addEventListener(
      'click',
      safely(() => dialog.close())
    )
  }
  dialog.addEventListener('cancel', (event) => {
    if (offer.state === 'offered' && !lapsed(offer)) event.preventDefault()
  })

  const ended = (tone, iconName, lines) => sendTile({ tone, icon: iconName, lines })

  function left() {
    return offer.expires ? clock(Math.max(0, offer.expires - Date.now())) : ''
  }

  function askingView(name) {
    title.textContent = t('Take your 24 words here?')
    sub.replaceChildren(
      el('p', '', t('{name} wants to send your 24 words to this device.', { name }))
    )
    const from = el('div', 'dlink__says')
    const copy = el('div')
    append(
      copy,
      el('div', 'dlink__says-label', t('Sent from')),
      el('div', 'dlink__says-name dev-name', name),
      el('div', 'dlink__says-kind', platformName(offer.platform))
    )
    from.append(icon(iconOf(offer.platform)), copy)
    const tile = el('div', 'stage stage--asked')
    note.textContent = acceptError || lockNote
    tile.append(
      from,
      el(
        'p',
        'stage__line',
        t(
          'With them, this device can add devices and show the words. Accept only if you started this on {name} just now.',
          { name }
        )
      ),
      note
    )
    stage.replaceChildren(tile)
    const time = left()
    foot.textContent = time ? t('{time} left to answer.', { time }) : ''
    accept.disabled = decline.disabled = locking || (sent === offerKeyOf(offer) && !acceptError)
    actions.replaceChildren(decline, accept)
  }

  let shown = ''
  function paint() {
    const name = offer.name
    const now = lapsed(offer) ? 'expired' : offer.state
    let say = ''
    let focus = null
    foot.className = 'dlink__foot'
    if (now === 'offered') {
      shownKey = offerKeyOf(offer)
      askingView(name)
      say = acceptError || t('{name} wants to send your 24 words to this device.', { name })
      focus = decline
    } else if (now === 'taking') {
      title.textContent = t('Take your 24 words here?')
      sub.replaceChildren(el('p', '', t('Keep Capy open on both devices until they’re here.')))
      stage.replaceChildren(
        sendTile({
          tone: 'asked',
          seek: true,
          lines: [[t('Taking your 24 words from {name}…', { name }), false]]
        })
      )
      foot.textContent = ''
      actions.replaceChildren(hide)
      say = t('Taking your 24 words from {name}…', { name })
    } else if (now === 'taken') {
      title.textContent = t('Your 24 words')
      sub.replaceChildren()
      stage.replaceChildren(
        ended('ok', 'check', [[t('This device keeps your 24 words now.'), true]])
      )
      foot.textContent = ''
      actions.replaceChildren(done)
      say = t('This device keeps your 24 words now.')
    } else if (now === 'none') {
      dialog.close()
      return
    } else {
      const lines =
        now === 'declined'
          ? ['x', 'no', t('Declined. Nothing came to this device.')]
          : now === 'expired'
            ? ['clock', 'off', t('The offer expired. Nothing came to this device.')]
            : now === 'cancelled'
              ? ['x', 'off', t('{name} stopped sending the words.', { name })]
              : now === 'lost'
                ? ['alert', 'no', t('Capy lost its connection, so nothing came to this device.')]
                : [
                    'alert',
                    'no',
                    t('Something went wrong. The words didn’t come. Send them again from {name}.', {
                      name
                    })
                  ]
      title.textContent = t('Your 24 words')
      sub.replaceChildren()
      stage.replaceChildren(ended(lines[1], lines[0], [[acceptError || lines[2], true]]))
      foot.textContent = ''
      actions.replaceChildren(done)
      say = acceptError || lines[2]
    }
    if (say && say !== status.textContent) status.textContent = say
    if (now !== shown) {
      shown = now
      attempt(() => (focus || actions.lastElementChild)?.focus(), null)
    }
  }

  const tick = setInterval(
    safely(() => {
      if (offer.state !== 'offered') return
      if (lapsed(offer)) return paint()
      const time = left()
      if (time) foot.textContent = t('{time} left to answer.', { time })
    }),
    1000
  )
  dialog.addEventListener('close', () => {
    clearInterval(tick)
    // an offer still open when the dialog goes (a second Escape) is declined, not left waiting
    const unanswered = offer.state === 'offered' && !lapsed(offer) && sent !== offerKeyOf(offer)
    if (offer.state === 'failed' || unanswered) {
      bus.send('words-offer-decline')
    }
    if (offer.state === 'taking') hiddenKey = shownKey
    if (offer.state !== 'lost') closedKey = shownKey
    acceptError = ''
    open = null
    attempt(() => dialog.remove(), null)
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
