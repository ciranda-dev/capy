// The tasks panel, opened from the header like Members: what someone has to do after the room's
// calls, open ones first and done ones folded away at the end.
import * as bus from '../../bus.js'
// still loaded here, so every module loads in the order it did
import '../../events.js'
import { getMe } from '../../me.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
// still loaded here, so every module loads in the order it did
import '../call/insights.js'
import { h, iconButton, personAvatar } from './dom.js'
import { showMenu } from './popups.js'
import { nameOf } from './state.js'
import { attempt, each, listOf, numberOf, report, safely, textOf, within } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { onChange as onFound } from '../../found.js'
import { waitingLine, preparingLine, onPreparing } from './found-waiting.js'
// still loaded here, so every module loads in the order it did
import '../../ai.js'
import { TEXT } from '../../limits.js'
import { limitField, limitWrap } from '../../ui/limit.js'
// still loaded here, so every module loads in the order it did
import '../../ui/toast.js'
import '../../export.js'
import '../schedule/state.js'
import { shortDay, fromLink } from './task-meta.js'
import { exportMenu } from './task-export.js'
import { dupes, forgetDupes, comparable, lookForDupes, dupesView } from './task-dupes.js'

let ui = null
export let room = null
let mine = false // the Mine filter
let showDone = false
let editing = null // { id, field: 'title' | 'due' } while a task is being changed in place

export function mountTasks(element, { close }) {
  const title = h('h2', { class: 'members__title' }, t('Tasks'))
  const count = h('span', { class: 'members__count' })
  const closeButton = iconButton('x', t('Close tasks'))
  // the room's tasks to a file; there only while the room has one
  const exportButton = iconButton('download', t('Export tasks'), {
    class: 'btn btn--sm btn--icon btn--quiet tasks__export',
    title: t('Export'),
    'aria-haspopup': 'menu',
    hidden: true
  })
  exportButton.addEventListener(
    'click',
    safely(() => exportMenu(exportButton, mine, showDone))
  )
  const all = h(
    'button',
    { type: 'button', class: 'chip chip--btn tasks__filter', 'aria-pressed': 'true' },
    t('All')
  )
  const just = h(
    'button',
    { type: 'button', class: 'chip chip--btn tasks__filter', 'aria-pressed': 'false' },
    t('Mine')
  )
  const input = h('input', {
    class: 'input__control tasks__input',
    type: 'text',
    placeholder: t('Add a task…'),
    'aria-label': t('New task')
  })
  const plus = icon('plus')
  plus.classList.add('input__icon')
  const add = h('form', { class: 'input tasks__add' }, plus, input)
  const addLimit = h('span', { class: 'tasks__limit' })
  const held = limitField(input, TEXT.taskTitle, addLimit)
  const list = h('div', { class: 'tasks__list' })
  // always there, so nothing moves when it can be used
  const find = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--quiet tasks__find', title: t('Find duplicates') },
    icon('sparkle'),
    h('span', { class: 'tasks__find-label' }, t('Find duplicates'))
  )
  find.addEventListener(
    'click',
    safely(() => lookForDupes(room, draw))
  )
  element.replaceChildren(
    h('div', { class: 'members__head' }, title, count, exportButton, closeButton),
    h('div', { class: 'tasks__filters', role: 'group', 'aria-label': t('Show') }, all, just, find),
    add,
    addLimit,
    list,
    h(
      'p',
      { class: 'members__note' },
      t('Tasks people add land here. Everyone in the room sees changes.')
    )
  )
  closeButton.addEventListener('click', close)
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !editing) close()
  })
  for (const [button, value] of [
    [all, false],
    [just, true]
  ]) {
    button.addEventListener(
      'click',
      safely(() => {
        mine = value
        all.setAttribute('aria-pressed', String(!mine))
        just.setAttribute('aria-pressed', String(mine))
        draw()
      })
    )
  }
  add.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      const text = input.value.trim()
      if (!text || !room || !held.ok()) return
      // Added by me, for me until someone says otherwise
      bus.send('set-task', { roomId: room.id, task: { title: text, owner: getMe()?.key || '' } })
      input.value = ''
      held.paint()
    })
  )
  ui = { element, count, list, input, find, exportButton }
  // what the AI found in a call came, or was added or sent away, on this computer
  onFound(safely(() => room && !editing && draw()))
  // …or is being looked for after a call, by itself
  onPreparing(() => room && !editing && draw())
}

// The room's open tasks, soonest due first; rejects when the worker never answers
export function openTasks(roomId) {
  const answer = bus.once('tasks', (message) => message?.roomId === roomId && message.open)
  bus.send('get-tasks', { roomId, open: true })
  return within(answer, 15000, 'The tasks did not come').then((message) => listOf(message.tasks))
}

export function focusTasks() {
  ui?.input.focus()
}

// Sends only what changes
function change(task, fields) {
  bus.send('set-task', { roomId: room.id, task: { id: task.id, ...fields } })
}

