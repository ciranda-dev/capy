// The meeting dialog's Propose times: 2 to 8 times in the meeting's own time zone
import { icon } from '../../ui/icons.js'
import { h } from '../chat/dom.js'
import { t } from '../../i18n.js'
import { safely } from '../../safe.js'
import { TIME, MAX_SLOTS, MIN_SLOTS, dateOr, plusDays, instantOf } from './editor-fields.js'

export function slotsEditor(state, ref, paint) {
  const slotList = h('ol', { class: 'sched-slots', 'aria-label': t('Times to propose') })
  const slotCount = h('span', { class: 'sched-slots__count mono' })
  const addSlotText = h('span', {}, t('Add a time'))
  const addSlot = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--quiet sched-slots__add' },
    icon('plus'),
    addSlotText
  )
  addSlot.addEventListener(
    'click',
    safely(() => {
      if (state.slots.length >= MAX_SLOTS) return
      const last = state.slots[state.slots.length - 1] || { date: state.date, time: state.time }
      state.slots.push({ date: plusDays(dateOr(last.date, state.date), 1), time: last.time })
      paint()
      slotList.querySelector('li:last-child input[type=date]')?.focus()
    })
  )
  const proposeRow = h('div', { class: 'sched-row sched-row--propose' })
  const proposeZone = h('div', { class: 'sched-propose__zone' })
  const proposeBlock = h(
    'div',
    { class: 'sched-propose', hidden: true },
    h(
      'div',
      { class: 'sched-slots__head' },
      h('span', { class: 'input-label' }, t('Times to propose')),
      slotCount
    ),
    slotList,
    addSlot,
    proposeRow,
    proposeZone,
    h(
      'p',
      { class: 'modal__note sched-propose__note' },
      icon('info'),
      h(
        'span',
        {},
        t(
          'Everyone in the room marks each time Yes, If needed or No, and you pick one. Their answers are seen by the room.'
        )
      )
    ),
    h(
      'p',
      { class: 'modal__note sched-propose__note' },
      icon('info'),
      h(
        'span',
        {},
        t(
          'People on a Capy before 1.0.21 or a phone before 0.0.11 see the meeting once you pick a time.'
        )
      )
    )
  )
  return {
    element: proposeBlock,
    row: proposeRow,
    zone: proposeZone,
    paint: paintSlots,
    ready: slotsReady
  }

  // '' when the time can go
  function slotProblem(index) {
    const slot = state.slots[index]
    if (!slot || !dateOr(slot.date, '') || !TIME.test(slot.time)) return ''
    const before = state.slots.slice(0, index)
    if (before.some((other) => other.date === slot.date && other.time === slot.time)) {
      return t('Two times are the same')
    }
    const at = instantOf(slot.date, slot.time, state.tz)
    if (Number.isFinite(at) && at <= Date.now()) return t('This time has passed')
    return ''
  }

  function slotsReady() {
    const whole = state.slots.filter((slot) => dateOr(slot.date, '') && TIME.test(slot.time))
    if (whole.length !== state.slots.length || whole.length < MIN_SLOTS) return false
    return state.slots.every((_, index) => slotProblem(index) === '')
  }

  function paintSlots() {
    const focused = document.activeElement
    const where = slotList.contains(focused)
      ? { index: [...slotList.children].indexOf(focused.closest('li')), type: focused.type }
      : null
    slotCount.textContent = t('{count} of {max}', { count: state.slots.length, max: MAX_SLOTS })
    addSlot.disabled = state.slots.length >= MAX_SLOTS
    addSlotText.textContent = addSlot.disabled
      ? t('Up to {count} times', { count: MAX_SLOTS })
      : t('Add a time')
    slotList.replaceChildren(
      ...state.slots.map((slot, index) => {
        const problem = slotProblem(index)
        const errorId = 'sched-slot-error-' + ref.replace(/\W/g, '') + '-' + index
        const date = h('input', {
          class: 'input input--mono sched-input',
          type: 'date',
          'aria-label': t('Date of time {number}', { number: index + 1 }),
          'aria-invalid': problem ? 'true' : null,
          'aria-describedby': problem ? errorId : null
        })
        date.value = slot.date
        date.addEventListener('input', () => {
          if (!dateOr(date.value, '')) return
          slot.date = date.value
          state.slotsTouched = true
          paint()
        })
        const time = h('input', {
          class: 'input input--mono sched-input',
          type: 'time',
          'aria-label': t('Start of time {number}', { number: index + 1 }),
          'aria-invalid': problem ? 'true' : null,
          'aria-describedby': problem ? errorId : null
        })
        time.value = slot.time
        time.addEventListener('input', () => {
          if (!TIME.test(time.value)) return
          slot.time = time.value
          state.slotsTouched = true
          paint()
        })
        const row = h(
          'li',
          { class: 'sched-slot' + (problem ? ' is-invalid' : '') },
          h('span', { class: 'sched-slot__n mono', 'aria-hidden': 'true' }, String(index + 1)),
          date,
          time
        )
        if (index >= MIN_SLOTS) {
          const remove = h(
            'button',
            {
              type: 'button',
              class: 'btn btn--sm btn--icon btn--quiet sched-slot__remove',
              'aria-label': t('Remove time {number}', { number: index + 1 }),
              title: t('Remove time {number}', { number: index + 1 })
            },
            icon('x')
          )
          remove.addEventListener(
            'click',
            safely(() => {
              state.slots.splice(index, 1)
              state.slotsTouched = true
              paint()
              slotList.children[index - 1]?.querySelector('input[type=date]')?.focus()
            })
          )
          row.append(remove)
        }
        row.append(
          h('p', { class: 'input-hint is-invalid sched-slot__error', id: errorId }, problem)
        )
        return row
      })
    )
    if (where && where.index >= 0) {
      slotList.children[where.index]?.querySelector(`input[type=${where.type}]`)?.focus()
    }
  }
}
