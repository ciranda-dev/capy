import {
  openRecorder,
  holdToRecord,
  releaseHold,
  cancelHold,
  isOpen,
  isBusy,
  close
} from './recorder.js'
import { watchHold } from './press.js'

export function mountCameraButton(button, { room, opening, held }) {
  watchHold(button, {
    allowed: () => !isBusy() && !!room(),
    start(over) {
      const next = room()
      if (!next || isBusy() || !opening()) return false
      button.setAttribute('aria-expanded', 'true')
      button.classList.add('is-holding', 'is-on')
      holdToRecord(next, {
        live: () => {
          button.classList.remove('is-on')
          button.classList.add('is-live', 'btn--hangup')
        },
        ended: () => {
          button.classList.remove('is-holding', 'is-live', 'is-on', 'btn--hangup')
          over()
        }
      })
    },
    release: releaseHold,
    cancel: cancelHold
  })

  button.addEventListener('click', () => {
    if (isOpen()) {
      if (isBusy()) held()
      else close()
      return
    }
    const next = room()
    if (!next || !opening()) return
    button.setAttribute('aria-expanded', 'true')
    openRecorder(next)
  })
}
