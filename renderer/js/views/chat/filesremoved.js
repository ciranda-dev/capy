import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import { h } from './dom.js'
import { sizeOf } from './incoming.js'

const restoring = new Map()
export const fetchedAgain = new Map()

const notes = new Map()
const freedHere = new Map()

export function removedNote(roomId, message) {
  const key = roomId + '/' + message.id
  const text = h('span', { class: 'files__removed-text' })
  const againLabel = fitLabel([t('Download again'), t('Downloading…')])
  const again = h('button', { type: 'button', class: 'btn btn--sm files__again' })
  again.append(againLabel.element)
  const element = h(
    'div',
    { class: 'files__removed', dataset: { removed: message.id } },
    text,
    again
  )
  const draw = () => {
    const state = restoring.get(key)
    const freed = freedHere.get(key)
    text.textContent =
      state === 'failed'
        ? t('Nothing came in 10 s from the devices connected to you. Try again.')
        : freed > 0
          ? t('Removed from this device · {size} freed', { size: sizeOf(freed) })
          : t('Removed from this device to free up space')
    againLabel.show(state === 'busy' ? t('Downloading…') : t('Download again'))
    again.disabled = state === 'busy'
  }
  again.addEventListener('click', (event) => {
    event.stopPropagation()
    restoring.set(key, 'busy')
    fetchedAgain.set(key, (fetchedAgain.get(key) || 0) + 1)
    draw()
    bus.send('restore-files', { roomId, messageId: message.id })
  })
  notes.set(key, { roomId, draw })
  draw()
  return element
}

bus.on('files-restored', ({ roomId, messageId }) => {
  const key = roomId + '/' + messageId
  restoring.delete(key)
  notes.delete(key)
  freedHere.delete(key)
})

bus.on('files-removed', ({ roomId, messageId, freed }) => {
  const key = roomId + '/' + messageId
  if (!Number.isFinite(freed) || freed <= 0) return
  freedHere.set(key, freed)
  notes.get(key)?.draw()
})

bus.on('error', ({ request, roomId }) => {
  if (request !== 'restore-files') return
  for (const [key, note] of notes) {
    if (note.roomId !== roomId || restoring.get(key) !== 'busy') continue
    restoring.set(key, 'failed')
    note.draw()
  }
})

export function resetRemoved() {
  restoring.clear()
  notes.clear()
  freedHere.clear()
  fetchedAgain.clear()
}
