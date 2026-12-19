// The PIN's six cells, the same everywhere it is asked: the lock screen, the Set, Change
// and Remove dialogs and the recovery words' gate. One real input lies over the cells, so typing,
// Backspace, paste and screen readers all work; the cells only draw how many digits there are,
// never the digits. The sixth digit (or Enter on six) hands the PIN over once; the field is
// emptied right after, so the PIN doesn't stay in the page. Wrong: red on all six until the next
// key. Nothing moves: the line under the cells has its height reserved
import { t } from '../i18n.js'
import { PIN_LENGTH, digitsOf } from '../lock.js'

let made = 0

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

export function pinInput({ label = t('Enter your PIN'), small = false, onComplete = null } = {}) {
  const root = el('div', small ? 'pin pin--sm' : 'pin')
  const box = el('div', 'pin__cells')
  box.dir = 'ltr'
  const cells = Array.from({ length: PIN_LENGTH }, () => {
    const cell = el('span', 'pin__cell')
    cell.setAttribute('aria-hidden', 'true')
    return cell
  })
  const input = el('input', 'pin__input')
  input.type = 'password'
  input.inputMode = 'numeric'
  input.maxLength = PIN_LENGTH
  input.pattern = '[0-9]*'
  input.autocomplete = 'one-time-code'
  input.spellcheck = false
  input.autocapitalize = 'off'
  input.setAttribute('autocorrect', 'off')
  input.setAttribute('aria-label', label)
  const line = el('p', 'pin__line')
  line.id = 'pin-line-' + ++made
  line.setAttribute('role', 'status')
  line.setAttribute('aria-live', 'polite')
  input.setAttribute('aria-describedby', line.id)
  box.append(...cells, input)
  root.append(box, line)

  let state = ''
  let handing = false
  let shown = null // the dots a wrong or a right PIN leaves drawn, once the field is empty

  const paint = () => {
    const count = shown ?? input.value.length
    cells.forEach((cell, index) => {
      cell.classList.toggle('is-filled', index < count)
      cell.classList.toggle('is-next', index === count && state !== 'off' && state !== 'ok')
    })
    root.classList.toggle('is-wrong', state === 'wrong')
    root.classList.toggle('is-ok', state === 'ok')
    root.classList.toggle('is-off', state === 'off')
  }

  const hand = () => {
    if (handing || input.disabled || input.value.length !== PIN_LENGTH) return
    const value = input.value
    handing = true
    // the next tick: the sixth dot is drawn before whatever the answer brings
    setTimeout(() => {
      handing = false
      if (onComplete) onComplete(value)
    }, 0)
  }

  input.addEventListener('input', () => {
    const clean = digitsOf(input.value)
    if (clean !== input.value) input.value = clean
    if (state === 'wrong') {
      state = ''
      setLine('')
    }
    shown = null
    paint()
    hand()
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      hand()
    }
  })
  box.addEventListener('pointerdown', () => {
    if (!input.disabled) setTimeout(() => input.focus(), 0)
  })

  function setLine(text, tone = '', time = null) {
    line.className = 'pin__line' + (tone ? ' pin__line--' + tone : '')
    if (time === null) {
      line.textContent = text
      return
    }
    // "Try again in {time}": the time in bold, its digits left to right in every language
    const [before, after = ''] = text.split('{time}')
    line.replaceChildren(before, el('b', '', time), after)
  }

  paint()
  return {
    element: root,
    input,
    line,
    get value() {
      return input.value
    },
    clear() {
      input.value = ''
      shown = null
      paint()
    },
    focus() {
      if (!input.disabled) input.focus()
    },
    // '' | 'wrong' | 'ok' | 'off' (waiting: the cells dim and the field takes nothing)
    setState(next) {
      state = next
      input.disabled = next === 'off' || next === 'ok'
      // wrong or right, the six dots stay drawn in its colour and the field itself is emptied
      shown = next === 'wrong' || next === 'ok' ? PIN_LENGTH : null
      input.value = ''
      paint()
    },
    setLabel(text) {
      input.setAttribute('aria-label', text)
    },
    say: setLine
  }
}
