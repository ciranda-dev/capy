// A big file's card: Download, its progress, Pause, Resume, Cancel and Save. It comes only from a
// device directly connected to this one, and the worker saves it where the person picks.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { veil } from '../../ui/veil.js'
import { h } from './dom.js'
import { measuredParts, sizeOf } from './incoming.js'
import { fileIcon, kindOf } from './filewords.js'

const bigCards = new Map() // roomId/messageId -> { element, draw, status, error, saving, saved }

bus.on('big-file', ({ roomId, messageId, ...status }) => {
  const card = bigCards.get(roomId + '/' + messageId)
  if (!card) return
  card.status = status
  card.error = ''
  card.draw()
})

bus.on('big-saved', ({ roomId, messageId }) => {
  const card = bigCards.get(roomId + '/' + messageId)
  if (!card) return
  card.saving = false
  card.saved = true
  card.draw()
})

// A request about a big file failed (a disk too full, nobody to get it from): its card says why
bus.on('error', ({ request, roomId, messageId, message }) => {
  if (typeof request !== 'string' || !request.startsWith('big-')) return
  const card = bigCards.get(roomId + '/' + messageId)
  if (!card) return
  card.saving = false
  card.error = message
  card.draw()
})

// The card of a big file: what it is and how big, and what this device has of it, as the worker
// says (big-status when it's made, then big-file as it goes)
export function bigCard(roomId, message, author) {
  const key = roomId + '/' + message.id
  const known = bigCards.get(key)
  if (known) {
    known.author = author
    known.draw()
    return known.element
  }
  const file = message.files[0]
  const name = h('span', { class: 'file-card__name' }, file.name)
  const meta = h('span', { class: 'file-card__meta' })
  const note = h('span', { class: 'big-file__note', role: 'status' })
  const bar = h('span', {
    class: 'files-progress big-file__bar',
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    hidden: true
  })
  const actions = h('span', { class: 'actions actions--tight big-file__actions' })
  const element = h(
    'div',
    { class: 'files' },
    h(
      'div',
      { class: 'file-card big-file', dataset: { big: message.id } },
      h('span', { class: 'file-card__icon' }, fileIcon(file.name, file.type)),
      h('span', { class: 'file-card__text' }, name, meta),
      veil('file', { compact: true }),
      actions,
      bar,
      note
    )
  )
  const card = { element, author, status: null, error: '', saving: false, saved: false }
  card.shown = null // the state its buttons are for
  const send = (type) => {
    card.error = ''
    bus.send(type, { roomId, messageId: message.id })
  }
  const button = (label, run, primary = false) => {
    const el = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--sm files__again' + (primary ? ' btn--primary is-primary' : '')
      },
      label
    )
    el.addEventListener('click', (event) => {
      event.stopPropagation()
      run()
    })
    return el
  }
  const save = async () => {
    const path = await window.bridge.chooseSavePath?.(file.name)
    if (!path) return
    card.saving = true
    card.saved = false
    card.draw()
    bus.send('big-save', { roomId, messageId: message.id, path })
  }
  card.draw = () => {
    const status = card.status
    const size = sizeOf(file.size)
    const state = status?.state || 'loading'
    const percent = status?.size ? Math.min(100, Math.floor((status.bytes / status.size) * 100)) : 0
    const so = status ? t('{done} of {size}', { done: sizeOf(status.bytes), size }) : ''
    meta.textContent =
      state === 'downloading' || state === 'paused'
        ? `${kindOf(file)} · ${so} · ${percent}%`
        : `${kindOf(file)} · ${size}`
    bar.hidden = state !== 'downloading' && state !== 'paused'
    bar.style.setProperty('--progress', percent + '%')
    bar.setAttribute('aria-valuenow', String(percent))
    bar.setAttribute('aria-label', t('Downloading {name}', { name: file.name }))
    const measured = state === 'downloading' ? measuredParts(status).join(' · ') : ''
    bar.setAttribute('aria-valuetext', [meta.textContent, measured].filter(Boolean).join(' · '))
    let text = ''
    if (card.error) text = t(card.error)
    else if (card.saving) text = t('Saving…')
    else if (card.saved) text = t('Saved')
    else if (state === 'idle') {
      text = t('Arrives only while you and someone who has it are both online')
    } else if (state === 'paused') text = t('Paused')
    else if (state === 'downloading' && status.sources > 0) text = measured
    else if (state === 'downloading' && status.sources === 0) {
      // a device on a relay doesn't count: a big file comes only directly
      text = card.author
        ? t('Waiting for a direct connection to {name}', { name: card.author })
        : t('Waiting for a direct connection to someone who has it')
    }
    note.textContent = text
    note.hidden = !text
    // made again only when they change, so a button isn't swapped under the pointer
    const shown = state + (card.saving ? '/saving' : '')
    if (card.shown === shown) return
    card.shown = shown
    const buttons = []
    if (state === 'idle') buttons.push(button(t('Download'), () => send('big-download'), true))
    if (state === 'downloading') buttons.push(button(t('Pause'), () => send('big-pause')))
    if (state === 'paused') buttons.push(button(t('Resume'), () => send('big-download'), true))
    if (state === 'downloading' || state === 'paused') {
      buttons.push(button(t('Cancel'), () => send('big-cancel')))
    }
    if (state === 'done') {
      const saving = button(card.saving ? t('Saving…') : t('Save'), save, true)
      saving.disabled = card.saving
      saving.setAttribute('aria-label', t('Save {name}', { name: file.name }))
      buttons.push(saving)
    }
    actions.replaceChildren(...buttons)
  }
  bigCards.set(key, card)
  card.draw()
  bus.send('big-status', { roomId, messageId: message.id })
  return element
}

export function resetBigFiles() {
  bigCards.clear()
}
