// Scheduled meetings: the Upcoming pane (schedule/upcoming.js), the dialog that schedules and edits a meeting with its
// agenda (schedule/editor.js), a meeting's details (schedule/detail.js), its card in the room's messages
// (schedule/card.js), the chip in the room's header (schedule/chip.js) and the reminders (schedule/reminders.js).
// Meetings are records in their room, signed and checked by every peer (workers/lib/room.js); this view asks the
// worker, which works out their dates (workers/lib/schedule.js).
import * as bus from '../bus.js'
import * as events from '../events.js'
import { toast } from '../ui/toast.js'
import { t, liveWords } from '../i18n.js'
import { mountState } from './schedule/state.js'
import { mountEditor, openEditor } from './schedule/editor.js'
import { mountUpcoming, showUpcoming } from './schedule/upcoming.js'
import { mountReminders } from './schedule/reminders.js'

const REFUSED = liveWords(() => ({
  'cancel-meeting': t("Couldn't cancel the meeting"),
  rsvp: t("Couldn't save your answer"),
  'get-ics': t("Couldn't make the calendar file"),
  'edit-meeting': t("Couldn't change the meeting"),
  'edit-occurrence': t("Couldn't change the meeting")
}))

export function mount(element) {
  mountState()
  mountEditor()
  mountUpcoming(element)
  mountReminders()
  events.on('open-upcoming', (opts = {}) => {
    events.emit('sidebar', { restore: true })
    showUpcoming(opts)
  })
  events.on('schedule-meeting', ({ roomId = null, date = null, seed = null } = {}) => {
    openEditor({ roomId, date, seed })
  })
  bus.on('error', ({ request, message }) => {
    if (REFUSED[request]) toast(REFUSED[request] + ': ' + t(message))
  })
}
