import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { h, personAvatar } from './dom.js'
import { icon } from '../../ui/icons.js'
import { select } from '../../ui/select.js'
import { Modal, modalHead } from './modal.js'
import { capyElement } from './capy.js'
import { getMe } from '../../me.js'
import { TEXT } from '../../limits.js'
import { safely, textOf, within } from '../../safe.js'
import * as status from '../../status.js'

const SUGGESTIONS = [
  { emoji: status.MEETING, text: () => t('In a meeting'), lasts: '1h' },
  { emoji: '🚌', text: () => t('Commuting'), lasts: '30m' },
  { emoji: '🤒', text: () => t('Out sick'), lasts: 'today' },
  { emoji: '🌴', text: () => t('On vacation'), lasts: 'week' },
  { emoji: '🏡', text: () => t('Working remotely'), lasts: 'today' }
]
const EMOJIS = [
  '💬',
  '📅',
  '🍜',
  '☕',
  '🚌',
  '🏡',
  '🎧',
  '💻',
  '🤒',
  '🌴',
  '✈️',
  '🎉',
  '🎯',
  '🧘',
  '📚',
  '🔕'
]
const CLEARS = [
  { value: 'never', label: () => t('Don’t clear') },
  { value: '30m', label: () => t('30 minutes') },
  { value: '1h', label: () => t('1 hour') },
  { value: 'today', label: () => t('Today') },
  { value: 'week', label: () => t('This week') },
  { value: 'custom', label: () => t('Choose a date and time') }
]

const PICKS = [
  { value: 'active', label: () => t('Active'), line: () => t('Others see you’re here'), art: 'hi' },
  { value: 'away', label: () => t('Away'), line: () => t('Others see you’re away'), art: 'brb' },
  {
    value: 'busy',
    label: () => t('Busy'),
    line: () => t('Others see you’re busy. Nothing notifies you, and calls ring silently'),
    art: 'mute'
  },
  {
    value: 'invisible',
    label: () => t('Invisible'),
    line: () =>
      t(
        'Others see you as not connected, with no typing or Seen. Your messages still go, and joining a call shows you in it'
      ),
    art: 'shh'
  }
]

const LASTS = [
  { kind: 'forever', until: () => 0, label: () => t('Until I change it') },
  { kind: 'hour', until: () => status.forAnHour(), label: () => t('For 1 hour') },
  { kind: 'tomorrow', until: () => status.untilTomorrow(), label: () => t('Until tomorrow') }
]

function lastsNow(state) {
  if (state.until === 0) return 'forever'
  return state.until - Date.now() > 2 * 60 * 60 * 1000 ? 'tomorrow' : 'hour'
}

const TIMED = ['away', 'busy', 'invisible']