// The room's tasks changed, or another room opened. A task being changed in place keeps its
// field: the list catches up once it's done
export function renderTasks(next) {
  try {
    const same = next === room
    room = next
    if (same && editing && ui?.list.contains(document.activeElement)) return
    editing = same ? editing : null
    if (!same) forgetDupes()
    draw()
  } catch (err) {
    report(err)
  }
}

// The panel's body: a throw outside the rows keeps what the panel had (a line when it had none)
function draw() {
  try {
    drawTasks()
  } catch (err) {
    report(err)
    if (ui && ui.list.children.length === 0) ui.list.append(brokenItem('div', 'members__empty'))
  }
}

const brokenRow = () => brokenItem('div', 'task')

function drawTasks() {
  if (!ui || !room) return
  ui.exportButton.hidden =
    room.secure || !listOf(room.tasks).some((task) => task && typeof task === 'object')
  const me = getMe()
  const shown = listOf(room.tasks).filter(
    (task) => task && typeof task === 'object' && (!mine || task.owner === me?.key)
  )
  const open = shown.filter((task) => !task.done)
  const done = shown.filter((task) => task.done)
  ui.count.textContent = open.length === 1 ? t('1 open') : t('{count} open', { count: open.length })
  // The AI's tasks waiting on this computer, for the room's calls: not those the room has
  const waiting = waitingLine(room, 'task', (callId) => ({
    tasks: listOf(room.tasks).filter((task) => task && task.callId === callId)
  }))
  ui.find.disabled = comparable(room).length < 2 || dupes?.state === 'looking'
  const top = [
    attempt(() => preparingLine(room), null),
    waiting,
    attempt(() => dupesView(room, draw), null)
  ].filter(Boolean)
  if (shown.length === 0) {
    ui.list.replaceChildren(
      ...[
        ...top,
        h(
          'p',
          { class: 'members__empty' },
          mine
            ? t('Nothing is yours here. Tasks assigned to you show up in this list.')
            : t('No tasks yet. Add one above, mark one in a call, or add one the AI found.')
        )
      ].filter(Boolean)
    )
    return
  }
  const rows = [...top, ...each(open, row, brokenRow)]
  if (done.length > 0) {
    // a row that is its check's label: ticked while the done ones show
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'check-row tasks__done-toggle',
        'aria-expanded': String(showDone)
      },
      h(
        'span',
        { class: 'check' + (showDone ? ' is-on' : ''), 'aria-hidden': 'true' },
        icon('check')
      ),
      t('Done|tasks'),
      h('span', { class: 'tasks__done-count mono' }, String(done.length))
    )
    toggle.addEventListener(
      'click',
      safely(() => {
        showDone = !showDone
        draw()
      })
    )
    rows.push(toggle)
    if (showDone) rows.push(...each(done, row, brokenRow))
  }
  ui.list.replaceChildren(...rows)
  ui.list.querySelector('.task__edit')?.focus()
}

function row(task) {
  const name = textOf(task.title, 300)
  const box = h(
    'button',
    {
      type: 'button',
      class: 'check task__box',
      role: 'checkbox',
      'aria-checked': String(!!task.done),
      'aria-label': task.done
        ? t('Mark as not done: {task}', { task: name })
        : t('Mark as done: {task}', { task: name })
    },
    icon('check')
  )
  box.addEventListener(
    'click',
    safely(() => change(task, { done: !task.done }))
  )

  const title =
    editing?.id === task.id && editing.field === 'title'
      ? editor(name, (text) => text && text !== task.title && change(task, { title: text }))
      : h('button', { type: 'button', class: 'task__title', title: t('Rename') }, name)
  if (!title.classList.contains('limit-wrap')) {
    title.addEventListener(
      'click',
      safely(() => edit(task, 'title'))
    )
  }

  const more = iconButton('more', t('More for this task'), {
    class: 'btn btn--sm btn--icon btn--quiet task__more'
  })
  more.addEventListener(
    'click',
    safely(() =>
      showMenu(
        more,
        [
          { label: t('Rename'), run: () => edit(task, 'title') },
          { label: t('Assign…'), run: () => setTimeout(() => assign(task, more)) },
          {
            label: task.dueAt || task.due ? t('Change the due day') : t('Set a due day'),
            run: () => edit(task, 'due')
          },
          { label: t('Delete task'), danger: true, run: () => change(task, { deleted: true }) }
        ],
        { align: 'end' }
      )
    )
  )

  const meta = h(
    'div',
    { class: 'task__meta' },
    ownerChip(task),
    dueChip(task),
    fromLink(room, task)
  )
  return h(
    'div',
    { class: 'task' + (task.done ? ' task--done' : ''), dataset: { id: textOf(task.id, 200) } },
    box,
    h('div', { class: 'task__body' }, title, meta),
    more
  )
}

