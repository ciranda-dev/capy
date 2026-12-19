// The lines of a call's shared notes as they show: a line's row and how it paints, the people an
// '@' offers, a line's menu, and the templates an empty document starts from
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { avatar } from '../../ui/avatar.js'
import * as model from './note-model.js'
import { TEXT } from '../../limits.js'

const KINDS = () => ({
  heading: t('Heading'),
  text: t('Text'),
  bullet: t('Bullet'),
  check: t('Checkbox')
})

// A line's row, its text held to a line's limit by `held`
export function rowOf(held) {
  const li = el('li', 'notes-line')
  const mark = el('button', 'notes-line__mark')
  mark.type = 'button'
  const input = el('textarea', 'notes-line__text')
  input.rows = 1
  held.watch(input, TEXT.noteBlock, { hard: true })
  const owner = el('span', 'notes-line__owner')
  const task = el('span', 'notes-line__task')
  task.append(icon('tasks'))
  task.title = t('A task of the room')
  task.hidden = true
  const tag = el('span', 'notes-line__tag')
  const more = el('button', 'btn btn--sm btn--icon btn--quiet notes-line__more')
  more.type = 'button'
  more.setAttribute('aria-label', t('Line options'))
  more.setAttribute('aria-haspopup', 'menu')
  more.title = t('Line options')
  more.append(icon('more'))
  li.append(mark, input, owner, task, tag, more)
  return { li, mark, input, owner, task, tag, more }
}

// lock: who is typing in it ({ from, text }) or null; mineNow: you are typing in it
export function paintRow(row, block, { lock, mineNow, done, who, readOnly }) {
  row.li.className = 'notes-line notes-line--' + block.kind + (lock ? ' is-locked' : '')
  row.li.dataset.id = block.id
  const by = block.by ? who(block.by) : null
  row.li.style.setProperty('--by', `var(--look-${by?.look ?? 0})`)
  // While someone is typing in it, you see what they type; in the one you are typing in, yours
  const text = lock && !mineNow ? lock.text : (block.text ?? '')
  if (row.input.value !== text && !mineNow) {
    const focused = document.activeElement === row.input
    const caret = [row.input.selectionStart, row.input.selectionEnd]
    row.input.value = text
    if (focused) row.input.setSelectionRange(caret[0], caret[1])
  }
  row.input.readOnly = readOnly || !!lock
  row.input.setAttribute('aria-readonly', String(row.input.readOnly))
  row.input.setAttribute('aria-label', KINDS()[block.kind])
  row.input.placeholder = block.kind === 'heading' ? t('Heading') : t('Write a note')

  row.mark.className =
    'notes-line__mark' +
    (block.kind === 'bullet' ? ' is-bullet' : '') +
    (block.kind === 'check' ? ' notes-line__check check' : '') +
    (done ? ' is-done' : '')
  row.mark.replaceChildren(...(done ? [icon('check')] : []))
  if (block.kind === 'check') {
    row.mark.setAttribute('role', 'checkbox')
    row.mark.setAttribute('aria-checked', String(done))
    row.mark.setAttribute('aria-label', t('Done'))
    row.mark.tabIndex = readOnly ? -1 : 0
    row.mark.disabled = readOnly
  } else {
    for (const name of ['role', 'aria-checked', 'aria-label']) row.mark.removeAttribute(name)
    row.mark.tabIndex = -1
    row.mark.disabled = true
  }
  row.li.classList.toggle('is-done', done)

  row.owner.replaceChildren()
  row.li.classList.toggle('has-owner', block.kind === 'check' && !!block.owner)
  if (block.kind === 'check' && block.owner) {
    const owner = who(block.owner)
    row.owner.append(
      avatar({ key: owner.key, name: owner.name || owner.tag, look: owner.look ?? 0, size: 18 })
    )
    row.owner.title = t('Owner: {name}', { name: owner.name || '#' + owner.tag })
  }
  row.task.hidden = !block.task

  // Who last edited it, or who is typing in it now
  row.tag.replaceChildren()
  row.tag.classList.toggle('is-typing', !!lock)
  const person = lock ? who(lock.from) : by
  if (person) {
    const name = person.name || '#' + person.tag
    row.tag.append(
      avatar({ key: person.key, name, look: person.look ?? 0, size: 14 }),
      el('span', 'notes-line__name', person.me && !lock ? t('You') : name),
      ...(lock ? [document.createTextNode(' ' + t('is typing…'))] : [])
    )
  }
  row.li.title = by
    ? t('Last edited by {name}', { name: by.me ? t('you') : by.name || '#' + by.tag })
    : ''
  row.more.hidden = readOnly && block.kind !== 'check'
}

// The people an '@' offers, `index` the one Enter picks
export function drawPeople(list, items, index, onPick) {
  list.replaceChildren()
  items.forEach((person, i) => {
    const item = el('li', 'menu__item notes-people__item' + (i === index ? ' is-active' : ''))
    item.setAttribute('role', 'option')
    item.setAttribute('aria-selected', String(i === index))
    item.append(
      avatar({
        key: person.key,
        name: person.name || person.tag,
        look: person.look ?? 0,
        size: 20
      }),
      el('span', 'notes-people__name', person.name || '#' + person.tag)
    )
    item.addEventListener('mousedown', (event) => {
      event.preventDefault() // the field keeps its focus
      onPick(person)
    })
    list.append(item)
  })
}

// A line's menu: its kinds, Make a task for a checkbox, Delete
export function lineMenu(block, { readOnly, onKind, onTask, onDelete }) {
  const popup = el('div', 'notes-menu')
  popup.setAttribute('role', 'menu')
  const item = (label, run, { on = false, name = null } = {}) => {
    const button = el('button', 'menu__item notes-menu__item' + (on ? ' menu__item--on' : ''))
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    if (name) button.append(icon(name))
    button.append(document.createTextNode(label))
    button.addEventListener('click', run)
    popup.append(button)
  }
  if (!readOnly) {
    for (const [kind, label] of Object.entries(KINDS())) {
      item(label, () => onKind(kind), { on: block.kind === kind })
    }
  }
  if (block.kind === 'check' && !block.task && (block.text ?? '').trim() !== '') {
    item(t('Make a task'), onTask, { name: 'tasks' })
  }
  if (!readOnly) item(t('Delete line'), onDelete, { name: 'trash' })
  return popup
}

// A document with nothing in it: pick where to start
export function drawStart(start, readOnly, onStart) {
  const kind = readOnly ? 'ro' : 'rw'
  if (start.dataset.drawn === kind) return
  start.dataset.drawn = kind
  start.replaceChildren()
  if (readOnly) {
    start.append(el('p', 'call-ins__empty', t('Nobody took notes in this call.')))
    return
  }
  start.append(
    el('h3', 'notes-start__title', t('Start the notes')),
    el(
      'p',
      'notes-start__hint',
      t('Everyone in the call edits them together. Pick a template, or start empty.')
    )
  )
  const choices = el('div', 'notes-start__choices')
  const all = model.templates(t)
  for (const id of model.TEMPLATE_IDS) {
    const button = el('button', 'notes-start__choice')
    button.type = 'button'
    button.append(el('b', '', all[id].label), el('span', '', all[id].hint))
    button.addEventListener('click', () => onStart(id))
    choices.append(button)
  }
  const blank = el('button', 'btn notes-start__blank', t('Start empty'))
  blank.type = 'button'
  blank.addEventListener('click', () => onStart('blank'))
  start.append(choices, blank)
}

export function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
