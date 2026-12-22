import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { clock } from '../../lock.js'
import { getMe, onMe } from '../../me.js'
import { attempt, numberOf, report, safely, textOf } from '../../safe.js'
import { deviceLabel, isCode } from '../../device-label.js'
import { el, append, button } from './ui.js'
import { askLock, lockReasonOf } from './lock.js'
import { sendTile } from './words-send.js'

const HOUR = 60 * 60 * 1000
const START_FOR = 15000
const REASONS = ['account', 'watch', 'network']
const WATCH_NONE = {
  state: 'none',
  expires: 0,
  slow: false,
  name: '',
  platform: '',
  code: '',
  added: 0,
  reason: ''
}

let state = { ...WATCH_NONE }
let open = null

const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0)

export function watchStateOf(message) {
  const reason = textOf(message?.reason, 20)
  return {
    state: textOf(message?.state, 20) || 'none',
    expires: Math.min(numberOf(message?.expires, 0), Date.now() + HOUR),
    slow: message?.slow === true,
    name: textOf(message?.name, 100),
    platform: textOf(message?.platform, 20),
    code: isCode(message?.code) ? message.code : '',
    added: count(message?.added),
    reason: REASONS.includes(reason) ? reason : ''
  }
}

export function watchPhaseOf(state) {
  if (state === 'connecting') return 'waiting'
  if (state === 'asking') return 'asked'
  if (state === 'accepting' || state === 'adding') return 'busy'
  if (state === 'added') return 'done'
  if (state === 'declined') return 'declined'
  if (state === 'cancelled' || state === 'none' || !state) return 'idle'
  return 'failed'
}

export function nameplateOf(text) {
  return String(text ?? '')
    .replace(/[^0-9]/g, '')
    .slice(0, 4)
}

export function secretOf(text) {
  return String(text ?? '')
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 6)
}

// the watch shows "4821 · QK7M3X", and a person may paste it whole into either field
export function splitCode(text) {
  const found = /^\s*(\d{4})[\s·•.:-]*([a-z0-9]{6})\s*$/i.exec(String(text ?? ''))
  return found ? { nameplate: found[1], secret: found[2].toUpperCase() } : null
}

export function watchNameOf(now) {
  return now.code
    ? deviceLabel({ platform: now.platform || 'watchos', code: now.code })
    : t('Your watch')
}

export function watchFailureOf(now) {
  if (now.state === 'wrong' || now.state === 'nocode') {
    return [
      t('The watch didn’t take the code.'),
      t('Check the four digits and six letters it shows, and type them again.')
    ]
  }
  if (now.state === 'expired') {
    return [
      t('The code expired before the watch answered.'),
      t('Open Capy on the watch for a new code.')
    ]
  }
  if (now.reason === 'network') {
    return [t('The connection to the watch dropped.'), t('Keep both on a network and try again.')]
  }
  if (now.reason === 'account') {
    return [t('Your account couldn’t add the watch.'), t('Try again in a moment.')]
  }
  return [t('The watch stopped before it was added.'), t('Open Capy on the watch and try again.')]
}

bus.on('watch-link-state', (message) => {
  state = watchStateOf(message)
  attempt(() => open?.changed(), null)
})

onMe((me) => {
  if (me) return
  state = { ...WATCH_NONE }
  attempt(() => open?.close(), null)
})

function watchQuestion() {
  return {
    title: t('Add this watch?'),
    body: t('It gets your rooms and reads and writes in them as you. Add only your own watch.')
  }
}

export function openWatchLink() {
  if (getMe()?.words !== true || open) return
  try {
    open = build()
  } catch (err) {
    report(err)
    open = null
  }
}