export function openStatus() {
  const modal = new Modal({ label: t('Your status') })
  modal.dialog.classList.add('modal-dialog--status')
  const note = statusNote(modal)
  const list = h('div', {
    class: 'status-list',
    role: 'radiogroup',
    'aria-label': t('Your status')
  })
  const rows = new Map()

  for (const pick of PICKS) {
    const art = capyElement(pick.art)
    const dot = h('span', { class: 'status-row__dot', 'aria-hidden': 'true' })
    const row = h(
      'button',
      { type: 'button', class: 'status-row', role: 'radio', 'aria-checked': 'false' },
      h('span', { class: 'status-row__art', 'aria-hidden': 'true' }, art, dot),
      h(
        'span',
        { class: 'status-row__text' },
        h('span', { class: 'status-row__name' }, pick.label()),
        h('span', { class: 'status-row__line' }, pick.line())
      ),
      h('span', { class: 'status-row__check', 'aria-hidden': 'true' }, icon('check'))
    )
    const block = h('div', { class: 'status-pick' }, row)
    let lasts = null
    const segs = new Map()
    if (TIMED.includes(pick.value)) {
      const seg = h('div', {
        class: 'seg status-seg',
        role: 'radiogroup',
        'aria-label': t('Lasts')
      })
      for (const choice of LASTS) {
        const button = h(
          'button',
          {
            type: 'button',
            class: 'seg__item status-seg__item',
            role: 'radio',
            'aria-checked': 'false'
          },
          choice.label()
        )
        button.addEventListener('click', () => {
          status.pick(pick.value, choice.until())
          render()
        })
        segs.set(choice.kind, button)
        seg.append(button)
      }
      seg.addEventListener('keydown', (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[event.key]
        if (!step) return
        event.preventDefault()
        const buttons = [...segs.values()]
        const at = buttons.indexOf(document.activeElement)
        const next = buttons[(at + step * (rtl() ? -1 : 1) + buttons.length) % buttons.length]
        next.focus()
        next.click()
      })
      lasts = h(
        'div',
        { class: 'status-lasts', hidden: true },
        h('span', { class: 'status-lasts__label', 'aria-hidden': 'true' }, t('Lasts')),
        seg
      )
      block.append(lasts)
    }
    row.addEventListener('click', () => {
      const state = status.current()
      status.pick(pick.value, pick.value === state.status ? state.until : 0)
      render()
    })
    rows.set(pick.value, { pick, row, dot, lasts, segs })
    list.append(block)
  }

  list.addEventListener('keydown', (event) => {
    if (!event.target.classList.contains('status-row')) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    const edge = { Home: 0, End: PICKS.length - 1 }[event.key]
    if (!step && edge === undefined) return
    event.preventDefault()
    const buttons = [...rows.values()].map((entry) => entry.row)
    const at = buttons.indexOf(document.activeElement)
    const next = buttons[edge ?? (at + step + buttons.length) % buttons.length]
    next.focus()
    next.click()
  })

  const render = () => {
    const state = status.current()
    for (const { pick, row, dot, lasts, segs } of rows.values()) {
      const on = state.status === pick.value
      row.parentElement.classList.toggle('is-on', on)
      row.parentElement.classList.toggle('has-more', on && lasts !== null)
      row.setAttribute('aria-checked', String(on))
      row.tabIndex = on ? 0 : -1
      dot.className = 'status-row__dot status-row__dot--' + pick.value
      if (!lasts) continue
      lasts.hidden = !on
      const now = lastsNow(state)
      for (const [kind, button] of segs) {
        const picked = on && kind === now
        button.classList.toggle('is-on', picked)
        button.setAttribute('aria-checked', String(picked))
        button.tabIndex = picked ? 0 : -1
      }
    }
    if (![...rows.values()].some(({ row }) => row.tabIndex === 0)) {
      rows.get('active').row.tabIndex = 0
    }
  }
  render()
  list.querySelector('.is-on .status-row')?.setAttribute('autofocus', '')
  modal.open(
    h(
      'div',
      { class: 'modal__form modal__form--status' },
      modalHead(t('Your status'), t('What people in your rooms see next to your name.')),
      note,
      list
    )
  )
  modal.onClose = status.onChange(render)
}

