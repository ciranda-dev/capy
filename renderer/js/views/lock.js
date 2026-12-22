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
    const until = performance.now() + answer.waitMs
    pin.setState('off')
    let first = true
    const tick = () => {
      const left = until - performance.now()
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

export function firstWay({ touch = false, pin = false } = {}) {
  if (touch) return 'touch'
  return pin ? 'pin' : 'none'
}

export function lockScreen({ touch = false, pin: hasPin = true, damaged = false } = {}) {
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
    const alt = el('div', 'lock__alt')
    const again = button('', 'btn')
    const againLabel = fitLabel([t('Try Touch ID again')])
    again.append(icon('fingerprint'), againLabel.element)
    again.addEventListener('click', () => askTouch())
    const usePin = button('', 'btn btn--quiet')
    usePin.append(fitLabel([t('Use PIN instead')]).element)
    usePin.addEventListener('click', () => showPin())
    const open = button(t('Open Capy'), 'btn btn--primary')
    open.addEventListener('click', () => openDamaged())
    const openLine = el('p', 'pin__line')
    openLine.setAttribute('aria-live', 'polite')
    const openWay = el('div', 'pin')
    openWay.append(el('div', 'lock__way-box'), openLine)
    openWay.firstChild.append(open)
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

    const offReset = events.on('pin-reset', ({ why } = {}) => {
      if (why === 'proof') finish('reset')
    })

    const start = firstWay({ touch, pin: hasPin })
    if (start === 'touch') askTouch()
    else if (damaged) showOpen()
    else showPin()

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
      const answer = await bridge.promptTouchID(t('unlock Capy')).catch(() => null)
      if (done) return
      if (answer?.ok === true) return finish(damaged ? 'damaged' : 'open')
      if (damaged && (answer?.cancelled !== true || !(await touchStill()))) return showOpen()
      finger.className = 'lock__finger lock__finger--failed'
      fingerText.textContent = t('Touch ID didn’t open Capy')
      fingerLine.textContent = t('Cancelled or not recognised. The PIN’s tries aren’t touched.')
      alt.replaceChildren(again, hasPin ? usePin : spacer())
      again.focus()
    }

    function showPin() {
      if (done) return
      sub.textContent = t('Enter your PIN')
      way.replaceChildren(pin.element)
      alt.replaceChildren(spacer(), hasPin ? forgot : spacer())
      pin.focus()
      bridge
        .pinStatus()
        .then((status) => {
          if (done || !status) return
          stop()
          if (status.damaged) showOpen()
          else if (status.broken) stop = showAnswer(pin, { ok: false, broken: true })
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
      if (answer?.damaged) return showOpen()
      stop()
      stop = showAnswer(pin, answer)
    }

    function showOpen() {
      if (done) return
      stop()
      damaged = true
      sub.textContent = t('Your PIN couldn’t be read')
      openLine.textContent = ''
      way.replaceChildren(openWay)
      alt.replaceChildren(spacer(), spacer())
      open.focus()
    }

    async function openDamaged() {
      if (done) return
      open.disabled = true
      const opened = await bridge.pinOpenDamaged().catch(() => false)
      open.disabled = false
      if (opened === true) return finish('damaged')
      const now = await bridge.pinStatus().catch(() => null)
      if (done) return
      if (now?.damaged) {
        openLine.textContent = t('Capy couldn’t check the PIN. Try again.')
        return
      }
      hasPin = true
      showPin()
    }

    function touchStill() {
      return Promise.resolve(bridge.canPromptTouchID?.()).catch(() => false)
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

    // the boxes are emptied as soon as the words go, so the words never stay in the page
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