// Who it's for: a member, a name as said in the call (not someone in the room), or nobody
function ownerChip(task) {
  const owner = typeof task.owner === 'string' ? task.owner : ''
  const member = owner ? room.members.get(owner) : null
  const me = getMe()
  let chip
  if (member || (me && owner === me.key)) {
    const person = member || me
    chip = h(
      'button',
      {
        type: 'button',
        class: 'chip chip--btn chip--accent task__chip task__owner',
        title: t('Assign')
      },
      personAvatar({
        key: person.key,
        name: person.name || person.tag,
        look: person.look ?? 0,
        size: 18
      }),
      person.me || owner === me?.key ? t('You') : nameOf(room, owner)
    )
  } else if (owner) {
    chip = h(
      'button',
      {
        type: 'button',
        class: 'chip chip--btn task__chip task__owner task__owner--said',
        title: t('Named in the call, not someone in this room. Assign')
      },
      icon('user'),
      textOf(owner, 200)
    )
  } else {
    chip = h(
      'button',
      { type: 'button', class: 'chip chip--btn task__chip task__chip--empty' },
      icon('user'),
      t('Assign')
    )
  }
  chip.addEventListener(
    'click',
    safely(() => assign(task, chip))
  )
  return chip
}

function assign(task, anchor) {
  const me = getMe()
  const text = (name) => (typeof name === 'string' ? name : '')
  const people = [...room.members.values()]
    .filter((person) => person && typeof person === 'object')
    .sort(
      (a, b) =>
        Number(b.me) - Number(a.me) || attempt(() => text(a.name).localeCompare(text(b.name)), 0)
    )
  showMenu(anchor, [
    ...people.map((person) => ({
      label:
        person.me || person.key === me?.key
          ? t('{name} (you)', { name: person.name || t('You') })
          : person.name || '#' + person.tag,
      hint: '#' + person.tag,
      run: () => change(task, { owner: person.key })
    })),
    { label: t('Nobody'), run: () => change(task, { owner: '' }) }
  ])
}

// When it's due: the day, red once it's past; the words said in the call when there's no day
function dueChip(task) {
  const dueAt = numberOf(task.dueAt, 0)
  const due = textOf(task.due, 100)
  if (editing?.id === task.id && editing.field === 'due') {
    const input = h('input', {
      type: 'date',
      class: 'input input--sm task__edit task__edit--date',
      'aria-label': t('Due day'),
      value: dueAt ? isoDay(dueAt) : ''
    })
    const done = () => {
      if (editing?.id !== task.id) return
      editing = null
      draw()
    }
    input.addEventListener(
      'change',
      safely(() => {
        const [year, month, day] = input.value.split('-').map(Number)
        if (!year) return
        const end = new Date(year, month - 1, day, 23, 59, 59, 999)
        editing = null
        change(task, { due: shortDay(end.getTime()), dueAt: end.getTime() })
      })
    )
    input.addEventListener(
      'keydown',
      safely((event) => {
        if (event.key === 'Escape') done()
      })
    )
    input.addEventListener('blur', () => setTimeout(safely(done), 150))
    const clear = h(
      'button',
      { type: 'button', class: 'chip chip--btn task__chip task__chip--empty' },
      t('No day')
    )
    clear.addEventListener('mousedown', (event) => event.preventDefault())
    clear.addEventListener(
      'click',
      safely(() => {
        editing = null
        change(task, { due: '', dueAt: 0 })
      })
    )
    return h('span', { class: 'task__due-edit' }, input, clear)
  }
  if (!dueAt && !due) return null
  const overdue = !task.done && dueAt > 0 && dueAt < Date.now()
  const label = dueAt ? shortDay(dueAt) : due
  const chip = h(
    'button',
    {
      type: 'button',
      class:
        'chip chip--btn task__chip task__due' +
        (task.done ? '' : overdue ? ' chip--danger task__due--late' : ' chip--warn'),
      title: overdue ? t('Overdue. Change the due day') : t('Change the due day')
    },
    icon('due'),
    overdue ? t('{day} · overdue', { day: label }) : label
  )
  chip.addEventListener(
    'click',
    safely(() => edit(task, 'due'))
  )
  return chip
}

function edit(task, field) {
  editing = { id: task.id, field }
  draw()
  // The day picker opens at once, on the same click
  if (field === 'due') {
    try {
      ui.list.querySelector('.task__edit--date')?.showPicker()
    } catch {}
  }
}

// A text field in place of the title: Enter or leaving it saves, Esc puts it back. A title past
// its limit stays in the field on Enter; leaving it then puts the one it had back
function editor(text, save) {
  const input = h('input', {
    type: 'text',
    class: 'input input--sm task__edit',
    value: text,
    'aria-label': t('Task')
  })
  const { wrap, held } = limitWrap(input, TEXT.taskTitle)
  let finished = false
  const finish = (keep) => {
    if (finished) return
    finished = true
    editing = null
    if (keep && held.ok()) save(input.value.trim())
    draw()
  }
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !held.ok()) return
    if (event.key === 'Enter') finish(true)
    if (event.key === 'Escape') {
      event.stopPropagation()
      finish(false)
    }
  })
  input.addEventListener('blur', () => finish(true))
  return wrap
}

function isoDay(ms) {
  const date = new Date(ms)
  const pad = (n) => String(n).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
}
