import * as ai from '../ai.js'
import { t } from '../i18n.js'
import { toast } from '../ui/toast.js'
import { toWhisper } from './transcriber.js'

const FRAME_MS = 20
const EVERY_MS = 5000

export function createRoomAudio({ clock, space, callId }) {
  let frames = []
  let startMs = null
  let queue = Promise.resolve()
  let lost = false

  // pieces follow each other in the audio itself, so a late frame never moves them
  function frame(samples) {
    if (startMs === null) startMs = clock() - FRAME_MS
    frames.push(samples)
    if (frames.length * FRAME_MS >= EVERY_MS) {
      const next = startMs + frames.length * FRAME_MS
      flush()
      startMs = next
    }
  }

  function flush() {
    if (frames.length === 0) return
    const kept = frames
    const atMs = Math.max(0, Math.round(startMs))
    frames = []
    startMs = null
    queue = queue
      .then(() => toWhisper(kept))
      .then((pcm) => ai.hearRoom(space, callId, atMs, pcm))
      .catch((err) => {
        console.error('room audio:', err.message)
        if (lost) return
        lost = true
        toast(t("Capy couldn't keep this call's audio, so its voices won't be told apart"))
      })
  }

  return {
    callId,
    frame,
    // after a pause the next piece is laid where the call's clock says
    pause: flush,
    stop() {
      flush()
      return queue
    }
  }
}
