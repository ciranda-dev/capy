import { t } from '../i18n.js'
import { icon } from './icons.js'
import { disclosure } from './disclosure.js'
import { canCopy, copyButton } from '../copy.js'
import { heldBack } from '../media/snap.js'

export { unavailable } from '../media/snap.js'

const bridge = window.bridge

export async function snapHeld(kinds) {
  if (!Array.isArray(kinds) || kinds.length === 0) return null
  if (bridge?.platform !== 'linux' || typeof bridge.snapAccess !== 'function') return null
  let access = null
  try {
    access = await bridge.snapAccess()
  } catch {
    return null
  }
  return heldBack(access, kinds)
}

export function snapLine(kinds) {
  const microphone = kinds.includes('microphone')
  const camera = kinds.includes('camera')
  if (microphone && camera) return t('Capy can’t use your microphone or camera yet.')
  if (camera) return t('Capy can’t use your camera yet.')
  return t('Capy can’t use your microphone yet.')
}

function howTo(kinds) {
  const microphone = kinds.includes('microphone')
  const camera = kinds.includes('camera')
  if (microphone && camera) {
    return t(
      'In Ubuntu’s Settings, go to Apps → Capy and turn on Record audio and Use your camera. Then quit Capy and open it again.'
    )
  }
  if (camera) {
    return t(
      'In Ubuntu’s Settings, go to Apps → Capy and turn on Use your camera. Then quit Capy and open it again.'
    )
  }
  return t(
    'In Ubuntu’s Settings, go to Apps → Capy and turn on Record audio. Then quit Capy and open it again.'
  )
}

export function snapNote(held, { title = true, onDismiss = null } = {}) {
  const note = el('div', 'snap-note')
  note.setAttribute('role', 'status')
  const mark = el('span', 'snap-note__icon')
  mark.setAttribute('aria-hidden', 'true')
  mark.append(icon(held.kinds.includes('microphone') ? 'mic' : 'video'))
  const commands = held.commands.map((command) => {
    const row = el('div', 'snap-note__command')
    const code = el('code', 'snap-note__code mono', command)
    code.dir = 'ltr'
    row.append(code)
    if (canCopy()) {
      row.append(
        copyButton(command, { label: t('Copy'), text: true, className: 'btn--sm snap-note__copy' })
      )
    }
    return row
  })
  const terminal = disclosure({
    summary: t('Use the terminal instead'),
    className: 'snap-note__terminal',
    body: commands
  })
  const body = el('div', 'snap-note__body')
  body.append(
    ...(title ? [el('p', 'snap-note__title', snapLine(held.kinds))] : []),
    el('p', 'snap-note__how', howTo(held.kinds)),
    terminal.element
  )
  note.append(mark, body)
  if (onDismiss) {
    const close = el('button', 'snap-note__close')
    close.type = 'button'
    close.setAttribute('aria-label', t('Dismiss'))
    close.title = t('Dismiss')
    close.append(icon('x'))
    close.addEventListener('click', () => onDismiss())
    note.append(close)
  }
  return note
}

export function snapSlot(className = '', { title = true, dismiss = false } = {}) {
  const element = el('div', ['snap-slot', className].filter(Boolean).join(' '))
  element.hidden = true
  let turn = 0
  let held = null
  let shown = ''
  const onDismiss = dismiss ? () => slot.clear() : null
  const set = (next) => {
    held = next
    const key = next ? next.kinds.join(' ') + '\n' + next.commands.join('\n') : ''
    if (key === shown) return
    shown = key
    element.replaceChildren(...(next ? [snapNote(next, { title, onDismiss })] : []))
    element.hidden = !next
  }
  const slot = {
    element,
    held: () => held,
    async check(kinds) {
      const mine = ++turn
      const next = await snapHeld(kinds)
      if (mine === turn) set(next)
      return held
    },
    clear() {
      turn++
      set(null)
    }
  }
  return slot
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
