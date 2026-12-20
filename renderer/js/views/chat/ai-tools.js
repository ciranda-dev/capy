// A room's AI tools, from its menu: let AI tools on this computer read it. Off until its person
// turns it on, only here, never in a secure room. Settings → Privacy & security shows who reads
import * as bus from '../../bus.js'
import * as router from '../../router.js'
import * as aiTools from '../../ai-tools.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { h } from './dom.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { safely } from '../../safe.js'

export function mayShareWithAi(room) {
  return !!room && !room.secure && !room.banned
}

export function openAiTools(room) {
  aiTools.load()
  const toggle = h('button', {
    type: 'button',
    class: 'switch',
    role: 'switch',
    'aria-label': t('Let AI tools read this room'),
    'aria-describedby': 'ai-tools-sub',
    'aria-checked': String(aiTools.isShared(room.id)),
    autofocus: true
  })
  const error = h('p', { class: 'modal__error ask-join__error', role: 'alert' })
  const row = h(
    'div',
    { class: 'set-item ask-join__row' },
    h(
      'div',
      { class: 'set-item__info' },
      h('div', { class: 'set-item__name' }, t('Let AI tools read this room')),
      h(
        'p',
        { class: 'set-item__sub', id: 'ai-tools-sub' },
        t(
          'Its messages, call transcripts, minutes, decisions and tasks. They can’t write anything. Only on this computer.'
        )
      )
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
        'What the others say here is theirs too: share it only with a tool they would agree to. Nobody else in the room is told.'
      )
    )
  )
  const setUp = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Set up AI tools…'))
  const done = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Done'))
  const offState = aiTools.onChange(() => {
    toggle.setAttribute('aria-checked', String(aiTools.isShared(room.id)))
  })
  const offError = bus.on('error', ({ request, message }) => {
    if (request !== 'set-ai-tools-room') return
    error.textContent = t(String(message || ''))
    toggle.setAttribute('aria-checked', String(aiTools.isShared(room.id)))
  })
  const modal = new Modal({
    label: t('AI tools'),
    onClose: () => {
      offState()
      offError()
    }
  })
  toggle.addEventListener(
    'click',
    safely(() => {
      error.textContent = ''
      aiTools.share(room.id, toggle.getAttribute('aria-checked') !== 'true')
    })
  )
  setUp.addEventListener(
    'click',
    safely(() => {
      modal.close()
      router.go('settings', { tab: 'privacy', intent: 'ai-tools' })
    })
  )
  done.addEventListener(
    'click',
    safely(() => modal.close())
  )
  modal.open(
    h(
      'div',
      { class: 'modal__form ask-join' },
      modalHead(
        t('AI tools'),
        t(
          'An AI tool you run on this computer, such as Claude Code, can read the rooms you share with it.'
        )
      ),
      row,
      error,
      note,
      modalActions(setUp, done)
    )
  )
  return modal
}