function build() {
  const returnFocus = attempt(() => document.activeElement, null)
  const dialog = el('dialog', 'set-modal dlink watch-link')
  dialog.setAttribute('aria-labelledby', 'watch-link-title')
  const close = el('button', 'btn btn--icon btn--quiet set-modal__close')
  close.type = 'button'
  close.setAttribute('aria-label', t('Close'))
  close.title = t('Close')
  close.append(icon('x'))
  const title = el('h2', 'set-modal__title')
  title.id = 'watch-link-title'
  const sub = el('div', 'dlink__sub')
  const stage = el('div', 'dlink__stage')
  const foot = el('p', 'dlink__foot')
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')
  const actions = el('div', 'actions')
  dialog.append(close, title, sub, stage, foot, status, actions)

  const form = el('form', 'watch-code')
  form.noValidate = true
  const digits = field('watch-code-digits', t('Four digits'), '4821')
  digits.input.inputMode = 'numeric'
  const letters = field('watch-code-letters', t('Six letters and digits'), 'QK7M3X')
  const dot = el('span', 'watch-code__dot', '·')
  dot.setAttribute('aria-hidden', 'true')
  const hint = el('p', 'input-hint watch-code__hint')
  hint.id = 'watch-code-hint'
  hint.setAttribute('aria-live', 'polite')
  const boxes = el('div', 'watch-code__boxes')
  boxes.dir = 'ltr'
  boxes.append(digits.label, dot, letters.label)
  form.append(boxes, hint)

  const cancel = button(t('Cancel'), 'btn btn--quiet')
  const add = button(t('Add watch'), 'btn btn--primary')
  const stop = button(t('Cancel'), 'btn btn--quiet')
  const decline = button(t('Decline'), 'btn btn--quiet')
  const accept = button('', 'btn btn--primary')
  accept.append(icon('check'), el('span', '', t('Accept')))
  const closeEnd = button(t('Close'), 'btn')
  const again = button(t('Try again'), 'btn btn--primary')

  let typing = !['waiting', 'asked', 'busy'].includes(watchPhaseOf(state.state))
  let starting = false
  let locking = false
  let error = ''
  let actionError = ''
  let startTimer = null
  let shown = ''
  const note = el('p', 'input-hint is-invalid')
  note.setAttribute('aria-live', 'polite')

  function field(id, text, placeholder) {
    const label = el('label', 'watch-code__field')
    label.htmlFor = id
    const box = el('span', 'input input--lg')
    const input = el('input', 'input__control input--mono')
    input.id = id
    input.type = 'text'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.autocapitalize = 'characters'
    input.setAttribute('autocorrect', 'off')
    input.placeholder = placeholder
    input.setAttribute('aria-describedby', 'watch-code-hint')
    box.append(input)
    label.append(el('span', 'input-label', text), box)
    return { label, input }
  }

  function typed(input, clean) {
    const whole = splitCode(input.value)
    if (whole) {
      digits.input.value = whole.nameplate
      letters.input.value = whole.secret
    } else {
      input.value = clean(input.value)
    }
    error = ''
    paintForm()
    if (whole) attempt(() => add.focus(), null)
    else if (input === digits.input && input.value.length === 4 && !letters.input.value) {
      attempt(() => letters.input.focus(), null)
    }
  }
  digits.input.addEventListener(
    'input',
    safely(() => typed(digits.input, nameplateOf))
  )
  letters.input.addEventListener(
    'input',
    safely(() => typed(letters.input, secretOf))
  )

  function ready() {
    return digits.input.value.length === 4 && letters.input.value.length === 6
  }

  async function start() {
    if (!ready() || starting || locking) return
    const code = { nameplate: digits.input.value, secret: letters.input.value }
    locking = true
    error = ''
    paintForm()
    let reason = 'failed'
    try {
      reason = await askLock({
        touch: t('add a watch'),
        pin: t(
          'Enter your PIN to add a watch. Adding one is as strong as showing your 24 words, so the lock asks first.'
        ),
        confirm: watchQuestion()
      })
    } finally {
      locking = false
    }
    if (!dialog.open) return
    if (reason !== 'ok') error = lockReasonOf(reason)
    const same = digits.input.value === code.nameplate && letters.input.value === code.secret
    if (reason !== 'ok' || !same) return paintForm()
    starting = true
    typing = false
    bus.send('watch-link-start', code)
    clearTimeout(startTimer)
    startTimer = setTimeout(
      safely(() => {
        if (!starting || !dialog.open) return
        starting = false
        typing = true
        error = t('Capy didn’t answer. Try again.')
        bus.send('get-watch-link')
        paint()
      }),
      START_FOR
    )
    paint()
  }

  // two inputs and no submit button: a form submits on Enter only with one of them
  form.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key !== 'Enter' || event.isComposing) return
      event.preventDefault()
      return start()
    })
  )
  add.addEventListener('click', safely(start))
  accept.addEventListener(
    'click',
    safely(async () => {
      if (locking) return
      locking = true
      actionError = ''
      accept.disabled = decline.disabled = true
      let reason = 'failed'
      try {
        reason = await askLock({
          touch: t('add a watch'),
          pin: t('Enter your PIN to accept'),
          confirm: watchQuestion()
        })
      } finally {
        locking = false
      }
      if (!dialog.open) return
      if (reason === 'ok' && state.state === 'asking') {
        bus.send('watch-link-accept')
        return
      }
      actionError = lockReasonOf(reason)
      paint()
    })
  )
  decline.addEventListener(
    'click',
    safely(() => {
      accept.disabled = decline.disabled = true
      bus.send('watch-link-decline')
    })
  )
  stop.addEventListener(
    'click',
    safely(() => {
      stop.disabled = true
      bus.send('watch-link-cancel')
    })
  )
  again.addEventListener(
    'click',
    safely(() => {
      typing = true
      error = ''
      digits.input.value = letters.input.value = ''
      paint()
      attempt(() => digits.input.focus(), null)
    })
  )
  for (const one of [close, cancel, closeEnd]) {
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
  const offError = bus.on('error', (message) => {
    const request = message?.request
    const text = t(textOf(message?.message, 300) || 'Something went wrong. Try again.')
    if (request === 'watch-link-start') {
      clearTimeout(startTimer)
      error = text
      starting = false
      typing = true
    } else if (['watch-link-accept', 'watch-link-decline', 'watch-link-cancel'].includes(request)) {
      actionError = text
    } else {
      return
    }
    attempt(paint, null)
  })

  const seek = (line) => sendTile({ tone: 'asked', seek: true, lines: [[line, false]] })
  const ended = (tone, iconName, lines) => sendTile({ tone, icon: iconName, lines })

  let timedText = null
  function timed(text) {
    timedText = text
    foot.textContent = state.expires ? text(clock(Math.max(0, state.expires - Date.now()))) : ''
  }

  function paintForm() {
    add.disabled = !ready() || locking
    hint.textContent = error
    hint.className = 'input-hint watch-code__hint' + (error ? ' is-invalid' : '')
  }

  function paint() {
    const phase = watchPhaseOf(state.state)
    const name = watchNameOf(state)
    foot.className = 'dlink__foot'
    timedText = null
    note.textContent = actionError
    let say = ''
    let focus = null
    if (typing) {
      title.textContent = t('Add an Apple Watch')
      sub.replaceChildren(
        el(
          'p',
          '',
          t(
            'On the watch, open Capy: it shows four digits and six letters. Type them here. The watch then gets your rooms and reads and writes in them as you.'
          )
        )
      )
      if (stage.firstChild !== form) stage.replaceChildren(form)
      foot.textContent = ''
      paintForm()
      actions.replaceChildren(cancel, add)
      say = error || t('Add an Apple Watch')
      focus = digits.input.value ? null : digits.input
    } else if (starting || phase === 'waiting') {
      title.textContent = t('Add an Apple Watch')
      sub.replaceChildren(
        el('p', '', t('Keep Capy open on the watch, with the code on its screen.'))
      )
      if (state.slow && !starting) {
        stage.replaceChildren(
          ended('warn', 'alert', [
            [t('Your watch hasn’t answered yet.'), true],
            [t('Keep it near, on a network, and check the code it shows.'), false]
          ])
        )
        say = t('Your watch hasn’t answered yet.')
      } else {
        stage.replaceChildren(seek(t('Looking for your watch…')))
        say = t('Looking for your watch…')
      }
      if (starting) foot.textContent = ''
      else timed((time) => t('The code works for {time} more.', { time }))
      stage.firstChild?.append(note)
      stop.disabled = false
      actions.replaceChildren(stop)
    } else if (phase === 'asked') {
      title.textContent = t('Add this watch?')
      sub.replaceChildren(
        el(
          'p',
          '',
          t(
            'Your watch reached this computer. Add it only if it is your own watch, asking right now: it reads and writes in your rooms as you.'
          )
        )
      )
      const box = el('div', 'dlink__says')
      const copy = el('div')
      append(
        copy,
        el('div', 'dlink__says-label', t('Says it is')),
        el('div', 'dlink__says-name dev-name', name),
        el('div', 'dlink__says-kind', 'watchOS')
      )
      box.append(icon('watch'), copy)
      const tile = el('div', 'stage stage--asked')
      tile.append(box, note)
      stage.replaceChildren(tile)
      timed((time) => t('{time} left to answer.', { time }))
      accept.disabled = decline.disabled = locking
      actions.replaceChildren(decline, accept)
      say = t('Add this watch?')
      focus = decline
    } else if (phase === 'busy') {
      title.textContent = t('Adding {name}', { name })
      sub.replaceChildren(
        el('p', '', t('You accepted it. Keep Capy open on the watch and here until it’s added.'))
      )
      const line =
        state.state === 'adding'
          ? t('Adding the watch to your rooms…')
          : t('Sending your rooms to the watch…')
      stage.replaceChildren(seek(line))
      foot.textContent = ''
      actions.replaceChildren(closeEnd)
      say = line
    } else if (phase === 'done') {
      title.textContent = t('Add an Apple Watch')
      sub.replaceChildren()
      stage.replaceChildren(
        ended('ok', 'check', [
          [t('{name} is added.', { name }), true],
          [t('Your watch is linked. Rooms on it: {count}', { count: state.added }), false]
        ])
      )
      foot.textContent = ''
      actions.replaceChildren(closeEnd)
      say = t('{name} is added.', { name })
    } else if (phase === 'declined') {
      title.textContent = t('Add an Apple Watch')
      sub.replaceChildren()
      stage.replaceChildren(
        ended('no', 'x', [[t('Declined. Nothing of your account went to the watch.'), true]])
      )
      foot.textContent = ''
      actions.replaceChildren(closeEnd, again)
      say = t('Declined. Nothing of your account went to the watch.')
    } else {
      const [first, second] = watchFailureOf(state)
      const expired = state.state === 'expired'
      title.textContent = t('Add an Apple Watch')
      sub.replaceChildren()
      stage.replaceChildren(
        ended(expired ? 'off' : 'no', expired ? 'clock' : 'alert', [
          [first, true],
          [second, false]
        ])
      )
      foot.textContent = ''
      actions.replaceChildren(closeEnd, again)
      say = first
    }
    if (say && say !== status.textContent) status.textContent = say
    const now = (typing ? 'typing' : phase) + (state.slow ? ':slow' : '')
    if (now !== shown) {
      shown = now
      attempt(() => (focus || actions.lastElementChild)?.focus(), null)
    }
  }

  function changed() {
    const phase = watchPhaseOf(state.state)
    actionError = ''
    if (starting && state.state !== 'none') {
      starting = false
      clearTimeout(startTimer)
    }
    if (['waiting', 'asked', 'busy'].includes(phase)) typing = false
    if (phase === 'idle' && !starting) typing = true
    paint()
  }

  const tick = setInterval(
    safely(() => {
      if (timedText) timed(timedText)
    }),
    1000
  )

  dialog.addEventListener('close', () => {
    clearInterval(tick)
    clearTimeout(startTimer)
    offError()
    open = null
    if (starting || state.state === 'connecting' || state.state === 'asking') {
      bus.send('watch-link-cancel')
    }
    attempt(() => dialog.remove(), null)
    if (returnFocus && returnFocus.isConnected) attempt(() => returnFocus.focus(), null)
  })

  document.body.append(dialog)
  try {
    dialog.showModal()
  } catch (err) {
    clearInterval(tick)
    offError()
    dialog.remove()
    throw err
  }
  paint()
  bus.send('get-watch-link')
  return { close: () => dialog.close(), changed }
}
