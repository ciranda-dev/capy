// A snap of Capy without its microphone or camera: the Snap Store auto-connects them, but a person
// can turn them off; then a note says how to turn them on where the microphone or the camera failed
// (the call's lobby, the composer's voice and camera, Settings → Audio & video). Only in a snap,
// and only for a device that really didn't open (or has none listed) while its plug isn't
// connected: media/snap.js decides, from what main asks snapctl (electron/snap.js) each time. The
// note gives the place in Ubuntu's Settings, where the two switches are Record audio and Use your
// camera, and the terminal's commands behind "Use the terminal instead", with Copy (none in a
// secure room: nothing leaves one).
import { t } from '../i18n.js'
import { icon } from './icons.js'
import { disclosure } from './disclosure.js'
import { canCopy, copyButton } from '../copy.js'
import { heldBack } from '../media/snap.js'

export { unavailable } from '../media/snap.js'

const bridge = window.bridge

// Which of `kinds` ('microphone', 'camera') the snap holds back, as media/snap.js's heldBack says,
// or null: not a snap, nothing to ask about, or its plugs are connected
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

// The short line, where the device's error would be
export function snapLine(kinds) {
  const microphone = kinds.includes('microphone')
  const camera = kinds.includes('camera')
  if (microphone && camera) return t('Capy can’t use your microphone or camera yet.')
  if (camera) return t('Capy can’t use your camera yet.')
  return t('Capy can’t use your microphone yet.')
}

// Where to turn them on: the Settings app's Apps panel lists each snap's permissions, and these
// are the switches' own names there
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

// The note for heldBack's { kinds, commands }. title: false where snapLine already shows, beside
// the device (the lobby's meter, a preview); onDismiss: a close button, where nothing else takes
// the note away (the composer's)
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

// A place for the note: check(kinds) asks whether the snap holds any of them back and shows the
// note if so (one already there for the same kinds stays as it is, its disclosure open or shut),
// resolving to what the slot shows then (heldBack's answer, or null); clear() takes it away. A
// newer check or a clear wins over an older answer still on its way. title: as snapNote's;
// dismiss: the note has a close button, which clears the slot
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
