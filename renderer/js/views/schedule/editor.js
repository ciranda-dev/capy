// Scheduling a meeting in a dialog: one time, or (find a time) 2 to 8 times proposed to the room
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import { disclosure } from '../../ui/disclosure.js'
import { h } from '../chat/dom.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'
import { showMenu } from '../chat/popups.js'
import { t } from '../../i18n.js'
import { attempt, each, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { myZone, cityOf, listedRooms, repeats } from './state.js'
import {
  TEMPLATES,
  LENGTHS,
  TIME,
  templateOf,
  dateOr,
  zoneOr,
  minutesOf,
  roomLabel,
  initialState,
  newItem,
  select,
  labelled,
  lengthName,
  zones,
  weekdayOf,
  plusDays,
  shortDate,
  proposeSummaryOf,
  summaryOf,
  instantOf
} from './editor-fields.js'

export { lengthName, instantOf }
import { agendaEditor } from './editor-agenda.js'
import { slotsEditor } from './editor-slots.js'
import { repeatEditor } from './editor-repeat.js'

let open = null // the dialog on screen: { modal, ref, fail(message) }
let nextRef = 0

export function mountEditor() {
  bus.on(
    'meeting-scheduled',
    safely(({ ref }) => {
      if (open && open.ref === ref) open.modal.close()
    })
  )
  bus.on(
    'times-proposed',
    safely(({ ref }) => {
      if (open && open.ref === ref) open.modal.close()
    })
  )
  bus.on(
    'error',
    safely(({ request, message }) => {
      if (!open) return
      if (['schedule-meeting', 'edit-meeting', 'edit-occurrence'].includes(request)) {
        open.fail(message)
      }
      if (request === 'propose-times') open.fail(message, { propose: true })
    })
  )
}

// opts: { roomId, date } new (no roomId: pick one); { roomId, meeting, item } edit; { mode: 'propose', seed }
export function openEditor(opts = {}) {
  const made = { modal: null }
  try {
    drawEditor(opts && typeof opts === 'object' ? opts : {}, made)
  } catch (err) {
    // no half-built dialog stays up, and no veil with nothing in it
    report(err)
    open = null
    attempt(() => made.modal?.close())
    attempt(() => {
      const gone = new Modal({ label: t("This part couldn't be shown.") })
      const close = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Close'))
      close.addEventListener('click', () => gone.close())
      gone.open(brokenItem('div', 'sched-detail__broken'), close)
    })
  }
}

function drawEditor(opts, made) {
  const editing = opts.meeting && typeof opts.meeting === 'object' ? opts.meeting : null
  const item = opts.item && typeof opts.item === 'object' ? opts.item : null
  opts = { ...opts, roomId: textOf(opts.roomId, 300) || null, meeting: editing, item }
  const state = initialState(opts)
  const ref = 'edit:' + ++nextRef
  let sending = false // the room was asked; the button waits for its word
  if (!editing && opts.mode === 'propose') {
    state.mode = 'propose'
    state.slots = [
      { date: state.date, time: state.time },
      { date: plusDays(state.date, 1), time: state.time }
    ]
  }

  const modal = new Modal({
    label: editing ? t('Edit meeting') : t('Schedule a meeting'),
    onClose: () => {
      if (open?.ref === ref) open = null
    }
  })
  made.modal = modal
  modal.dialog.classList.add('sched-dialog')

  const error = h('p', { class: 'input-hint is-invalid modal__error', role: 'alert' })
  // The button keeps the width of its longest label, so the row beside it doesn't move
  const submitLabel = fitLabel(
    editing
      ? [t('Save'), t('Saving…')]
      : [t('Schedule'), t('Scheduling…'), t('Propose times'), t('Proposing…')]
  )
  const submit = h('button', { type: 'submit', class: 'btn btn--primary' })
  submit.append(submitLabel.element)
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  cancel.addEventListener('click', () => modal.close())

  const scope = editing && repeats(editing) && item ? scopeControl() : null
  const templates = editing ? null : templateRow()
  const title = h('input', {
    class: 'input input--lg sched-title',
    id: 'sched-title',
    type: 'text',
    placeholder: t('{template} title', { template: TEMPLATES[templateOf(state.template)].label }),
    autocomplete: 'off',
    autofocus: true,
    'aria-label': t('Title')
  })
  title.value = state.title
  const titleHeld = limitField(title, TEXT.meetingTitle)
  title.addEventListener('input', () => {
    state.title = title.value
    state.titleTouched = true
    paint()
  })

  const roomField = !opts.roomId ? roomSelect() : null
  const dateInput = h('input', {
    class: 'input input--mono sched-input',
    type: 'date',
    'aria-label': t('Date')
  })
  dateInput.value = state.date
  dateInput.addEventListener('input', () => {
    if (!dateOr(dateInput.value, '')) return
    state.date = dateInput.value
    paint()
  })
  const timeInput = h('input', {
    class: 'input input--mono sched-input',
    type: 'time',
    'aria-label': t('Start time')
  })
  timeInput.value = state.time
  timeInput.addEventListener('input', () => {
    if (!TIME.test(timeInput.value)) return
    state.time = timeInput.value
    paint()
  })
  const lengthSelect = select(
    t('Length'),
    [...new Set([...LENGTHS, state.minutes])].sort((a, b) => a - b).map((n) => [n, lengthName(n)]),
    state.minutes,
    (value) => {
      state.minutes = minutesOf(value, state.minutes)
      paint()
    }
  )
  const zoneSelect = select(
    t('Time zone'),
    zones().map((tz) => [
      tz,
      tz === myZone() ? t('{city} (yours)', { city: cityOf(tz) }) : tz.replace(/_/g, ' ')
    ]),
    state.tz,
    (value) => {
      state.tz = zoneOr(value, state.tz)
      paint()
    }
  )

  const description = h('textarea', {
    class: 'input sched-description',
    rows: '2',
    placeholder: t('Add a description, a link or what to prepare'),
    'aria-label': t('Description')
  })
  description.value = state.description
  const descriptionHeld = limitField(description, TEXT.meetingDescription)
  description.addEventListener('input', () => {
    state.description = description.value
  })

  const agendaBox = agendaEditor(state)
  const summary = h('p', { class: 'sched-summary' })

  const zoneSummary = h('span', { class: 'sched-fold__label' })
  const zoneFold = disclosure({
    summary: zoneSummary,
    className: 'sched-fold sched-fold--zone',
    body: h('div', { class: 'sched-row sched-row--zone' }, labelled(t('Time zone'), zoneSelect))
  })
  const lengthLabel = labelled(t('Length'), lengthSelect)
  const whenRow = h(
    'div',
    { class: 'sched-row' },
    labelled(t('Date'), dateInput),
    labelled(t('Start|time'), timeInput),
    lengthLabel
  )
  const whenBlock = h('div', { class: 'sched-when' }, whenRow, zoneFold.element)
  // a proposal doesn't repeat: the meeting the pick makes can be edited
  const mode = editing ? null : modeControl()
  const slots = slotsEditor(state, ref, paint)
  const repeat = repeatEditor(state, { zoneSummary, paint })

  const destroy = editing ? cancelButton() : null
  const form = h(
    'form',
    { class: 'modal__form sched-form' },
    modalHead(
      editing ? t('Edit meeting') : t('Schedule a meeting'),
      editing
        ? t('Everyone in {room} sees the change.', { room: roomLabel(state.roomId) })
        : opts.roomId
          ? t('In {room}: everyone in the room sees it and can answer.', {
              room: roomLabel(opts.roomId)
            })
          : t('In one of your rooms: everyone in it sees it and can answer.')
    ),
    scope,
    templates,
    h('div', { class: 'sched-field' }, title, titleHeld.note),
    roomField,
    mode,
    whenBlock,
    slots.element,
    repeat.element,
    summary,
    h('div', { class: 'sched-field' }, description, descriptionHeld.note),
    agendaBox.element,
    error,
    modalActions(destroy ? h('div', { class: 'actions__start' }, destroy) : null, cancel, submit)
  )
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    attempt(save)
  })

  paint()
  modal.open(form)
  open = {
    modal,
    ref,
    fail(message, { propose = false } = {}) {
      submit.disabled = false
      sending = false
      submitLabel.show(editing ? t('Save') : propose ? t('Propose times') : t('Schedule'))
      error.textContent = propose
        ? t('Couldn’t propose: {reason}', { reason: t(textOf(message, 300)) })
        : t("Couldn't save: {error}", { error: t(textOf(message, 300)) })
    }
  }
  agendaBox.askOpenTasks()

  function modeControl() {
    const group = h('div', {
      class: 'seg sched-mode',
      role: 'radiogroup',
      'aria-label': t('When')
    })
    for (const [value, label] of [
      ['one', t('One time')],
      ['propose', t('Propose times')]
    ]) {
      const button = h(
        'button',
        { type: 'button', role: 'radio', class: 'seg__item sched-mode__btn' },
        label
      )
      button.dataset.value = value
      button.addEventListener(
        'click',
        safely(() => setMode(value))
      )
      button.addEventListener(
        'keydown',
        safely((event) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
          event.preventDefault()
          setMode(state.mode === 'one' ? 'propose' : 'one')
          group.querySelector('[aria-checked="true"]')?.focus()
        })
      )
      group.append(button)
    }
    return group
  }

  // Switching back to One time keeps the first time's date and start in the ordinary fields
  function setMode(value) {
    if (state.mode === value) return
    if (value === 'one') {
      const first = state.slots[0]
      if (first && dateOr(first.date, '') && TIME.test(first.time)) {
        state.date = first.date
        state.time = first.time
        dateInput.value = state.date
        timeInput.value = state.time
      }
    } else if (!state.slotsTouched) {
      state.slots = [
        { date: state.date, time: state.time },
        { date: plusDays(state.date, 1), time: state.time }
      ]
    }
    state.mode = value
    paint()
  }

  function scopeControl() {
    const group = h('div', {
      class: 'seg sched-scope',
      role: 'radiogroup',
      'aria-label': t('Change')
    })
    for (const [value, label] of [
      ['this', t('This one, {date}', { date: shortDate(item.occurrence) })],
      ['all', t('All of them')]
    ]) {
      const button = h(
        'button',
        { type: 'button', role: 'radio', class: 'seg__item sched-scope__btn' },
        label
      )
      button.addEventListener(
        'click',
        safely(() => {
          if (state.scope === value) return
          Object.assign(state, initialState({ ...opts, scope: value }))
          title.value = state.title
          dateInput.value = state.date
          timeInput.value = state.time
          description.value = state.description
          paint()
        })
      )
      button.dataset.value = value
      group.append(button)
    }
    return group
  }

  function templateRow() {
    const row = h('div', {
      class: 'sched-templates',
      role: 'radiogroup',
      'aria-label': t('Start from')
    })
    for (const [id, template] of Object.entries(TEMPLATES)) {
      const button = h(
        'button',
        { type: 'button', role: 'radio', class: 'sched-template', dataset: { template: id } },
        h('span', { class: 'sched-template__icon' }, icon(template.icon)),
        h('span', { class: 'sched-template__name' }, template.label),
        h(
          'span',
          { class: 'sched-template__meta' },
          lengthName(template.minutes) +
            (template.agenda.length
              ? ' · ' +
                (template.agenda.length === 1
                  ? t('1 item')
                  : t('{count} items', { count: template.agenda.length }))
              : '')
        )
      )
      button.addEventListener(
        'click',
        safely(() => applyTemplate(id))
      )
      row.append(button)
    }
    return row
  }

  function applyTemplate(id) {
    const template = TEMPLATES[id]
    const previous = TEMPLATES[templateOf(state.template)]
    state.template = id
    if (!state.titleTouched || !state.title.trim() || state.title === previous.label) {
      state.title = template.label
      state.titleTouched = false
      title.value = state.title
    }
    state.minutes = template.minutes
    state.freq = template.freq
    state.days = template.freq === 'weekly' ? [weekdayOf(state.date)] : []
    if (!state.agendaTouched || state.agenda.length === 0) {
      state.agenda = template.agenda.map(([name, minutes]) => newItem(name, minutes))
      state.agendaTouched = false
    }
    lengthSelect.setOptions(
      [...new Set([...LENGTHS, state.minutes])]
        .sort((a, b) => a - b)
        .map((n) => ({ value: String(n), label: lengthName(n) }))
    )
    paint()
  }

  function roomSelect() {
    const list = each(listedRooms(), (room) => {
      const id = textOf(room.id, 300)
      return id ? { id, name: textOf(room.name, 100) || t('a room') } : null
    })
    if (!state.roomId && list[0]) state.roomId = list[0].id
    const field = select(
      t('Room'),
      list.map((room) => [room.id, room.name]),
      state.roomId,
      (value) => {
        state.roomId = value
        agendaBox.paint()
        agendaBox.askOpenTasks()
      }
    )
    return h('div', { class: 'sched-row' }, labelled(t('Room'), field))
  }

  function cancelButton() {
    const button = h(
      'button',
      { type: 'button', class: 'btn btn--danger sched-destroy' },
      icon('trash'),
      t('Cancel meeting')
    )
    button.addEventListener(
      'click',
      safely(() => {
        const roomId = state.roomId
        const meetingId = editing.id
        const all = () => {
          bus.send('cancel-meeting', { roomId, meetingId })
          modal.close()
        }
        if (!repeats(editing) || !item) return all()
        showMenu(
          button,
          [
            {
              label: t('Cancel {date} only', { date: shortDate(item.occurrence) }),
              run: () => {
                bus.send('cancel-meeting', { roomId, meetingId, occurrence: item.occurrence })
                modal.close()
              }
            },
            { label: t('Cancel every one'), danger: true, run: all }
          ],
          { y: button.getBoundingClientRect().top - 96 }
        )
      })
    )
    return button
  }

  // Each part draws on its own: one that fails is reported and the rest of the dialog goes on
  function paint() {
    attempt(paintFields)
    attempt(repeat.paint)
    attempt(agendaBox.paint)
    attempt(paintMode)
    const proposing = state.mode === 'propose'
    const ready = proposing
      ? state.title.trim().length > 0 && !!state.roomId && slots.ready()
      : state.title.trim().length > 0 && !!state.date && !!state.time && !!state.roomId
    if (!sending) {
      submit.disabled = !ready || !fitsAll()
      submitLabel.show(editing ? t('Save') : proposing ? t('Propose times') : t('Schedule'))
    }
    submit.title = proposing && !ready ? t('Add a title and at least two times') : ''
    error.textContent = ''
    summary.replaceChildren(
      ...attempt(() => (proposing ? proposeSummaryOf(state) : summaryOf(state)), [icon('clock')])
    )
  }

  function paintMode() {
    if (!mode) return
    const proposing = state.mode === 'propose'
    for (const button of mode.children) {
      const on = button.dataset.value === state.mode
      button.setAttribute('aria-checked', String(on))
      button.tabIndex = on ? 0 : -1
    }
    whenBlock.hidden = proposing
    slots.element.hidden = !proposing
    if (proposing) {
      repeat.element.hidden = true
      if (lengthLabel.parentElement !== slots.row) slots.row.append(lengthLabel)
      if (zoneFold.element.parentElement !== slots.zone) slots.zone.append(zoneFold.element)
      slots.paint()
    } else {
      if (lengthLabel.parentElement !== whenRow) whenRow.append(lengthLabel)
      if (zoneFold.element.parentElement !== whenBlock) whenBlock.append(zoneFold.element)
    }
  }

  function paintFields() {
    const single = state.scope === 'this'
    if (scope) {
      for (const button of scope.children) {
        const on = button.dataset.value === state.scope
        button.classList.toggle('is-on', on)
        button.setAttribute('aria-checked', String(on))
      }
    }
    if (templates) {
      for (const button of templates.children) {
        const on = button.dataset.template === state.template
        button.classList.toggle('is-on', on)
        button.setAttribute('aria-checked', String(on))
      }
    }
    title.placeholder = t('{template} title', {
      template: TEMPLATES[templateOf(state.template)].label
    })
    const lengths = [...new Set([...LENGTHS, state.minutes])].sort((a, b) => a - b)
    lengthSelect.setOptions(lengths.map((n) => ({ value: String(n), label: lengthName(n) })))
    lengthSelect.value = String(state.minutes)
    repeat.element.hidden = single
    zoneSelect.disabled = single
  }

  function fitsAll() {
    return titleHeld.ok() && descriptionHeld.ok() && agendaBox.held.ok()
  }

  function save() {
    if (submit.disabled || !fitsAll()) return
    if (state.mode === 'propose') return propose()
    const agenda = agendaToSave()
    const meeting = {
      title: state.title.trim(),
      description: state.description.trim(),
      date: state.date,
      time: state.time,
      tz: state.tz,
      minutes: state.minutes,
      repeat: {
        freq: state.freq,
        days: state.freq === 'weekly' || state.freq === 'biweekly' ? state.days : [],
        until: state.freq === 'none' ? null : state.until
      },
      agenda,
      template: state.template
    }
    submit.disabled = true
    sending = true
    submitLabel.show(editing ? t('Saving…') : t('Scheduling…'))
    if (!editing) {
      bus.send('schedule-meeting', { roomId: state.roomId, ref, meeting })
      // The room never says yes or no: the button comes back instead of saying "Scheduling…"
      setTimeout(() => {
        if (open?.ref === ref && submit.disabled) open.fail('The room did not answer')
      }, 20000)
      return
    }
    if (state.scope === 'this') {
      // Only what differs from the series goes in the occurrence's change
      const change = {}
      if (state.date !== item.occurrence || state.time !== editing.time) {
        change.date = state.date
        change.time = state.time
      }
      if (state.minutes !== editing.minutes) change.minutes = state.minutes
      if (meeting.title !== editing.title) change.title = meeting.title
      if (meeting.description !== editing.description) change.description = meeting.description
      if (JSON.stringify(agenda) !== JSON.stringify(editing.agenda)) change.agenda = agenda
      if (Object.keys(change).length > 0) {
        bus.send('edit-occurrence', {
          roomId: state.roomId,
          meetingId: editing.id,
          occurrence: item.occurrence,
          change
        })
      }
    } else {
      bus.send('edit-meeting', { roomId: state.roomId, meetingId: editing.id, meeting })
    }
    modal.close()
  }

  function propose() {
    if (!slots.ready()) return
    const proposal = {
      title: state.title.trim(),
      description: state.description.trim(),
      tz: state.tz,
      minutes: state.minutes,
      repeat: { freq: 'none', days: [], until: null },
      agenda: agendaToSave(),
      template: state.template,
      slots: state.slots.map(({ date, time }) => ({ date, time }))
    }
    submit.disabled = true
    sending = true
    submitLabel.show(t('Proposing…'))
    bus.send('propose-times', { roomId: state.roomId, ref, proposal })
    setTimeout(() => {
      if (open?.ref === ref && submit.disabled) {
        open.fail('The room did not answer', { propose: true })
      }
    }, 20000)
  }

  function agendaToSave() {
    return state.agenda
      .filter((entry) => entry.title.trim())
      .map(({ id, title: name, minutes, owner, notes }) => ({
        id,
        title: name.trim(),
        minutes,
        owner: owner || null,
        notes: notes.trim()
      }))
  }
}
