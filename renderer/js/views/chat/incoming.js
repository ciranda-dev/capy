// What this device has of a message's files, voice message or video message, said the same way
// everywhere: the worker measures it while the message is on screen (workers/lib/
// incoming.js: { state, bytes, size, sources }) and this draws it. A line of words and a progress
// bar, with Try again once it failed; only what was measured, never a guess.
//
// watchOnScreen asks the worker to download a message's blocks while its element is on screen and
// to stop when it leaves (scrolled away, another room): nothing is asked for that nobody looks at.
// With Download automatically off (Settings → Privacy & security) the worker
// fetches nothing of most attachments by itself: their state is 'manual' and the line says what
// it is and how big, with a Download button (download()); a voice message no device takes (past
// 5 minutes, or heavier than one is) is 'refused', and the line says why.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'

// the states with something to say
const SHOWN = ['downloading', 'waiting', 'locked', 'failed', 'manual', 'refused']
const watched = new Map() // element -> { roomId, messageId, watching }
const onScreen =
  typeof window.IntersectionObserver === 'function'
    ? new window.IntersectionObserver((entries) => {
        for (const entry of entries) {
          const target = watched.get(entry.target)
          if (!target || target.watching === entry.isIntersecting) continue
          target.watching = entry.isIntersecting
          send(target.watching ? 'watch-files' : 'unwatch-files', target)
        }
      })
    : null

function send(type, { roomId, messageId }) {
  bus.send(type, { roomId, messageId })
}

export function watchOnScreen(element, roomId, messageId) {
  if (watched.has(element)) return
  const target = { roomId, messageId, watching: false }
  watched.set(element, target)
  if (onScreen) onScreen.observe(element)
  else {
    target.watching = true
    send('watch-files', target)
  }
}

export function unwatch(element) {
  const target = watched.get(element)
  if (!target) return
  watched.delete(element)
  onScreen?.unobserve(element)
  if (target.watching) send('unwatch-files', target)
}

// Asks again while on screen: a video message that had not ended when it was looked at (the worker
// said nothing yet) has, and now there is something to measure
export function rewatch(element) {
  const target = watched.get(element)
  if (target?.watching) send('watch-files', target)
}

export function retry(roomId, messageId) {
  bus.send('retry-files', { roomId, messageId })
}

// A card's Download. The worker answers 'files-asked' (the view asks for its links
// again) and 'file-progress' as it comes
export function download(roomId, messageId) {
  bus.send('download-files', { roomId, messageId })
}

// The line: over a photo grid or a player (`over`), or plain under a card; `compact` is a voice
// message's, one small row. onRetry() when Try again is pressed, onDownload() when Download is
export function statusLine({ over = false, compact = false, onRetry, onDownload = null }) {
  const text = h('span', { class: 'files-status__text' })
  const bar = h('span', {
    class: 'files-progress files-status__bar',
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    hidden: true
  })
  // small buttons of the standard; over a picture they take its round's fill (.btn--stage)
  const kind = over ? 'btn btn--sm btn--stage files__again' : 'btn btn--sm files__again'
  const again = h(
    'button',
    { type: 'button', class: kind + ' files-status__retry', hidden: true },
    t('Try again')
  )
  again.addEventListener('click', (event) => {
    event.stopPropagation()
    onRetry()
  })
  const fetch = h(
    'button',
    { type: 'button', class: kind + ' files-status__download', hidden: true },
    t('Download')
  )
  fetch.addEventListener('click', (event) => {
    event.stopPropagation()
    onDownload?.() // the worker takes a second one as the first
  })
  const element = h(
    'div',
    {
      class:
        'files-status' +
        (over ? ' files-status--over' : '') +
        (compact ? ' files-status--compact' : ''),
      role: 'status',
      hidden: true
    },
    h('span', { class: 'files-status__row' }, text, again, fetch),
    bar
  )
  return { element, text, bar, retry: again, download: fetch, downloads: !!onDownload }
}

