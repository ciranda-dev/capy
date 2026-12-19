// Your status: the picker: Active, Away, Busy or Invisible, and for how long a picked Away, Busy or Invisible lasts. There is no Automatic: Capy never makes you Away by itself. Opened from your avatar in the sidebar (and in Settings), and from the menu bar. Each row is Capy's own face wearing the dot others see next to your name, the name, and one line of what the status does; the picked row is a tinted block with a check, and "Lasts" sits inside that block, so it can only mean that status. The arrows move the pick, as in a radio group; Enter or a click picks too.
import { t } from '../../i18n.js'
import { h, personAvatar } from './dom.js'
import { icon } from '../../ui/icons.js'
import { Modal, modalHead } from './modal.js'
import { capyElement } from './capy.js'
import * as status from '../../status.js'

// Each status says itself in Capy's own art: a greeting, a "be right back", a capybara on mute and one keeping quiet. The line says what the code does: Busy turns Do not disturb on (status.js), so nothing notifies and a call rings silently (ring.js); Invisible is the hello that names nobody (the worker's account.js showsOnline): no online dot, no typing and no Seen (said once you show again), while what you send still goes, and joining a call names you to its room while you're in it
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

// "Until I change it", "For 1 hour" and "Until tomorrow": which one a status is on is read
// from the time left (an hour's end moves with the clock, so it is never the exact time the
// pick would make now)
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
  const list = h('div', {
    class: 'status-list',
    role: 'radiogroup',
    'aria-label': t('Your status')
  })
  const rows = new Map() // status -> { pick, row, dot, lasts, segs }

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
      // Left and right move along the choices, and pick as they go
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
      // Picking the status that is on keeps how long it lasts; a new one starts open-ended
      status.pick(pick.value, pick.value === state.status ? state.until : 0)
      render()
    })
    rows.set(pick.value, { pick, row, dot, lasts, segs })
    list.append(block)
  }

  // Up and down move the pick along the rows and wrap, as a radio group does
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

  // What is on, and the dot on each face: the status itself. Nothing is rebuilt, so focus
  // stays where it is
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
    // Should no row be on, the first one takes the keyboard
    if (![...rows.values()].some(({ row }) => row.tabIndex === 0)) {
      rows.get('active').row.tabIndex = 0
    }
  }
  render()
  // It opens on the row that is picked, not on the first one
  list.querySelector('.is-on .status-row')?.setAttribute('autofocus', '')
  modal.open(
    h(
      'div',
      { class: 'modal__form modal__form--status' },
      modalHead(t('Your status'), t('What people in your rooms see next to your name.')),
      list
    )
  )
  // The worker says what it took; the picker follows it
  modal.onClose = status.onChange(render)
}

function rtl() {
  return document.documentElement.dir === 'rtl'
}

// Your chip at the bottom of a sidebar (the chat's, and Settings'): your avatar wearing the
// dot of what this device says now, your name and #tag, as one button that opens the picker.
// The caller draws it again when you or the status change
export function meStatusButton(me, { version } = {}) {
  const state = status.current()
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
      h('span', { class: 'side__me-meta mono' }, '#' + me.tag + (version ? ' · v' + version : ''))
    )
  )
  button.addEventListener('click', () => openStatus())
  return button
}
