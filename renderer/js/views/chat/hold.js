// The composer's camera button. A click (Enter and Space too) opens the camera panel the way it was last used, a photo or a video message (recorder.js), closing the picker if it's open (panels.js), or closes it, unless it holds a video message: only its own Cancel or Discard throws one away, and the button says so. Pressed and held for HOLD_MS (a mouse, a pen or a finger), it records a video message straight away, for as long as it's held: the panel opens on Video with its timer, the button turns red once it records, and letting go stops it into the panel's review, Discard, Record again and Send (it never goes out by itself, as a voice message held down doesn't). The hold lasts until the button is let go, wherever the pointer is (the button keeps it captured, so a hand that strays loses nothing). Nothing leaves this computer before Send, so Escape, the window losing the front or the system taking the pointer while it's held throw the recording away and close the panel. Let go before it records (the camera still waking up) and the panel stays open on Video, to record with its own button. The press itself is press.js, which the camera panel's shutter uses too.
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

// room(): the room the composer writes to, or null; opening(): the panel is about to open, false
// when another composer panel keeps its place (panels.js); held(): a click that would close the
// panel while it holds a video message (recording, waiting for Send or being sent), which only
// its own Cancel or Discard throws away
export function mountCameraButton(button, { room, opening, held }) {
  watchHold(button, {
    allowed: () => !isBusy() && !!room(),
    start(over) {
      const next = room()
      if (!next || isBusy() || !opening()) return false
      button.setAttribute('aria-expanded', 'true')
      // lit while the camera wakes up (the standard's .is-on), the solid red once it records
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
