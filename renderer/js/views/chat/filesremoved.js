// Files freed up on this device: a message keeps a note in their place, with Download again.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import { h } from './dom.js'
import { sizeOf } from './incoming.js'

// roomId/messageId -> 'busy' while Download again runs, 'failed' when nobody online had them
const restoring = new Map()
// roomId/messageId -> times its files were downloaded again: new links, nothing reused
export const fetchedAgain = new Map()

const notes = new Map() // roomId/messageId -> the note on screen, redrawn as its state changes
// roomId/messageId -> the bytes the disk got back once its files went, this session
const freedHere = new Map()

// The note of a message freed up here: the message is still there for everyone, so its files
// can come again from someone who has them (files-restored), or an error when nobody online had them
export function removedNote(roomId, message) {
  const key = roomId + '/' + message.id
  const text = h('span', { class: 'files__removed-text' })
  // the button keeps the width of its longest label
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
    fetchedAgain.set(key, (fetchedAgain.get(key) || 0) + 1) // new links: nothing from before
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

// How much space a removal gave back, as measured
bus.on('files-removed', ({ roomId, messageId, freed }) => {
  const key = roomId + '/' + messageId
  if (!Number.isFinite(freed) || freed <= 0) return
  freedHere.set(key, freed)
  notes.get(key)?.draw()
})

// Errors don't say which message: the ones of the room still downloading failed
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
