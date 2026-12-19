// The style panel of what is selected: colour, fill, width, text size, a card's details, a lane's
// limit, reactions and comments, order, duplicate, group, lock and delete
import { COLORS, FILLS, FONTS, STROKES, WIDTHS } from './model.js'
import {
  CONTAINERS,
  LABELS,
  LABEL_COLORS,
  POINTS,
  REACTIONS,
  laneOf,
  reactionsOf
} from './boards.js'
import { t } from '../../../i18n.js'
import { TEXT, COUNT } from '../../../limits.js'
import { limitField } from '../../../ui/limit.js'
import { ICONS, el, iconButton, iconSvg } from './ui.js'

// tasks: the room's tasks by id; members() the room's people, a card's possible owners
export function createStyle({
  style,
  me,
  who,
  members,
  tasks,
  selection,
  boardLocked,
  store,
  editor,
  edits,
  cards,
  comments
}) {
  const { elements, drawn, ordered, entries } = store
  const { setLocked, restyle, react, reorder, duplicate, setGroup, removeSelected } = edits
  const { makeTask, updateCard, updateLane } = cards
  const { open: openComments } = comments
  function paintStyle() {
    const all = drawn()
    const selected = [...selection].map((id) => all.get(id)).filter(Boolean)
    style.hidden = selected.length === 0 || editor.editing() !== null || boardLocked()
    if (style.hidden) return
    const types = new Set(selected.map((data) => data.type))
    const first = selected[0]
    const firstId = [...selection].find((id) => all.get(id))
    const single = selected.length === 1 ? first : null
    const key = JSON.stringify([
      ...types,
      first.stroke,
      first.fill,
      first.width,
      first.font,
      selected.length,
      single && ['card', 'lane', 'sticky'].includes(single.type) ? single : null,
      single?.task ? tasks.get(single.task)?.done : null,
      selected.map((data) => [data.locked, data.group]),
      single?.type === 'card' ? members().map((m) => m.key + m.name) : null,
      single ? reactionsOf(entries(), me.key).get(firstId) || [] : null,
      !!elements.get(firstId)?.local
    ])
    if (style.dataset.key === key) return
    style.dataset.key = key
    style.replaceChildren()
    const group = (label) => {
      style.append(el('p', 'cv__group-label', label))
      const list = el('div', 'cv__group')
      style.append(list)
      return list
    }
    style.classList.toggle('cv__style--card', single?.type === 'card')
    if (single?.type === 'card') cardSection(firstId, single, group)
    if (single?.type === 'lane') laneSection(firstId, single, group)
    if (single?.locked) {
      const locked = group(t('Locked'))
      const unlock = el('button', 'chip chip--btn cv__chip', t('Unlock'))
      unlock.type = 'button'
      unlock.addEventListener('click', () => setLocked(false))
      locked.append(unlock)
      return
    }

    const colors = group(t('Colour'))
    for (const name of STROKES) {
      const swatch = el('button', 'cv__swatch' + (first.stroke === name ? ' is-on' : ''))
      swatch.type = 'button'
      swatch.title = t(name) // the colour's name; `name` itself is the stored value
      swatch.style.setProperty('--swatch', COLORS[name])
      swatch.addEventListener('click', () => restyle({ stroke: name }))
      colors.append(swatch)
    }

    if ([...types].some((type) => ['rect', 'ellipse', 'diamond', 'component'].includes(type))) {
      const fills = group(t('Fill'))
      for (const name of FILLS) {
        const button = el(
          'button',
          'chip chip--btn cv__chip',
          name === 'none' ? t('None|fill') : name === 'soft' ? t('Tint') : t('Solid')
        )
        button.type = 'button'
        button.setAttribute('aria-pressed', String(first.fill === name))
        button.addEventListener('click', () => restyle({ fill: name }))
        fills.append(button)
      }
    }
    if ([...types].some((type) => type !== 'text' && type !== 'sticky')) {
      const widths = group(t('Stroke'))
      for (const width of WIDTHS) {
        const button = el('button', 'chip chip--btn cv__chip cv__width')
        button.type = 'button'
        button.setAttribute('aria-pressed', String(first.width === width))
        button.title =
          width === WIDTHS[0] ? t('Thin') : width === WIDTHS[1] ? t('Regular') : t('Bold')
        button.append(el('i', ''))
        button.style.setProperty('--w', width + 'px')
        button.addEventListener('click', () => restyle({ width }))
        widths.append(button)
      }
    }
    if ([...types].some((type) => type !== 'pen')) {
      const fonts = group(t('Text'))
      FONTS.forEach((font, i) => {
        const button = el(
          'button',
          'chip chip--btn cv__chip',
          [t('S|size'), t('M|size'), t('L|size'), t('XL|size')][i]
        )
        button.type = 'button'
        button.setAttribute('aria-pressed', String(first.font === font))
        button.title = t('Text size {size}', { size: font })
        button.addEventListener('click', () => restyle({ font }))
        fonts.append(button)
      })
    }
    if (single?.type === 'sticky' && !elements.get(firstId)?.local) {
      const task = group(t('Task'))
      // a sticky that is a task already says so on a plain chip (green once it's done), no
      // longer one to press
      const done = single.task ? tasks.get(single.task)?.done : false
      const button = el(
        'button',
        single.task
          ? 'chip cv__chip cv__make-task' + (done ? ' chip--ok' : '')
          : 'chip chip--btn cv__chip cv__make-task',
        single.task ? (done ? t('Task done ✓') : t('Is a task')) : t('Make a task')
      )
      button.type = 'button'
      button.disabled = !!single.task
      button.addEventListener('click', () => makeTask(firstId))
      task.append(button)
    }
    if (single && !elements.get(firstId)?.local && !CONTAINERS.has(single.type)) {
      const said = group(t('React'))
      const mine = reactionsOf(entries(), me.key).get(firstId) || []
      for (const emoji of REACTIONS) {
        const on = mine.some((item) => item.emoji === emoji && item.mine)
        const button = el('button', 'chip chip--btn cv__chip cv__react', emoji)
        button.type = 'button'
        button.dataset.emoji = emoji
        button.setAttribute('aria-pressed', String(on))
        button.addEventListener('click', () => react(firstId, emoji))
        said.append(button)
      }
      const comment = el('button', 'chip chip--btn cv__chip cv__comment', t('Comment'))
      comment.type = 'button'
      comment.addEventListener('click', () => openComments(firstId))
      said.append(comment)
    }
    const actions = group(t('Layer'))
    const grouped = selected.some((data) => data.group)
    for (const [name, label, run, show] of [
      ['back', t('Send backward ([)'), () => reorder(-1), true],
      ['front', t('Bring forward (])'), () => reorder(1), true],
      ['copy', t('Duplicate (⌘D)'), () => duplicate(), true],
      [
        'group',
        grouped ? t('Ungroup (⇧⌘G)') : t('Group (⌘G)'),
        () => setGroup(!grouped),
        selected.length > 1 || grouped
      ],
      ['lock', t('Lock (⇧⌘L)'), () => setLocked(true), true],
      ['trash', t('Delete (⌫)'), () => removeSelected(), true]
    ]) {
      if (!show) continue
      const button = iconButton(name, label, ICONS[name])
      button.addEventListener('click', run)
      actions.append(button)
    }
  }

  // A card's details: its owner, due date, labels, points, checklist and task
  function cardSection(id, data, group) {
    const update = (props) => updateCard(id, props)
    const owner = group(t('Owner'))
    const select = el('select', 'input input--sm cv__select')
    select.setAttribute('aria-label', t('Owner'))
    const none = el('option', '', t('Nobody yet'))
    none.value = ''
    select.append(none)
    const people = members()
    if (data.owner && !people.some((person) => person.key === data.owner)) {
      people.push({ key: data.owner, name: who(data.owner)?.name })
    }
    for (const person of people) {
      const option = el(
        'option',
        '',
        person.key === me.key ? t('Me') : person.name || '#' + person.key.slice(0, 4)
      )
      option.value = person.key
      select.append(option)
    }
    select.value = data.owner || ''
    select.addEventListener('change', () => update({ owner: select.value }))
    owner.append(select)

    const due = group(t('Due'))
    const date = el('input', 'input input--sm cv__date')
    date.type = 'date'
    date.value = data.due || ''
    date.setAttribute('aria-label', t('Due date'))
    date.addEventListener('change', () => update({ due: date.value }))
    due.append(date)

    const labels = group(t('Labels'))
    for (const name of LABELS) {
      const on = (data.labels || []).includes(name)
      const chip = el('button', 'chip chip--btn cv__chip cv__label')
      chip.type = 'button'
      chip.dataset.label = name
      chip.setAttribute('aria-pressed', String(on))
      chip.style.setProperty('--label', COLORS[LABEL_COLORS[name]])
      chip.append(el('i', ''), el('span', '', labelName(name)))
      chip.addEventListener('click', () => {
        const next = on
          ? data.labels.filter((item) => item !== name)
          : [...(data.labels || []), name]
        update({ labels: next })
      })
      labels.append(chip)
    }

    const lane = laneOf(data, ordered())
    if (lane?.data.points || Number.isSafeInteger(data.points)) {
      const points = group(t('Story points'))
      for (const value of [null, ...POINTS]) {
        const chip = el('button', 'chip chip--btn cv__chip', value === null ? '–' : String(value))
        chip.type = 'button'
        chip.setAttribute('aria-pressed', String(data.points === value))
        chip.dataset.points = String(value)
        chip.addEventListener('click', () => update({ points: value }))
        points.append(chip)
      }
    }

    const checklist = group(t('Checklist'))
    checklist.classList.add('cv__checklist')
    const items = data.checklist || []
    items.forEach((item, i) => {
      const row = el('label', 'check-row cv__check')
      const box = el('input', 'check')
      box.type = 'checkbox'
      box.checked = !!item.done
      box.addEventListener('change', () => {
        const next = items.map((one, j) => (j === i ? { ...one, done: box.checked } : one))
        update({ checklist: next })
      })
      const remove = el('button', 'btn btn--sm btn--icon btn--quiet cv__check-remove')
      remove.type = 'button'
      remove.setAttribute('aria-label', t('Remove “{text}”', { text: item.text }))
      remove.append(iconSvg(ICONS.close))
      remove.addEventListener('click', (event) => {
        event.preventDefault()
        update({ checklist: items.filter((one, j) => j !== i) })
      })
      row.append(box, el('span', 'cv__check-text', item.text), remove)
      checklist.append(row)
    })
    if (items.length < COUNT.checklistItems) {
      const add = el('input', 'input input--sm cv__check-add')
      add.placeholder = t('Add an item')
      // An item is 140 at most, said near it and past it; one past it isn't added
      const limit = el('span', 'cv__check-limit')
      const held = limitField(add, TEXT.canvasItem, limit)
      add.addEventListener('keydown', (event) => {
        event.stopPropagation()
        if (event.key !== 'Enter' || !add.value.trim() || !held.ok()) return
        event.preventDefault()
        update({ checklist: [...items, { text: add.value.trim(), done: false }] })
        requestAnimationFrame(() => style.querySelector('.cv__check-add')?.focus())
      })
      checklist.append(add, limit)
    } else {
      // At its 20th item it says that's the most, where the field to add one was
      checklist.append(
        el(
          'p',
          'cv__check-full',
          t('A checklist has up to {count} items', { count: COUNT.checklistItems })
        )
      )
    }

    const task = group(t('Task'))
    if (data.task) {
      const done = tasks.get(data.task)?.done
      task.append(
        el(
          'span',
          'cv__task-state' + (done ? ' is-done' : ''),
          done ? t('A task, done ✓') : t('A task in the room’s Tasks')
        )
      )
    } else {
      const make = el('button', 'chip chip--btn cv__chip cv__make-task', t('Make it a task'))
      make.type = 'button'
      make.title = t('Moving it to Done checks the task off, and the other way round')
      make.addEventListener('click', () => makeTask(id))
      task.append(make)
    }
  }

  // A lane's limit of work in progress, and whether it's the Done one
  function laneSection(id, data, group) {
    const limit = group(t('Limit of cards'))
    const less = el('button', 'chip chip--btn cv__chip', '−')
    less.type = 'button'
    less.setAttribute('aria-label', t('One card less'))
    const value = el('span', 'cv__limit mono', data.limit ? String(data.limit) : t('None|limit'))
    const more = el('button', 'chip chip--btn cv__chip', '+')
    more.type = 'button'
    more.setAttribute('aria-label', t('One card more'))
    less.addEventListener('click', () =>
      updateLane(id, { limit: Math.max(0, (data.limit || 0) - 1) })
    )
    more.addEventListener('click', () =>
      updateLane(id, { limit: Math.min(99, (data.limit || 0) + 1) })
    )
    limit.append(less, value, more)
    const kind = group(t('Lane'))
    for (const [prop, label] of [
      ['done', t('Cards here are done')],
      ['points', t('Count story points')]
    ]) {
      const chip = el('button', 'chip chip--btn cv__chip', label)
      chip.type = 'button'
      chip.setAttribute('aria-pressed', String(!!data[prop]))
      chip.addEventListener('click', () => updateLane(id, { [prop]: !data[prop] }))
      kind.append(chip)
    }
  }

  function labelName(name) {
    return {
      bug: t('Bug'),
      feature: t('Feature'),
      design: t('Design|label'),
      research: t('Research'),
      urgent: t('Urgent'),
      chore: t('Chore')
    }[name]
  }

  return { paint: paintStyle }
}
