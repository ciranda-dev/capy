// The lock screen: when Capy opens with Lock Capy on, it covers the
// window before anything of the rooms shows. Touch ID first, everywhere a lock asks (the
// maintainer's rule): on a Mac that can, the system's Touch ID sheet opens by itself at once and
// nothing in the window takes the focus from it; the six PIN cells show only after "Use PIN
// instead" (when a PIN is set) or where Touch ID isn't there. A failed or cancelled finger never
// touches the PIN's tries (electron/pin.js counts PIN checks only). The PIN goes to the main
// process (bridge.pinVerify), which counts the tries, keeps the wait across restarts and opens
// its own lock; this page only draws what main answers.
// "Forgot your PIN?" needs proof, never an erase: another device of the account approves
// (the worker writes the ask, your other devices show "Reset the PIN on …?"), or the 24 words are
// typed and checked in the worker, never kept. Main forgets the PIN only on the worker's word
// (electron/lockstate.js) and tells this page ('pin-reset'); then "Choose a new PIN", with Skip.
// waitText and triesText are shared with Settings' dialogs and the recovery words' gate
import * as bus from '../bus.js'
import * as events from '../events.js'
import { t, phrase } from '../i18n.js'
import { clock } from '../lock.js'
import { icon } from '../ui/icons.js'
import { pinInput } from '../ui/pin-input.js'
import { fitLabel } from '../ui/fit.js'
import { attempt, report } from '../safe.js'
import { deviceLabel, labelPartsOf } from '../device-label.js'
import { wordInput } from './onboarding/fields.js'
import { splitWords } from './onboarding/words.js'

const bridge = window.bridge
const WORDS = 24

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function button(text, className) {
  const element = el('button', className, text)
  element.type = 'button'
  return element
}

// "30 seconds", "8 minutes": the time left, in whole seconds under a minute
export function waitTime(ms) {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  if (seconds < 60) {
    return seconds === 1 ? t('1 second') : t('{count} seconds', { count: seconds })
  }
  const minutes = Math.ceil(seconds / 60)
  return minutes === 1 ? t('1 minute') : t('{count} minutes', { count: minutes })
}

export function triesText(left) {
  return left === 1
    ? t('That’s not the PIN. 1 try left.')
    : t('That’s not the PIN. {count} tries left.', { count: left })
}

// What a PIN field says for main's answer, and a countdown while a wait runs: the field dims
// and takes nothing, and wakes when the wait is over. Returns a stop function
export function showAnswer(pin, answer, { wrong = null, onWake = null } = {}) {
  if (answer?.broken) {
    pin.setState('off')
    pin.say(
      t('The PIN can’t be checked on this computer. “Forgot your PIN?” gets you back in.'),
      'wrong'
    )
    return () => {}
  }
  if (answer?.waitMs > 0) {
    const until = Date.now() + answer.waitMs
    pin.setState('off')
    let first = true
    const tick = () => {
      const left = until - Date.now()
      // a screen reader hears the wait when it starts, at 30 and 10 seconds and when it ends,
      // not every second
      const seconds = Math.ceil(left / 1000)
      pin.line.setAttribute(
        'aria-live',
        first || seconds <= 0 || seconds === 30 || seconds === 10 ? 'polite' : 'off'
      )
      first = false
      if (left <= 0) {
        clearInterval(timer)
        pin.setState('')
        pin.say('')
        pin.focus()
        if (onWake) onWake()
        return
      }
      pin.say(t('Try again in {time}'), 'wait', waitTime(left))
    }
    const timer = setInterval(tick, 1000)
    tick()
    return () => clearInterval(timer)
  }
  if (!answer || answer.failed) {
    // main couldn't check it (a disk that refused the write): nothing was opened
    pin.setState('wrong')
    pin.say(t('Capy couldn’t check the PIN. Try again.'), 'wrong')
    pin.focus()
    return () => {}
  }
  if (answer.ok === false) {
    pin.setState('wrong')
    pin.say(wrong ?? triesText(answer.left), 'wrong')
    pin.focus()
  }
  return () => {}
}