// Draws `state` ('downloading', 'waiting', 'locked', 'failed', 'manual' and
// 'refused'; anything else says nothing) with the measured `status` ({ bytes, size }). `what` is
// what the attachments are ("Photo", "3 files"), said with their size while they wait for
// Download; `refused` why no device takes a voice message ('long' or 'big'). Returns the words
// said ('' for none), which a player gives its Play button as the reason it waits
export function drawLine(line, { state, status, what = '', refused = null }) {
  const { element, text, bar, retry: again } = line
  // a line with no Download button (a big file's) has nothing to say for 'manual'
  const manual = state === 'manual' && line.downloads
  element.hidden = !SHOWN.includes(state) || (state === 'manual' && !manual)
  element.dataset.state = element.hidden ? '' : state
  again.hidden = state !== 'failed'
  line.download.hidden = !manual
  bar.hidden = state !== 'downloading'
  // The bytes as they go are the progress bar's to say, not the live region's at every report
  text.setAttribute('aria-hidden', state === 'downloading' ? 'true' : 'false')
  if (state === 'downloading') {
    const percent = status.size ? Math.min(100, Math.floor((status.bytes / status.size) * 100)) : 0
    bar.style.setProperty('--progress', percent + '%')
    bar.setAttribute('aria-valuenow', String(percent))
    bar.setAttribute('aria-label', t('Downloading'))
    text.textContent = progressText(status)
    bar.setAttribute('aria-valuetext', text.textContent)
  } else if (state === 'waiting') {
    // any member's device or the blind peer could have it, not only its sender's
    text.textContent = t('No device connected to you has it yet')
  } else if (state === 'locked') text.textContent = t("Waiting for the message's key")
  else if (state === 'failed') text.textContent = t("Couldn't download")
  else if (manual) {
    text.textContent = status?.size ? what + ' · ' + sizeOf(status.size) : what
  } else if (state === 'refused') {
    text.textContent =
      refused === 'long'
        ? t('Voice messages are up to 5 minutes, so Capy didn’t take this one in')
        : t('This is heavier than a voice message can be, so Capy didn’t take it in')
  } else text.textContent = ''
  text.title = text.textContent
  return element.hidden ? '' : text.textContent
}

// "Downloading · 3.2 of 8.4 MB · 1.1 MB/s · about 5 s left · from 2 devices": the bytes as the worker
// counted them, then only what it measured (a speed once there is a second of blocks, a time left
// once the speed is steady, who has it)
export function progressText(status, format = sizeOf) {
  const { bytes, size } = status
  const lead = t('Downloading · {done} of {size}', { done: format(bytes), size: format(size) })
  return [lead, ...measuredParts(status, format)].join(' · ')
}

// The measured parts of a transfer's line, each only when the worker has it: its speed, the time
// left (only said at a steady speed, so always "about") and from how many devices it comes
// (`sources`). Every transfer in the app says them the same way
export function measuredParts({ speed = null, left = null, sources = 0 }, format = sizeOf) {
  const parts = []
  // only numbers, whatever a message held (a speed of "fast" or a time of Infinity says nothing)
  if (Number.isFinite(speed) && speed > 0) parts.push(t('{speed}/s', { speed: format(speed) }))
  if (Number.isFinite(left) && left > 0) {
    parts.push(t('about {time} left', { time: timeOf(left) }))
  }
  // devices, not people: one person's two devices, or the team's blind peer, count each
  if (sources === 1) parts.push(t('from 1 device'))
  else if (Number.isInteger(sources) && sources > 1) {
    parts.push(t('from {count} devices', { count: sources }))
  }
  return parts
}

// Seconds as a short time: 5 s, 40 s, 3 min, 1 h 5 min
export function timeOf(seconds) {
  if (seconds < 10) return Math.ceil(seconds) + ' s'
  if (seconds < 60) return Math.min(55, Math.round(seconds / 5) * 5) + ' s'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return minutes + ' min'
  return Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min'
}

// In KB, MB, GB and TB of 10^3, 10^6, 10^9 and 10^12 bytes, as the models' sizes are
// (settings/notes.js). TB too, since a big file has no cap of its own
export function sizeOf(bytes) {
  if (bytes < 1000) return bytes + ' B'
  if (bytes < 1e6) return Math.round(bytes / 1e3) + ' KB'
  const mb = bytes / 1e6
  if (mb >= 1e6) {
    const tb = mb / 1e6
    return (tb < 10 ? tb.toFixed(1) : Math.round(tb)) + ' TB'
  }
  if (mb >= 1000) {
    const gb = mb / 1000
    return (gb < 10 ? gb.toFixed(1) : Math.round(gb)) + ' GB'
  }
  return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' MB'
}