function statusNote(modal) {
  const me = getMe() || {}
  const live = !(me.clears > 0 && me.clears <= Date.now())
  const saved = status.splitStatus(live ? me.status : '')
  const clears = live && me.status ? Number(me.clears) || 0 : 0
  let emoji = saved.emoji
  let saving = false

  const face = h('button', {
    type: 'button',
    class: 'status-note__emoji',
    'aria-label': t('Choose an emoji'),
    'aria-expanded': 'false'
  })
  const input = h('input', {
    class: 'input__control',
    'aria-label': t('Status'),
    placeholder: t('What’s your status?'),
    autocomplete: 'off',
    dir: 'auto'
  })
  input.value = saved.text
  const wipe = h('button', {
    type: 'button',
    class: 'btn btn--icon btn--quiet status-note__wipe',
    'aria-label': t('Clear status'),
    title: t('Clear status')
  })
  wipe.append(icon('x'))
  const field = h('div', { class: 'input status-note__field' }, face, input, wipe)

  const emojis = h('div', {
    class: 'status-note__emojis',
    role: 'group',
    'aria-label': t('Emoji'),
    hidden: true
  })
  for (const char of EMOJIS) {
    emojis.append(
      h(
        'button',
        {
          type: 'button',
          class: 'status-note__pick',
          onclick: () => {
            emoji = char
            emojis.hidden = true
            face.setAttribute('aria-expanded', 'false')
            paint()
            input.focus()
          }
        },
        char
      )
    )
  }
  face.addEventListener('click', () => {
    emojis.hidden = !emojis.hidden
    face.setAttribute('aria-expanded', String(!emojis.hidden))
  })

  const suggest = h('div', { class: 'status-note__suggest' })
  for (const pick of SUGGESTIONS) {
    suggest.append(
      h(
        'button',
        {
          type: 'button',
          class: 'status-note__suggestion',
          onclick: () => {
            emoji = pick.emoji
            input.value = pick.text()
            when.value = pick.lasts
            paint()
            save.focus()
          }
        },
        h('span', { class: 'status-note__suggestion-emoji', 'aria-hidden': 'true' }, pick.emoji),
        h('span', { class: 'status-note__suggestion-text' }, pick.text()),
        h(
          'span',
          { class: 'status-note__suggestion-lasts' },
          CLEARS.find((c) => c.value === pick.lasts).label()
        )
      )
    )
  }

  const options = CLEARS.map((choice) => ({ value: choice.value, label: choice.label() }))
  if (clears > Date.now()) options.unshift({ value: 'keep', label: status.untilLabel(clears) })
  const when = select({
    label: t('Clear after'),
    className: 'input input--select status-note__when',
    options,
    value: clears > Date.now() ? 'keep' : 'never'
  })
  const day = h('input', {
    type: 'datetime-local',
    class: 'input input--mono status-note__day',
    'aria-label': t('Clears at'),
    hidden: true
  })
  when.addEventListener('change', () => paint())
  day.addEventListener('input', () => paint())

  const error = h('p', { class: 'modal__error', role: 'alert' })
  const save = h('button', { type: 'button', class: 'btn btn--primary' }, t('Save'))
  const hint = h(
    'p',
    { class: 'status-note__hint' },
    t('With no status, people see {meeting} while you’re in a call or a calendar event.', {
      meeting: status.MEETING + ' ' + t('In a meeting')
    })
  )

  const text = () => {
    const words = input.value.trim()
    return emoji ? (emoji + ' ' + words).trim() : words
  }
  const clearsOf = () => {
    if (!text()) return 0
    if (when.value === 'keep') return clears
    if (when.value === 'custom') return day.value ? new Date(day.value).getTime() : NaN
    return status.clearsAt(when.value)
  }
  const paint = () => {
    face.replaceChildren(emoji ? h('span', { class: 'status-note__face' }, emoji) : icon('smile'))
    wipe.hidden = !emoji && !input.value
    suggest.hidden = !!(emoji || input.value)
    day.hidden = when.value !== 'custom'
    const at = clearsOf()
    const fits = text().length <= TEXT.status.max
    const later = at === 0 || at > Date.now()
    const picking = when.value === 'custom' && !day.value
    error.textContent = !fits
      ? t('Status must be at most {count} characters', { count: TEXT.status.max })
      : later
        ? ''
        : t('Pick a time still to come')
    const changed = text() !== [saved.emoji, saved.text].filter(Boolean).join(' ') || at !== clears
    if (picking) error.textContent = ''
    save.disabled = saving || picking || !changed || !fits || !later
  }

  input.addEventListener('input', paint)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && !save.disabled) save.click()
  })
  wipe.addEventListener('click', () => {
    emoji = ''
    input.value = ''
    when.value = clears > Date.now() ? 'never' : when.value
    paint()
    input.focus()
  })
  save.addEventListener(
    'click',
    safely(async () => {
      paint()
      if (save.disabled || !me.key) return
      saving = true
      paint()
      const statusText = text()
      const done = Promise.race([
        bus.once(
          'identity',
          (message) => message.state === 'ready' && message.me?.status === statusText
        ),
        bus.once('error', (message) => message.request === 'set-profile')
      ])
      const now = getMe() || me
      bus.send('set-profile', {
        name: now.name,
        look: now.look,
        status: statusText,
        clears: clearsOf()
      })
      const result = await within(done, 20000, 'no answer').catch(() => ({
        type: 'error',
        message: 'Something went wrong. Try again.'
      }))
      saving = false
      if (result?.type === 'error') {
        paint()
        error.textContent = t(textOf(result.message, 300) || 'Something went wrong. Try again.')
        return
      }
      modal.close()
    })
  )
  paint()
  return h(
    'div',
    { class: 'status-note' },
    field,
    emojis,
    suggest,
    h(
      'div',
      { class: 'status-note__row' },
      h('span', { class: 'status-note__label' }, t('Clear after')),
      when
    ),
    day,
    hint,
    error,
    h('div', { class: 'actions status-note__actions' }, save)
  )
}

function rtl() {
  return document.documentElement.dir === 'rtl'
}

export function meStatusButton(me, { version } = {}) {
  const state = status.current()
  const shown = status.shownStatus({
    status: textOf(me.status, 200),
    clears: me.clears,
    meeting: state.meeting
  })
  const button = h('button', {
    type: 'button',
    class: 'side__me-status',
    'aria-label': t('Your status'),
    title: t('Your status')
  })
  button.append(
    personAvatar({
      key: me.key,
      name: me.name,
      look: me.look,
      size: 38,
      online: true,
      status: state.now,
      zoom: 'pointer'
    }),
    h(
      'span',
      { class: 'side__me-text' },
      h('span', { class: 'side__me-name' }, me.name || t('You')),
      shown
        ? h('span', { class: 'side__me-meta side__me-meta--status', dir: 'auto' }, shown)
        : h(
            'span',
            { class: 'side__me-meta mono' },
            '#' + me.tag + (version ? ' · v' + version : '')
          )
    )
  )
  button.addEventListener('click', () => openStatus())
  return button
}
