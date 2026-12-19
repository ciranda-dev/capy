// The Decision and Task buttons of a call: each marks the moment on the call's own clock (ms since the call began)
// with a line the person types or leaves empty. The moment is taken when the button is pressed, not when the line
// is done. A decision belongs to the call's meeting and lists in the room's Decisions; a task is one of the room's
// Tasks with the moment and the meeting attached. Anyone in the call may mark either. The buttons show a check for
// a moment, and the box opens over the controls, so nothing in the call moves. Each button carries its word while
// the bar has room, has a shortcut (in its tooltip and Settings → About), is pointed out once in a first call, and
// a mark says for a few seconds where it went. What sits over the bar is the call screen's alone: it goes with the
// call, and while the messages, the notes, Upcoming or Settings take the window it isn't there (it comes back with
// the call screen, until Got it or a mark)
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as router from '../../router.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { fitLabel } from '../../ui/fit.js'
import { clock } from './insights.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'

const SHOWN = 1600 // ms a button shows that it marked
const SAID = 5000 // ms the line that says where a mark went stays
const MOD = window.bridge?.platform === 'darwin' ? '⌘⇧' : 'Ctrl+Shift+'
// The shortcuts: Cmd/Ctrl+Shift+D marks a decision, Cmd/Ctrl+Shift+T a task (call.js listens)
export const MARK_KEYS = { decision: 'KeyD', task: 'KeyT' }
export const markShortcut = (kind) => MOD + (kind === 'decision' ? 'D' : 'T')

// What each kind says. `request` is the worker message that marks it
const KINDS = {
  decision: {
    icon: 'flag',
    label: () => t('Mark a decision'),
    title: () => t('Decision'),
    marked: (time) => t('Decision marked at {time}', { time }),
    where: () => t('It’s in the room’s Decisions.'),
    placeholder: () => t('What was decided? (optional)'),
    hint: () => t('Everyone in the room sees it in Decisions, with this moment of the call.'),
    submit: () => t('Mark decision'),
    request: 'mark-decision'
  },
  task: {
    icon: 'tasks',
    label: () => t('Mark a task'),
    title: () => t('Task'),
    marked: (time) => t('Task marked at {time}', { time }),
    where: () => t('It’s in the room’s Tasks.'),
    placeholder: () => t('What needs doing? (optional)'),
    hint: () => t('It joins the room’s Tasks, with this moment of the call.'),
    submit: () => t('Mark task'),
    request: 'mark-task'
  }
}

let open = null // the box on screen: { kind, box, close }
const marked = { decision: 0, task: 0 } // when each last marked
let note = null // the line over the bar: the first call's hint, or where a mark went

bus.on('error', ({ request }) => {
  for (const kind of Object.values(KINDS)) {
    if (request === kind.request) toast(t('Couldn’t mark the moment. Try again.'))
  }
})

// The call screen is on: the main view, its pane the call's
const onCallScreen = () => router.currentView() === 'main' && router.currentPane() === 'call'

// The call ended, or another pane or view took the window: the line and the box go with it
function offScreen() {
  closeNote()
  closeMark()
}
router.onPane((name) => name !== 'call' && offScreen())
router.onView((name) => name !== 'main' && offScreen())
events.on('call-state', (call) => !call && offScreen())

// A round control for the call's bar. moment() is ms since the call began; onChange() draws the
// controls again
export function markButton(kind, { roomId, moment, onChange }) {
  const spec = KINDS[kind]
  const done = Date.now() - marked[kind] < SHOWN
  const button = document.createElement('button')
  button.type = 'button'
  // A pill of the bar's stage circles with its word; is-done stays a hook only: the check
  // and the word Marked say it, never a green button
  button.className =
    'btn btn--xl btn--stage btn--pill call__control call__control--label call__mark' +
    ` call__mark--${kind}` +
    (done ? ' is-done' : '')
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-expanded', String(open?.kind === kind))
  button.setAttribute(
    'aria-keyshortcuts',
    (MOD.startsWith('⌘') ? 'Meta' : 'Control') + '+Shift+' + (kind === 'decision' ? 'D' : 'T')
  )
  const label = done ? t('Marked') : spec.label()
  button.setAttribute('aria-label', label)
  button.title = label + ' · ' + markShortcut(kind)
  // Its word beside the icon, as wide as its longest variant so Marked moves nothing
  const word = fitLabel([spec.title(), t('Marked')])
  word.show(done ? t('Marked') : spec.title())
  word.element.classList.add('call__control-word')
  button.append(icon(done ? 'check' : spec.icon), word.element)
  button.addEventListener('click', () => {
    seenHint()
    if (open?.kind === kind) return closeMark(true)
    openMark(kind, button, { roomId, at: moment(), onChange })
  })
  return button
}

// A line over the bar, by the two buttons: the first call's hint, and where a mark went

// The first call on this device that has the two buttons: a quiet line pointing at them, until it
// is dismissed or one of them is used. Drawn again after every redraw of the call (place it)
export function markHint() {
  if (settings.get('marksHint') === true) return
  if (!onCallScreen()) return // the call goes on behind the messages: nothing over them
  const anchor = document.querySelector('.call__mark--decision')
  if (!anchor) return
  if (note?.kind === 'hint') return placeNote()
  if (note) return // a mark's line is on: the hint can wait for the next draw
  showNote({
    kind: 'hint',
    text: t(
      'Mark a decision or a task at this moment of the call. They go to the room’s Decisions and Tasks.'
    ),
    action: { label: t('Got it'), run: () => seenHint() }
  })
}

// The hint was seen: it doesn't come back on this device
function seenHint() {
  if (settings.get('marksHint') !== true) settings.set('marksHint', true)
  if (note?.kind === 'hint') closeNote()
}

