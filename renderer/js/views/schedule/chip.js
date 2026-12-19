// The room's next meeting in its header: "Design review · in 25 min", with Join while it's on (from
// ten minutes before). Shown when the room has one within a day.
import { icon } from '../../ui/icons.js'
import { h } from '../chat/dom.js'
import { openDetail, saneItems } from './detail.js'
import { relative, joinable, join, DAY } from './state.js'
import { t } from '../../i18n.js'
import { report, safely } from '../../safe.js'
import { joinLabel } from '../call/asks.js'

// Fills `element` (the header's slot) for the room, or empties it. A meeting this app can't
// read leaves the chip out; it never throws to the header
export function renderChip(element, roomId) {
  try {
    drawChip(element, roomId)
  } catch (err) {
    report(err)
    element.hidden = true
    element.replaceChildren()
  }
}

// The room's next occurrence that isn't over or cancelled (or the one whose call is going)
function nextIn(roomId, now) {
  return (
    saneItems().find(
      (item) => item.roomId === roomId && !item.cancelled && (item.end > now || item.callId)
    ) || null
  )
}

function drawChip(element, roomId) {
  const now = Date.now()
  const item = roomId ? nextIn(roomId, now) : null
  if (!item || (item.start - now > DAY && !joinable(item, now))) {
    element.hidden = true
    element.replaceChildren()
    return
  }
  const on = joinable(item, now)
  const open = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--pill meeting-chip__open',
      title: t('See the meeting'),
      'aria-label': item.title + ', ' + relative(item, now)
    },
    icon('calendar'),
    h('span', { class: 'meeting-chip__title' }, item.title),
    h('span', { class: 'meeting-chip__when' }, relative(item, now))
  )
  open.addEventListener(
    'click',
    safely(() => openDetail(item))
  )
  element.replaceChildren(open)
  // Ask to join while the room's switch holds you; none in the minute after a denial
  const word = on ? joinLabel(item.roomId, t('Join')) : null
  if (word !== null) {
    const go = h(
      'button',
      { type: 'button', class: 'btn btn--sm btn--pill btn--join meeting-chip__join' },
      word
    )
    go.addEventListener(
      'click',
      safely(() => join(item))
    )
    element.append(go)
  }
  element.classList.toggle('is-on', on)
  element.hidden = false
}
