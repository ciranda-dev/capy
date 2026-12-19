// The meeting dialog's agenda: items with their minutes and who leads each, dragged into order
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { avatar } from '../../ui/avatar.js'
import { select as uiSelect } from '../../ui/select.js'
import { h } from '../chat/dom.js'
import { t } from '../../i18n.js'
import { each, listOf, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'
import { limitNote } from '../../ui/limit.js'
import { roomMembers, agendaMinutes } from './state.js'
import { MAX_AGENDA, newItem } from './editor-fields.js'

export function agendaEditor(state) {
  const agendaList = h('ol', { class: 'sched-agenda', 'aria-label': t('Agenda') })
  const agendaHeld = limitNote(h('span', { class: 'sched-agenda__limit' }))
  let agendaFields = []
  const agendaTotal = h('span', { class: 'sched-agenda__total mono' })
  const addText = h('span', {}, t('Add item'))
  const addItem = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--quiet sched-agenda__add' },
    icon('plus'),
    addText
  )
  addItem.addEventListener('click', () => {
    if (state.agenda.length >= MAX_AGENDA) return
    state.agenda.push(newItem('', 5))
    state.agendaTouched = true
    paintAgenda()
    agendaList.querySelector('li:last-child .sched-item__title')?.focus()
  })
  const carry = h('div', { class: 'sched-carry', hidden: true })
  const element = h(
    'section',
    { class: 'sched-agenda-box' },
    h(
      'header',
      { class: 'sched-agenda__head' },
      h('span', { class: 'sched-agenda__label' }, icon('agenda'), t('Agenda')),
      agendaTotal,
      addItem
    ),
    agendaList,
    agendaHeld.note,
    carry
  )
  return { element, held: agendaHeld, paint: paintAgenda, askOpenTasks }

  function paintAgenda() {
    const total = agendaMinutes(state.agenda)
    agendaTotal.textContent = t('{total} of {length} min', { total, length: state.minutes })
    agendaTotal.classList.toggle('is-over', total > state.minutes)
    agendaTotal.title =
      total > state.minutes
        ? t('The agenda runs {count} min over the meeting', { count: total - state.minutes })
        : ''
    addItem.disabled = state.agenda.length >= MAX_AGENDA
    addText.textContent = addItem.disabled
      ? t('An agenda has up to {count} items', { count: MAX_AGENDA })
      : t('Add item')
    for (const field of agendaFields) agendaHeld.forget(field)
    agendaFields = []
    agendaList.replaceChildren(
      ...each(state.agenda, agendaRow, () => brokenItem('li', 'sched-item'))
    )
    if (state.agenda.length === 0) {
      agendaList.append(
        h(
          'li',
          { class: 'sched-agenda__empty' },
          t('No agenda yet. Add the topics, with their minutes and who leads each.')
        )
      )
    }
  }

  function agendaRow(entry, index) {
    const row = h('li', { class: 'sched-item', dataset: { index: String(index) } })
    const grip = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--sm btn--icon btn--quiet sched-item__grip',
        'aria-label': t('Move {item} (Alt + arrow keys)', { item: entry.title || t('item') }),
        title: t('Drag to reorder')
      },
      icon('grip')
    )
    grip.addEventListener('keydown', (event) => {
      if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
      event.preventDefault()
      const to = index + (event.key === 'ArrowUp' ? -1 : 1)
      if (to < 0 || to >= state.agenda.length) return
      move(index, to)
      agendaList.children[to]?.querySelector('.sched-item__grip')?.focus()
    })
    row.draggable = true
    row.addEventListener('dragstart', (event) => {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', String(index))
      row.classList.add('is-dragging')
    })
    row.addEventListener('dragend', () => row.classList.remove('is-dragging'))
    row.addEventListener('dragover', (event) => {
      event.preventDefault()
      row.classList.add('is-target')
    })
    row.addEventListener('dragleave', () => row.classList.remove('is-target'))
    row.addEventListener('drop', (event) => {
      event.preventDefault()
      row.classList.remove('is-target')
      const from = Number(event.dataTransfer.getData('text/plain'))
      if (Number.isInteger(from) && from !== index) move(from, index)
    })

    const number = h('span', { class: 'sched-item__n mono' }, String(index + 1))
    const name = h('input', {
      class: 'input input--sm sched-item__title',
      type: 'text',
      placeholder: t('Topic'),
      'aria-label': t('Item {number}', { number: index + 1 })
    })
    name.value = entry.title
    agendaHeld.watch(name, TEXT.agendaTitle)
    agendaFields.push(name)
    name.addEventListener('input', () => {
      entry.title = name.value
      state.agendaTouched = true
    })
    name.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      if (index === state.agenda.length - 1 && state.agenda.length < MAX_AGENDA) addItem.click()
    })
    const minutes = h('input', {
      class: 'input input--sm input--mono sched-item__min',
      type: 'number',
      min: '0',
      max: '240',
      step: '1',
      'aria-label': t('Minutes for item {number}', { number: index + 1 })
    })
    minutes.value = String(entry.minutes)
    minutes.addEventListener('input', () => {
      const value = Math.max(0, Math.min(240, Math.round(Number(minutes.value) || 0)))
      entry.minutes = value
      state.agendaTouched = true
      const total = agendaMinutes(state.agenda)
      agendaTotal.textContent = t('{total} of {length} min', { total, length: state.minutes })
      agendaTotal.classList.toggle('is-over', total > state.minutes)
    })
    const owner = uiSelect({
      label: t('Who leads it'),
      className: 'input input--sm input--select sched-item__owner'
    })
    const owners = [{ value: '', label: t('Anyone') }]
    owners.push(
      ...each(listOf(roomMembers(state.roomId)).slice(0, 500), (member) => {
        const key = textOf(member.key, 300)
        if (!key) return null
        const name = textOf(member.name, 100)
        const tag = textOf(member.tag, 20)
        const look = Number.isInteger(member.look) ? member.look : 0
        return {
          value: key,
          label: member.me ? t('You') : name || '#' + tag,
          // no photo: a click there is a pick
          icon: () => avatar({ name: name || tag, look, size: 20 })
        }
      })
    )
    if (entry.owner && !owners.some((one) => one.value === entry.owner)) {
      owners.push({ value: entry.owner, label: '#' + entry.owner.slice(0, 4) })
    }
    owner.setOptions(owners)
    owner.value = entry.owner || ''
    owner.addEventListener('change', () => {
      entry.owner = owner.value || null
      state.agendaTouched = true
    })
    const notesToggle = h(
      'button',
      {
        type: 'button',
        class:
          'btn btn--sm btn--icon btn--quiet sched-item__more' + (entry.notes ? ' has-notes' : ''),
        'aria-label': t('Notes for this item'),
        'aria-expanded': String(!!entry.open),
        title: t('Notes')
      },
      icon('edit')
    )
    const remove = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--sm btn--icon btn--quiet sched-item__remove',
        'aria-label': t('Remove {item}', { item: entry.title || t('item') }),
        title: t('Remove')
      },
      icon('x')
    )
    remove.addEventListener('click', () => {
      state.agenda.splice(index, 1)
      state.agendaTouched = true
      paintAgenda()
    })
    const line = h(
      'div',
      { class: 'sched-item__line' },
      grip,
      number,
      name,
      h('label', { class: 'sched-item__min-wrap' }, minutes, h('span', {}, t('min'))),
      owner,
      notesToggle,
      remove
    )
    row.append(line)
    if (entry.open) {
      const notes = h('textarea', {
        class: 'input input--sm sched-item__notes',
        rows: '2',
        placeholder: t('Notes, links, what to prepare'),
        'aria-label': t('Notes for item {number}', { number: index + 1 })
      })
      notes.value = entry.notes
      agendaHeld.watch(notes, TEXT.agendaNotes)
      agendaFields.push(notes)
      notes.addEventListener('input', () => {
        entry.notes = notes.value
        state.agendaTouched = true
      })
      row.append(notes)
    }
    notesToggle.addEventListener('click', () => {
      entry.open = !entry.open
      paintAgenda()
      if (entry.open) agendaList.children[index]?.querySelector('textarea')?.focus()
    })
    return row
  }

  function move(from, to) {
    const [entry] = state.agenda.splice(from, 1)
    state.agenda.splice(to, 0, entry)
    state.agendaTouched = true
    paintAgenda()
  }

  // Open tasks from the room's earlier meetings, to carry into this agenda
  function askOpenTasks() {
    if (!state.roomId) return
    const roomId = state.roomId
    const off = bus.on(
      'tasks',
      safely((message) => {
        if (message.roomId !== roomId) return
        off()
        const tasks = listOf(message.tasks)
          .filter((task) => task && typeof task === 'object' && !task.done)
          .slice(0, 10)
        if (tasks.length === 0 || roomId !== state.roomId) return
        const button = h(
          'button',
          { type: 'button', class: 'btn btn--sm sched-carry__btn' },
          icon('plus'),
          tasks.length === 1
            ? t('Add 1 open task')
            : t('Add {count} open tasks', { count: tasks.length })
        )
        button.addEventListener(
          'click',
          safely(() => {
            for (const task of tasks) {
              if (state.agenda.length >= MAX_AGENDA) break
              const text = (
                textOf(task.title, 100) ||
                textOf(task.text, 100) ||
                textOf(task.task, 100)
              ).slice(0, 100)
              if (!text) continue
              const entry = newItem(t('Follow up: {task}', { task: text }), 5)
              const owner = typeof task.owner === 'string' && /^[0-9a-f]{64}$/.test(task.owner)
              if (owner) entry.owner = task.owner
              state.agenda.push(entry)
            }
            state.agendaTouched = true
            carry.hidden = true
            paintAgenda()
          })
        )
        carry.replaceChildren(h('span', {}, t('From earlier meetings in this room')), button)
        carry.hidden = false
      })
    )
    setTimeout(off, 5000)
    bus.send('get-tasks', { roomId, open: true })
  }
}