// Which way in the lock screen starts with (pure): Touch ID wherever it answers, else the PIN
export function firstWay({ touch = false, pin = false } = {}) {
  if (touch) return 'touch'
  return pin ? 'pin' : 'none'
}

// Resolves 'open' once Touch ID or the PIN opened Capy, or 'reset' once another device of yours
// approved a reset or the 24 words checked out (main forgot the PIN and opened its lock). touch:
// Touch ID answers on this computer; pin: a PIN is set (main keeps it)
export function lockScreen({ touch = false, pin: hasPin = true } = {}) {
  return new Promise((resolve) => {
    const root = el('div', 'lock')
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-modal', 'true')
    root.setAttribute('aria-labelledby', 'lock-title')
    const card = el('div', 'lock__card')
    const scene = el('div', 'lock__scene')
    const logo = el('img', 'lock__logo')
    logo.src = '../brand/capy-logo-gradient.svg'
    logo.alt = ''
    scene.setAttribute('aria-hidden', 'true')
    scene.append(logo, el('span', 'lock__pool'))
    const title = el('h1', 'lock__title', t('Capy is locked'))
    title.id = 'lock-title'
    title.tabIndex = -1
    const sub = el('p', 'lock__sub')
    let stop = () => {}
    let done = false
    // The way in: the PIN's six cells or the finger's box, one 56 px box (nothing moves when one
    // takes the other's place), and the PIN's line under it, reserved in both
    const way = el('div', 'lock__way')
    const pin = pinInput({ onComplete: (value) => check(value) })
    const finger = el('div', 'lock__finger')
    finger.setAttribute('role', 'status')
    const fingerText = el('span', '')
    finger.append(icon('fingerprint'), fingerText)
    const fingerLine = el('p', 'pin__line')
    const fingerWay = el('div', 'pin')
    fingerWay.append(el('div', 'lock__way-box'), fingerLine)
    fingerWay.firstChild.append(finger)
    // The other ways in: two buttons' room reserved (92 px)
    const alt = el('div', 'lock__alt')
    // (the standard's: the secondary, and the quiet ways out)
    const again = button('', 'btn')
    const againLabel = fitLabel([t('Try Touch ID again')])
    again.append(icon('fingerprint'), againLabel.element)
    again.addEventListener('click', () => askTouch())
    const usePin = button('', 'btn btn--quiet')
    usePin.append(fitLabel([t('Use PIN instead')]).element)
    usePin.addEventListener('click', () => showPin())
    const forgot = button(t('Forgot your PIN?'), 'btn btn--quiet')
    forgot.addEventListener('click', () => askForgot())
    const spacer = () => el('span', 'lock__spacer')

    card.append(scene, title, sub, way, alt)
    root.append(
      card,
      el(
        'p',
        'lock__footer',
        phrase(() => 'Capy · ' + t('Beta'))
      )
    )
    document.body.append(root)

    // A reset another device approved, or the words checked: main forgot the PIN and opened
    const offReset = events.on('pin-reset', ({ why } = {}) => {
      if (why === 'proof') finish('reset')
    })

    const start = firstWay({ touch, pin: hasPin })
    if (start === 'touch') askTouch()
    else showPin()

    // Touch ID: the system's sheet opens at once, and nothing here holds the focus meanwhile
    async function askTouch() {
      if (done) return
      stop()
      sub.textContent = t('Touch ID to open')
      way.replaceChildren(fingerWay)
      finger.className = 'lock__finger lock__finger--asking'
      fingerText.textContent = t('Touch ID is asking…')
      fingerLine.textContent = t('The system’s sheet is open. Put your finger on the sensor.')
      alt.replaceChildren(spacer(), spacer())
      if (document.activeElement && root.contains(document.activeElement)) {
        document.activeElement.blur()
      }
      const ok = await bridge.promptTouchID(t('unlock Capy')).catch(() => false)
      if (done) return
      if (ok) return finish('open')
      finger.className = 'lock__finger lock__finger--failed'
      fingerText.textContent = t('Touch ID didn’t open Capy')
      fingerLine.textContent = t('Cancelled or not recognised. The PIN’s tries aren’t touched.')
      alt.replaceChildren(again, hasPin ? usePin : spacer())
      again.focus()
    }

    // The PIN: the six cells take the box, the line is the PIN's own
    function showPin() {
      if (done) return
      sub.textContent = t('Enter your PIN')
      way.replaceChildren(pin.element)
      alt.replaceChildren(spacer(), hasPin ? forgot : spacer())
      pin.focus()
      // A wait (or a record that can't be read) is there from the start
      bridge
        .pinStatus()
        .then((status) => {
          if (done || !status) return
          stop()
          if (status.broken) stop = showAnswer(pin, { ok: false, broken: true })
          else if (status.waitMs > 0) stop = showAnswer(pin, { ok: false, ...status })
        })
        .catch(report)
    }

    async function check(value) {
      if (done) return
      pin.input.readOnly = true
      const answer = await bridge.pinVerify(value).catch(() => null)
      pin.input.readOnly = false
      if (answer?.ok === true) return finish('open')
      stop()
      stop = showAnswer(pin, answer)
    }

    async function askForgot() {
      const how = await resetDialog()
      if (how === 'reset') finish('reset')
      else if (!done) pin.focus()
    }

    function finish(how) {
      if (done) return
      done = true
      stop()
      attempt(() => offReset(), null)
      root.remove()
      resolve(how)
    }
  })
}

