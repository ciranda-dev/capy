// Typing on the board: an element's text in a box on it, at the board's zoom, and the interview's
// problem in its card. What is typed goes to the board as it is typed, one step of undo when done
import { HOLDERS, LINES, PROBLEM, colorOf, lineEnds, textBox } from './model.js'
import { t } from '../../../i18n.js'
import { TEXT } from '../../../limits.js'
import { limitNote } from '../../../ui/limit.js'
import { ICONS, el, iconButton } from './ui.js'
import { clone, outline, screenBox } from './view.js'

// problem: the problem's card; updateCard(id, props) tidies a card once its text changed
export function createEditor({
  root,
  problem,
  readOnly,
  view,
  selection,
  live,
  drawn,
  meta,
  change,
  settle,
  record,
  frozen,
  lockedOut,
  schedule,
  updateCard
}) {
  let editing = null // { id, input, before, note }
  let problemOpen = true

  function paintProblem() {
    const data = live(PROBLEM)
    const text = data?.text || ''
    const template = meta()?.template
    if ((readOnly || (template && template !== 'design')) && !text) {
      problem.hidden = true
      problem.dataset.key = ''
      return
    }
    problem.hidden = false
    const key = JSON.stringify([text, problemOpen, editing?.id === PROBLEM])
    if (problem.dataset.key === key) return
    problem.dataset.key = key
    problem.replaceChildren()
    const head = el('div', 'cv__problem-head')
    head.append(el('span', 'cv__problem-label', t('Problem')))
    if (!readOnly) {
      const edit = iconButton('edit', t('Edit the problem'), ICONS.edit)
      edit.addEventListener('click', () => editProblem())
      head.append(edit)
    }
    const toggle = iconButton('fold', problemOpen ? t('Fold') : t('Unfold'), ICONS.chevron)
    toggle.classList.toggle('is-folded', !problemOpen)
    toggle.addEventListener('click', () => {
      problemOpen = !problemOpen
      paintProblem()
    })
    head.append(toggle)
    problem.append(head)
    if (!problemOpen) return
    if (editing?.id === PROBLEM) {
      problem.append(editing.input, editing.note)
      return
    }
    const body = el(
      'p',
      'cv__problem-text' + (text ? '' : ' is-empty'),
      text ||
        t(
          'Write the problem for this interview, e.g. “Design a URL shortener that handles 100M links a day.”'
        )
    )
    if (!readOnly) body.addEventListener('click', () => editProblem())
    problem.append(body)
  }

  function editProblem() {
    if (readOnly || lockedOut()) return
    stopEditing()
    problemOpen = true
    const input = el('textarea', 'input cv__problem-input')
    input.value = live(PROBLEM)?.text || ''
    input.placeholder = t('Design a URL shortener…')
    input.rows = 4
    const before = clone(live(PROBLEM))
    // 2000 at most, and it goes to the board as it's typed: it takes no more, a paste that
    // wouldn't fit doesn't go in, and the line under it says what is left
    const note = el('span', 'cv__problem-limit')
    limitNote(note).watch(input, TEXT.canvasProblem, { hard: true })
    editing = { id: PROBLEM, input, before, note }
    input.addEventListener('input', () => change(PROBLEM, { type: 'problem', text: input.value }))
    input.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
        event.preventDefault()
        stopEditing()
      }
    })
    input.addEventListener('blur', () => stopEditing())
    problem.dataset.key = ''
    paintProblem()
    input.focus()
  }

  function startEditing(id) {
    const data = live(id)
    if (!data || frozen(id)) return
    stopEditing()
    const input = el('textarea', 'cv__editor')
    input.value = data.text || ''
    input.spellcheck = false
    // An element's text is 4000 at most, and it goes to the board as it's typed: the field
    // takes no more, a paste that wouldn't fit doesn't go in, and a line under it says what is left
    const note = el('span', 'cv__editor-limit')
    editing = { id, input, before: clone(data), note }
    selection.clear()
    selection.add(id)
    root.append(input, note)
    limitNote(note).watch(input, TEXT.canvasText, { hard: true })
    placeEditor()
    input.addEventListener('input', () => {
      const current = live(id)
      if (!current) return
      const next = { ...current, text: input.value }
      if (next.type === 'text') Object.assign(next, textBox(next.text, next.font))
      change(id, next)
      placeEditor()
    })
    input.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
        event.preventDefault()
        stopEditing()
        root.focus()
      }
    })
    input.addEventListener('blur', () => stopEditing())
    schedule()
    requestAnimationFrame(() => {
      input.focus()
      input.select()
    })
  }

  // The text box sits on the element, at the board's zoom
  function placeEditor() {
    if (!editing || editing.id === PROBLEM) return
    const data = live(editing.id)
    if (!data) return
    const all = drawn()
    let box = outline(data, all)
    if (LINES.has(data.type)) {
      const [a, b] = lineEnds(data, all)
      box = { x: (a[0] + b[0]) / 2 - 110, y: (a[1] + b[1]) / 2 - 20, w: 220, h: 40 }
    }
    if (HOLDERS.has(data.type)) box = { x: box.x + 8, y: box.y + 8, w: box.w - 110, h: 36 }
    const s = screenBox(view, box)
    const input = editing.input
    const center = !['text', 'sticky', 'card', 'frame', 'lane'].includes(data.type)
    input.style.left = s.x + 'px'
    input.style.top = s.y + 'px'
    input.style.width = Math.max(s.w, 60) + 'px'
    input.style.height = Math.max(s.h, data.font * view.zoom * 1.5) + 'px'
    input.style.fontSize = data.font * view.zoom + 'px'
    input.style.textAlign = center ? 'center' : 'left'
    input.style.padding =
      data.type === 'sticky' || data.type === 'card'
        ? 14 * view.zoom + 'px'
        : center
          ? 'auto'
          : 4 * view.zoom + 'px'
    input.style.color =
      data.type === 'sticky' || (data.fill === 'solid' && data.type !== 'card')
        ? '#1a1030'
        : colorOf(['text', 'frame'].includes(data.type) ? data.stroke : 'ink')
    input.dataset.type = data.type
    // Its limit's line, right under it
    const note = editing.note
    if (note) {
      note.style.left = s.x + 'px'
      note.style.top = s.y + input.offsetHeight + 4 + 'px'
    }
  }

  function stopEditing() {
    if (!editing) return
    const { id, input, before, note } = editing
    editing = null
    if (id === PROBLEM) {
      const after = live(PROBLEM)
      record([{ id, before, after: clone(after) }])
      settle([id])
      problem.dataset.key = ''
      paintProblem()
      return
    }
    input.remove()
    note?.remove()
    const data = live(id)
    if (data && data.type === 'text' && !data.text.trim()) {
      change(id, null) // empty text goes away
      record([{ id, before, after: null }])
    } else if (data) {
      record([{ id, before, after: clone(data) }])
    }
    settle([id])
    if (data?.type === 'card') updateCard(id, { text: data.text })
    schedule()
  }

  return {
    start: startEditing,
    place: placeEditor,
    stop: stopEditing,
    paintProblem,
    editing: () => editing?.id ?? null,
    openProblem: () => (problemOpen = true)
  }
}
