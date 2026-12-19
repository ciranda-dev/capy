import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'

const SHOWN = ['downloading', 'waiting', 'locked', 'failed', 'manual', 'refused']
const watched = new Map()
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

export function rewatch(element) {
  const target = watched.get(element)
  if (target?.watching) send('watch-files', target)
}

export function retry(roomId, messageId) {
  bus.send('retry-files', { roomId, messageId })
}

export function download(roomId, messageId) {
  bus.send('download-files', { roomId, messageId })
}

export function statusLine({ over = false, compact = false, onRetry, onDownload = null }) {
  const text = h('span', { class: 'files-status__text' })
  const bar = h('span', {
    class: 'files-progress files-status__bar',
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    hidden: true
  })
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
    onDownload?.()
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

export function drawLine(line, { state, status, what = '', refused = null }) {
  const { element, text, bar, retry: again } = line
  const manual = state === 'manual' && line.downloads
  element.hidden = !SHOWN.includes(state) || (state === 'manual' && !manual)
  element.dataset.state = element.hidden ? '' : state
  again.hidden = state !== 'failed'
  line.download.hidden = !manual
  bar.hidden = state !== 'downloading'
  text.setAttribute('aria-hidden', state === 'downloading' ? 'true' : 'false')
  if (state === 'downloading') {
    const percent = status.size ? Math.min(100, Math.floor((status.bytes / status.size) * 100)) : 0
    bar.style.setProperty('--progress', percent + '%')
    bar.setAttribute('aria-valuenow', String(percent))
    bar.setAttribute('aria-label', t('Downloading'))
    text.textContent = progressText(status)
    bar.setAttribute('aria-valuetext', text.textContent)
  } else if (state === 'waiting') {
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

export function progressText(status, format = sizeOf) {
  const { bytes, size } = status
  const lead = t('Downloading · {done} of {size}', { done: format(bytes), size: format(size) })
  return [lead, ...measuredParts(status, format)].join(' · ')
}

export function measuredParts({ speed = null, left = null, sources = 0 }, format = sizeOf) {
  const parts = []
  if (Number.isFinite(speed) && speed > 0) parts.push(t('{speed}/s', { speed: format(speed) }))
  if (Number.isFinite(left) && left > 0) {
    parts.push(t('about {time} left', { time: timeOf(left) }))
  }
  if (sources === 1) parts.push(t('from 1 device'))
  else if (Number.isInteger(sources) && sources > 1) {
    parts.push(t('from {count} devices', { count: sources }))
  }
  return parts
}

export function timeOf(seconds) {
  if (seconds < 10) return Math.ceil(seconds) + ' s'
  if (seconds < 60) return Math.min(55, Math.round(seconds / 5) * 5) + ' s'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return minutes + ' min'
  return Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min'
}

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