// Reset your PIN: the two proofs, then the wait or the words. Resolves 'reset' once main
// forgot the PIN (on the worker's word), or null when the person went back to the lock
export function resetDialog() {
  return new Promise((resolve) => {
    const dialog = el('dialog', 'set-modal pin-dialog reset-dialog')
    dialog.setAttribute('aria-labelledby', 'reset-title')
    dialog.setAttribute('aria-modal', 'true')
    const heading = el('h2', 'set-modal__title', t('Reset your PIN'))
    heading.id = 'reset-title'
    heading.tabIndex = -1
    const honest = el(
      'p',
      'set-modal__sub',
      t(
        'The PIN only locks this computer’s copy of Capy; it doesn’t encrypt the files on the disk. To reset it, prove it’s you:'
      )
    )
    const body = el('div', 'reset-dialog__body')
    // The standard's footer (SYSTEM.md): the way out first, the one that commits last, a
    // third action at the far start (the words' Paste, as the first run's restore card has it)
    const back = button(t('Back'), 'btn btn--quiet')
    const actions = el('div', 'actions')
    const footer = (aside = null, ...end) => {
      const start = el('span', 'actions__start')
      if (aside) start.append(aside)
      actions.replaceChildren(...(aside ? [start] : []), back, ...end)
    }
    footer()
    dialog.append(heading, honest, body, actions)

    let answer = null
    let stopWait = () => {}
    let stage = 'pick'
    const offReset = events.on('pin-reset', ({ why } = {}) => {
      if (why !== 'proof') return
      answer = 'reset'
      dialog.close()
    })

    back.addEventListener('click', () => {
      if (stage === 'pick') return dialog.close()
      pick()
    })

    function choice(iconName, title, line, usual = false) {
      const row = button('', 'ob-choice-row' + (usual ? ' ob-choice-row--usual' : ''))
      const tile = el('span', 'ob-row__icon ob-row__icon--' + (usual ? 'accent' : 'quiet'))
      tile.append(icon(iconName))
      const copy = el('span', 'ob-row__copy')
      copy.append(el('strong', '', title), el('span', '', line))
      const chevron = icon('chevronRight')
      chevron.classList.add('ob-choice-row__chev', 'icon--dir')
      row.append(tile, copy, chevron)
      return row
    }

    function note(iconName, text) {
      const why = el('p', 'pin-why')
      why.append(icon(iconName), el('span', '', text))
      return why
    }

    function pick() {
      stopWait()
      stage = 'pick'
      bus.send('pin-reset-stop')
      const ways = el('div', 'reset-ways')
      const approve = choice(
        'devices',
        t('Approve on another device'),
        t('Capy on any of your devices asks to reset the PIN here. You accept there.'),
        true
      )
      const words = choice(
        'key',
        t('Type your 24 words'),
        t('Checked here, never kept. On a linked device too.')
      )
      approve.addEventListener('click', () => waitForApproval())
      words.addEventListener('click', () => typeWords())
      ways.append(approve, words)
      body.replaceChildren(
        ways,
        note(
          'lock',
          t(
            'Without another of your devices or your 24 words, this PIN can’t be reset here. No erase is offered from the lock screen.'
          )
        )
      )
      footer()
      approve.focus()
    }

    // Approve on another device: the ask goes to the account; your other devices answer
    async function waitForApproval() {
      stage = 'approve'
      const stage_ = el('div', 'stage stage--asked')
      stage_.setAttribute('role', 'status')
      const seek = el('div', 'ob-seek')
      seek.setAttribute('aria-hidden', 'true')
      seek.append(
        el('span', 'ob-seek__ring'),
        el('span', 'ob-seek__ring ob-seek__ring--late'),
        el('span', 'ob-seek__dot')
      )
      const lead = el(
        'p',
        'stage__line stage__line--strong',
        t('Waiting for one of your devices. Accept there.')
      )
      const line = el('p', 'stage__line', '')
      stage_.append(seek, lead, line)
      body.replaceChildren(
        stage_,
        note(
          'shield',
          t(
            'Only another of your devices can answer, and only from Capy 1.0.12 or later. Nothing else about this computer is sent.'
          )
        )
      )
      heading.focus()
      const answered = Promise.race([
        bus.once('pin-reset-asked'),
        bus.once('error', (message) => message?.request === 'pin-reset-ask')
      ])
      bus.send('pin-reset-ask')
      const asked = await answered
      if (stage !== 'approve') return
      if (asked?.type === 'error') {
        lead.textContent = t('Capy couldn’t ask your other devices. Try again in a moment.')
        return
      }
      // each device by its label (device-label.js), or as an older worker said it
      const labels = Array.isArray(asked?.labels) ? asked.labels.map(labelPartsOf) : []
      const names = Array.isArray(asked?.devices)
        ? asked.devices
            .map((n, i) => (labels[i] ? deviceLabel(labels[i]) : n))
            .filter((n) => typeof n === 'string')
        : []
      const own = labelPartsOf(asked?.label)
      const here = own ? deviceLabel(own) : typeof asked?.name === 'string' ? asked.name : ''
      const until = Number(asked?.expires) || Date.now()
      if (names.length === 0) {
        lead.textContent = t(
          'None of your other devices can answer yet: each needs Capy 1.0.12 or later.'
        )
      }
      const tick = () => {
        const left = until - Date.now()
        if (left <= 0) {
          stopWait()
          lead.textContent = t('Nobody approved it in 10 minutes. Ask again, or use your 24 words.')
          line.textContent = ''
          return
        }
        if (names.length === 0) return
        line.textContent = t('Capy on {names} shows “Reset the PIN on {name}?” · {time} left', {
          names: names.slice(0, 3).join(', '),
          name: here,
          time: clock(left)
        })
      }
      const timer = setInterval(tick, 1000)
      stopWait = () => clearInterval(timer)
      tick()
    }

    // Type your 24 words: checked in the worker against this account's identity, never kept;
    // the boxes are emptied as soon as the words go
    function typeWords() {
      stopWait()
      stage = 'words'
      bus.send('pin-reset-stop')
      const typed = Array(WORDS).fill('')
      const grid = el('div', 'reset-words')
      const cells = typed.map((_, i) => {
        const field = wordInput({ label: t('Word {number}', { number: i + 1 }) })
        const cell = el('label', 'ob-restore__cell')
        cell.append(el('span', 'ob-restore__num', String(i + 1).padStart(2, '0')), field.root)
        grid.append(cell)
        return field
      })
      const feedback = el(
        'p',
        'input-hint',
        t('Checked against this account; never kept on this device.')
      )
      feedback.setAttribute('aria-live', 'polite')
      const paste = button(t('Paste 24 words'), 'btn')
      const checkLabel = fitLabel([t('Check'), t('Checking…')])
      const checkButton = button('', 'btn btn--primary')
      checkButton.append(checkLabel.element)
      checkButton.disabled = true
      let busy = false
      const paint = () => {
        checkButton.disabled = busy || typed.some((word) => !word)
        checkLabel.show(busy ? t('Checking…') : t('Check'))
      }
      const fill = (start, words) => {
        const from = words.length >= WORDS ? 0 : start
        words.slice(0, WORDS - from).forEach((word, k) => {
          typed[from + k] = word
          cells[from + k].input.value = word
        })
        cells[Math.min(from + words.length, WORDS - 1)].input.focus()
        paint()
      }
      cells.forEach((field, i) => {
        field.input.addEventListener('input', () => {
          const value = field.input.value.toLowerCase()
          if (/\s/.test(value.trim())) return fill(i, splitWords(value))
          typed[i] = value.replace(/[^a-z]/g, '')
          field.input.value = typed[i]
          paint()
          if (typed[i] && /\s$/.test(value) && i < WORDS - 1) cells[i + 1].input.focus()
        })
        field.input.addEventListener('paste', (event) => {
          const words = splitWords(event.clipboardData.getData('text'))
          if (words.length < 2) return
          event.preventDefault()
          fill(i, words)
        })
        field.input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            if (!checkButton.disabled) send()
            else if (i < WORDS - 1) cells[i + 1].input.focus()
          }
        })
      })
      paste.addEventListener('click', async () => {
        try {
          const words = splitWords(await navigator.clipboard.readText())
          if (words.length) fill(0, words)
        } catch {
          cells[0].input.focus()
        }
      })
      checkButton.addEventListener('click', () => send())
      async function send() {
        if (busy || typed.some((word) => !word)) return
        busy = true
        paint()
        const words = typed.slice()
        // gone from the page as soon as they are sent
        typed.fill('')
        for (const field of cells) field.input.value = ''
        const failed = bus.once('error', (message) => message?.request === 'pin-reset-words')
        bus.send('pin-reset-words', { words })
        words.fill('')
        const error = await Promise.race([failed, new Promise((r) => setTimeout(r, 15000))])
        if (stage !== 'words' || answer) return
        busy = false
        paint()
        if (error) {
          feedback.classList.add('is-invalid')
          feedback.textContent = t(
            'Those words don’t open this account. Check the order and the spelling.'
          )
          cells[0].input.focus()
        }
      }
      body.replaceChildren(el('p', 'set-modal__lead', t('Type your 24 words')), grid, feedback)
      footer(paste, checkButton)
      cells[0].input.focus()
    }

    dialog.addEventListener('cancel', (event) => {
      // Escape goes back a step, then to the lock
      if (stage !== 'pick') {
        event.preventDefault()
        pick()
      }
    })
    dialog.addEventListener('close', () => {
      stopWait()
      if (answer !== 'reset') bus.send('pin-reset-stop')
      attempt(() => offReset(), null)
      dialog.remove()
      resolve(answer)
    })
    document.body.append(dialog)
    try {
      dialog.showModal()
      pick()
    } catch (err) {
      report(err)
      dialog.remove()
      resolve(null)
    }
  })
}
