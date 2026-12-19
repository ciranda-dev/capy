// The meeting dialog's repeat: how often, on which days, until when
import { select as uiSelect } from '../../ui/select.js'
import { disclosure } from '../../ui/disclosure.js'
import { h } from '../chat/dom.js'
import { t } from '../../i18n.js'
import { myZone, cityOf } from './state.js'
import {
  WEEKDAY_LETTERS,
  WEEKDAY_NAMES,
  dateOr,
  labelled,
  weekdayOf,
  plusDays
} from './editor-fields.js'

export function repeatEditor(state, { zoneSummary, paint }) {
  const repeatSelect = uiSelect({
    label: t('Repeats'),
    className: 'input input--select sched-select'
  })
  repeatSelect.addEventListener('change', () => {
    state.freq = repeatSelect.value
    if ((state.freq === 'weekly' || state.freq === 'biweekly') && state.days.length === 0) {
      state.days = [weekdayOf(state.date)]
    }
    paint()
  })
  const days = h('div', { class: 'sched-days', role: 'group', 'aria-label': t('On these days') })
  const ends = uiSelect({
    label: t('Ends'),
    className: 'input input--select sched-select',
    options: [
      { value: 'never', label: t('Never ends') },
      { value: 'on', label: t('Ends on a date') }
    ],
    value: state.until ? 'on' : 'never'
  })
  const untilInput = h('input', {
    class: 'input input--mono sched-input',
    type: 'date',
    'aria-label': t('Last date')
  })
  untilInput.value = state.until || ''
  ends.addEventListener('change', () => {
    state.until =
      ends.value === 'on' ? dateOr(untilInput.value, '') || plusDays(state.date, 28) : null
    untilInput.value = state.until || ''
    paint()
  })
  untilInput.addEventListener('input', () => {
    state.until = dateOr(untilInput.value, null)
    paint()
  })
  const repeatSummary = h('span', { class: 'sched-fold__label' })
  const repeatFold = disclosure({
    summary: repeatSummary,
    className: 'sched-fold sched-fold--repeat',
    body: [
      h(
        'div',
        { class: 'sched-row' },
        labelled(t('Repeats'), repeatSelect),
        labelled(t('Ends'), ends),
        labelled(t('Last date'), untilInput)
      ),
      days
    ]
  })
  const repeatBlock = h('div', { class: 'sched-repeat' }, repeatFold.element)
  return { element: repeatBlock, paint: paintRepeat }

  function paintRepeat() {
    const weekday = WEEKDAY_NAMES[weekdayOf(state.date)]
    const choices = [
      { value: 'none', label: t("Doesn't repeat") },
      { value: 'daily', label: t('Every day') },
      { value: 'weekdays', label: t('Every weekday (Mon to Fri)') },
      { value: 'weekly', label: t('Weekly on {weekday}s', { weekday }) },
      { value: 'biweekly', label: t('Every 2 weeks') },
      { value: 'monthly', label: t('Monthly on day {day}', { day: Number(state.date.slice(8)) }) }
    ]
    repeatSelect.setOptions(choices)
    repeatSelect.value = state.freq
    const chosen = choices.find((choice) => choice.value === state.freq)?.label || ''
    repeatSummary.textContent = t('Repeats: {repeat}', { repeat: chosen })
    zoneSummary.textContent = t('Time zone: {zone}', {
      zone:
        state.tz === myZone() ? t('{city} (yours)', { city: cityOf(state.tz) }) : cityOf(state.tz)
    })
    const weekly = state.freq === 'weekly' || state.freq === 'biweekly'
    days.hidden = !weekly
    if (weekly) {
      days.replaceChildren(
        ...WEEKDAY_LETTERS.map((letter, day) => {
          const on = state.days.includes(day)
          const button = h(
            'button',
            {
              type: 'button',
              class: 'btn btn--sm btn--icon btn--round sched-day',
              'aria-pressed': String(on),
              'aria-label': WEEKDAY_NAMES[day],
              title: WEEKDAY_NAMES[day]
            },
            letter
          )
          button.addEventListener('click', () => {
            const next = on ? state.days.filter((d) => d !== day) : [...state.days, day]
            state.days = next.length ? next.sort((a, b) => a - b) : [day]
            paint()
          })
          return button
        })
      )
    }
    const repeating = state.freq !== 'none'
    ends.disabled = !repeating
    ends.closest('label').hidden = !repeating
    untilInput.closest('label').hidden = !repeating || !state.until
    if (state.until && state.until < state.date) {
      state.until = state.date
      untilInput.value = state.until
    }
    untilInput.min = state.date
  }
}
