// Who can record calls (CAPY 3), from the room's menu beside Ask to join: the owner and the admins
// pick it (a signed record the worker writes), everyone else reads it. Only once the worker said
// the room's rule, so never with a worker that doesn't know it, and never in a secure room
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { select } from '../../ui/select.js'
import { h } from './dom.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { ruleFor, setRule } from '../call/record.js'
import { ruleOptions } from '../call/record-model.js'

export function mayShowRecordRule(room) {
  return !!room && !room.secure && !room.banned && !!ruleFor(room.id)
}

export function openRecordRule(room) {
  const rule = ruleFor(room.id)
  const options = ruleOptions(t)
  const error = h('p', { class: 'modal__error ask-join__error', role: 'alert' })
  let value
  if (rule.mayChange) {
    value = select({
      label: t('Who can record calls'),
      className: 'input input--select set-select record-rule__value',
      options,
      value: rule.who
    })
    value.addEventListener('change', () => {
      error.textContent = ''
      setRule(room.id, value.value)
    })
  } else {
    value = h(
      'span',
      { class: 'record-rule__value' },
      options.find((option) => option.value === rule.who).label
    )
  }
  const off = bus.on('error', ({ request, roomId, message }) => {
    if (request !== 'set-recording-rule' || roomId !== room.id) return
    error.textContent = t(String(message || ''))
    value.value = ruleFor(room.id).who
  })
  const done = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Done'))
  const modal = new Modal({ label: t('Who can record calls'), onClose: off })
  done.addEventListener('click', () => modal.close())
  modal.open(
    h(
      'div',
      { class: 'modal__form' },
      modalHead(
        t('Who can record calls'),
        t(
          'Everyone in the call sees a Recording banner and hears a chime when someone starts. An app changed to hide it isn’t stopped.'
        )
      ),
      h(
        'div',
        { class: 'set-item ask-join__row' },
        h('div', { class: 'set-item__name' }, t('Who can record calls')),
        value
      ),
      error,
      modalActions(done)
    )
  )
}
