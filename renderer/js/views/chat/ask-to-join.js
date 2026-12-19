// Ask to join, from the room's menu in the sidebar: its owner or an admin gets a small dialog
// with one switch, as Settings' rows have it, and the honest line about the apps that don't
// know it (a phone, or an older Capy). The switch flips at once and asks the worker, which
// signs a set-ask-to-join record every member's device checks in apply; the dialog stays open,
// the switch busy until the worker answers, and goes back with the worker's sentence if it
// refuses. Never in a secure room (the worker refuses it there too)
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { h } from './dom.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { safely } from '../../safe.js'
import { runsRoom } from './state.js'

const ANSWER_FOR = 1500 // ms after the switch flips before a worker that said nothing counts as yes

// Whether you may turn it on or off: the room's owner or an admin, an open room you're still in
export function mayAskToJoin(room) {
  return !!room && !room.secure && !room.banned && runsRoom(room)
}

export function openAskToJoin(room) {
  const sub = h(
    'p',
    { class: 'set-item__sub', id: 'ask-to-join-sub' },
    t(
      'People who press Join wait in the lobby until one of you lets them in. Letting someone in lasts for that call.'
    )
  )
  const toggle = h('button', {
    type: 'button',
    class: 'switch',
    role: 'switch',
    'aria-label': t('Ask to join'),
    'aria-describedby': 'ask-to-join-sub',
    'aria-checked': String(room.askToJoin === true),
    autofocus: true
  })
  const error = h('p', { class: 'modal__error ask-join__error', role: 'alert' })
  const row = h(
    'div',
    { class: 'set-item ask-join__row' },
    h(
      'div',
      { class: 'set-item__info' },
      h('div', { class: 'set-item__name' }, t('Ask to join')),
      sub
    ),
    toggle
  )
  const note = h(
    'p',
    { class: 'ask-join__note' },
    icon('info'),
    h(
      'span',
      {},
      t(
        'People on a phone or on a Capy before 1.0.20 can’t ask: their app doesn’t know this switch. They wait too, until one of you lets them in.'
      )
    )
  )
  const done = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Done'))
  const modal = new Modal({ label: t('Ask to join calls') })
  let pending = null // { on, timer, off }: the flip the worker hasn't answered yet
  const settle = () => {
    if (!pending) return
    clearTimeout(pending.timer)
    pending.off()
    pending = null
    toggle.removeAttribute('aria-busy')
    toggle.disabled = false
  }
  toggle.addEventListener(
    'click',
    safely(() => {
      if (pending) return
      const on = toggle.getAttribute('aria-checked') !== 'true'
      toggle.setAttribute('aria-checked', String(on))
      toggle.setAttribute('aria-busy', 'true')
      toggle.disabled = true
      error.textContent = ''
      // the worker answers only a refusal ({ type: 'error', request: 'set-ask-to-join' }): then
      // the switch goes back and says its sentence; the room's list says it once it took
      const off = bus.on('error', ({ request, roomId, message }) => {
        if (request !== 'set-ask-to-join' || roomId !== room.id) return
        toggle.setAttribute('aria-checked', String(!on))
        error.textContent = t(String(message || ''))
        settle()
      })
      pending = { on, off, timer: setTimeout(settle, ANSWER_FOR) }
      bus.send('set-ask-to-join', { roomId: room.id, on })
    })
  )
  done.addEventListener(
    'click',
    safely(() => modal.close())
  )
  modal.onClose = () => settle()
  modal.open(
    h(
      'div',
      { class: 'modal__form ask-join' },
      modalHead(
        t('Ask to join calls'),
        t(
          'Until it’s off, an owner or admin lets each person into the room’s calls. You and the admins join directly.'
        )
      ),
      row,
      error,
      note,
      modalActions(done)
    )
  )
  return modal
}