// The line, over the bar above the two buttons; it never moves anything
function showNote({ kind, text, sub = '', action = null, ms = 0 }) {
  closeNote()
  const box = document.createElement('div')
  box.className = 'call-marks-note' + (kind === 'hint' ? ' call-marks-note--hint' : '')
  box.setAttribute('role', 'status')
  const words = document.createElement('span')
  words.className = 'call-marks-note__text'
  const strong = document.createElement('strong')
  strong.textContent = text
  words.append(strong)
  if (sub) {
    const line = document.createElement('span')
    line.className = 'call-marks-note__sub'
    line.textContent = sub
    words.append(line)
  }
  box.append(icon(kind === 'hint' ? 'info' : 'check'), words)
  if (action) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'btn btn--sm btn--quiet call-marks-note__action'
    button.textContent = action.label
    button.addEventListener('click', () => action.run())
    box.append(button)
  }
  document.body.append(box)
  const timer = ms ? setTimeout(closeNote, ms) : null
  window.addEventListener('resize', placeNote)
  note = { kind, box, timer }
  placeNote()
}

// Above the Decision and Task buttons, centred on the two
function placeNote() {
  if (!note) return
  const one = document.querySelector('.call__mark--decision')
  const two = document.querySelector('.call__mark--task') || one
  if (!one || !onCallScreen()) return closeNote()
  const a = one.getBoundingClientRect()
  const b = two.getBoundingClientRect()
  const middle = (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2
  const width = note.box.offsetWidth
  note.box.style.left =
    Math.max(8, Math.min(middle - width / 2, window.innerWidth - width - 8)) + 'px'
  note.box.style.top = Math.max(8, Math.min(a.top, b.top) - note.box.offsetHeight - 12) + 'px'
}

// Takes the line away: its time is up, it was dismissed, or the call ended
export function closeNote() {
  if (!note) return
  clearTimeout(note.timer)
  window.removeEventListener('resize', placeNote)
  note.box.remove()
  note = null
}

// Placed again after the call was drawn (the bar's buttons are new ones)
export function placeMarksNote() {
  placeNote()
}

// Takes the box away: the call ended, or the room changed
export function closeMark(refocus = false) {
  if (!open) return
  const { kind, close } = open
  close()
  if (refocus) document.querySelector(`.call__mark--${kind}`)?.focus()
}

function openMark(kind, anchor, { roomId, at, onChange }) {
  closeMark()
  const spec = KINDS[kind]
  const input = document.createElement('input')
  input.type = 'text'
  input.className = 'input call-mark__input'
  input.placeholder = spec.placeholder()
  input.setAttribute('aria-label', spec.title())
  const time = document.createElement('span')
  time.className = 'call-mark__at mono'
  time.textContent = t('at {time}', { time: clock(at) })
  const head = document.createElement('div')
  head.className = 'call-mark__head'
  const title = document.createElement('span')
  title.className = 'call-mark__title'
  title.textContent = spec.title()
  head.append(icon(spec.icon), title, time)
  const hint = document.createElement('p')
  hint.className = 'call-mark__hint'
  hint.textContent = spec.hint()
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'btn btn--quiet'
  cancel.textContent = t('Cancel')
  const submit = document.createElement('button')
  submit.type = 'submit'
  submit.className = 'btn btn--primary'
  submit.textContent = spec.submit()
  const actions = document.createElement('div')
  actions.className = 'actions call-mark__actions'
  actions.append(cancel, submit)
  const box = document.createElement('form')
  box.className = 'menu call-mark'
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-label', spec.label())
  // A decision's line and a task's title are 300 at most, said near it and past it
  const limit = document.createElement('span')
  const held = limitField(input, kind === 'decision' ? TEXT.decision : TEXT.taskTitle, limit)
  box.append(head, input, limit, hint, actions)
  document.body.append(box)

  // Above the button, centred on it: the controls sit at the bottom of the window
  const place = () => {
    const rect = anchor.getBoundingClientRect()
    const left = rect.left + rect.width / 2 - box.offsetWidth / 2
    box.style.left = Math.max(8, Math.min(left, window.innerWidth - box.offsetWidth - 8)) + 'px'
    box.style.top = Math.max(8, rect.top - box.offsetHeight - 10) + 'px'
  }
  place()
  anchor.setAttribute('aria-expanded', 'true')

  const onKey = (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    closeMark(true)
  }
  const onClick = (event) => {
    if (!box.contains(event.target) && !anchor.contains(event.target)) closeMark()
  }
  const close = () => {
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('click', onClick)
    window.removeEventListener('resize', place)
    box.remove()
    anchor.setAttribute('aria-expanded', 'false')
    open = null
  }
  document.addEventListener('keydown', onKey, true)
  window.addEventListener('resize', place)
  setTimeout(() => document.addEventListener('click', onClick), 0)
  open = { kind, box, close }

  cancel.addEventListener('click', () => closeMark(true))
  box.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!held.ok()) return input.focus()
    const text = input.value.trim()
    if (kind === 'decision') {
      bus.send(spec.request, { roomId, text, momentMs: at })
    } else {
      // a task needs words: with none, it says when it was marked
      const title = text || t('Task at {time}', { time: clock(at) })
      bus.send(spec.request, { roomId, title, momentMs: at })
    }
    marked[kind] = Date.now()
    closeMark(true)
    onChange()
    setTimeout(onChange, SHOWN + 50)
    // Where it went, for long enough to read
    showNote({ kind: 'done', text: spec.marked(clock(at)), sub: spec.where(), ms: SAID })
  })
  input.focus()
}
