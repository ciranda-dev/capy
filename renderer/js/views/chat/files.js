import * as bus from '../../bus.js'
import '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import '../../data/capy.js'
import '../../code.js'
import '../../ui/fit.js'
import '../../ui/viewer.js'
import '../../privacy.js'
import { veil } from '../../ui/veil.js'
import { h } from './dom.js'
import { measuredParts, sizeOf } from './incoming.js'
import './popups.js'
import { BYTES, COUNT } from '../../limits.js'
import { PHOTO, VIDEO, fileIcon, gridCount, kindOf, moreBadge } from './filewords.js'

export const MAX_FILE = BYTES.file
export const MAX_FILES = COUNT.filesPerMessage

const CHUNK = 768 * 1024

const jobs = []
let running = false
let nextRef = 0
const listeners = new Set()
const sharedListeners = new Set()
const failedListeners = new Set()

export function fileItem(file, name = file.name) {
  return {
    id: ++nextRef,
    file,
    name,
    size: file.size,
    type: file.type || 'application/octet-stream',
    url: URL.createObjectURL(file),
    record: null
  }
}

export function localThumb(item) {
  if (PHOTO.test(item.type)) {
    return h('img', { class: 'local-thumb', src: item.url, alt: '', decoding: 'async' })
  }
  if (VIDEO.test(item.type)) {
    const video = h('video', { class: 'local-thumb', src: item.url, preload: 'metadata' })
    video.muted = true
    return video
  }
  return h('span', { class: 'local-thumb local-thumb--file' }, fileIcon(item.name, item.type))
}

export function sendFiles(room, files, caption = '', extras = {}) {
  if (!room || files.length === 0) return false
  const list = files.slice(0, MAX_FILES).map((file) =>
    file instanceof window.File
      ? fileItem(file)
      : {
          id: ++nextRef,
          file: null,
          path: file.path,
          name: file.name,
          size: file.size,
          type: file.type,
          url: file.preview || '',
          record: null
        }
  )
  queue(room, list, caption, extras)
  return true
}

export function queue(room, list, caption, extras) {
  const rest = list.filter((item) => item.size <= MAX_FILE)
  const sends = [
    ...(rest.length > 0 ? [rest] : []),
    ...list.filter((item) => !rest.includes(item)).map((item) => [item])
  ]
  sends.forEach((items, at) => {
    jobs.push({
      ref: 'files-' + ++nextRef,
      roomId: room.id,
      caption: at === 0 ? caption : '',
      extras,
      items,
      total: items.reduce((sum, item) => sum + item.size, 0),
      sent: 0,
      state: 'sending',
      big: items.some((item) => item.size > MAX_FILE),
      messageId: null,
      row: null
    })
  })
  changed(null, true)
  run()
}

export function onShared(fn) {
  sharedListeners.add(fn)
  return () => sharedListeners.delete(fn)
}

export function onSendFailed(fn) {
  failedListeners.add(fn)
  return () => failedListeners.delete(fn)
}

async function run() {
  if (running) return
  running = true
  for (let job = next(); job; job = next()) {
    try {
      const records = []
      for (const item of job.items) {
        item.record ||= await upload(job, item)
        records.push(item.record)
      }
      const added = answer('files-added', job.ref, 'add-files')
      bus.send('add-files', {
        roomId: job.roomId,
        ref: job.ref,
        text: job.caption,
        files: records,
        ...job.extras
      })
      job.messageId = (await added).messageId
      job.state = 'sent'
      const shared = { roomId: job.roomId, messageId: job.messageId, items: job.items }
      for (const fn of sharedListeners) fn(shared)
    } catch {
      job.state = 'failed'
      for (const fn of failedListeners) fn({ roomId: job.roomId, items: job.items })
    }
    if (!job.cancelled) changed()
  }
  running = false
}

function next() {
  return jobs.find((job) => job.state === 'sending')
}

export function isSending() {
  return jobs.some((job) => job.state === 'sending')
}

function cancelSend(job) {
  job.cancelled = true
  bus.send('file-cancel', { roomId: job.roomId, draft: job.ref })
  forget(job)
  changed()
}

async function upload(job, item) {
  const before = sentBefore(job, item)
  const ref = job.ref + '-' + item.id
  const off = bus.on('file-progress', (message) => {
    if (message.ref !== ref) return
    job.sent = before + message.bytes
    job.speed = message.speed ?? null
    job.steady = message.steady === true
    changed(job)
  })
  try {
    const path = item.path || window.bridge.pathForFile?.(item.file) || ''
    item.path = path
    if (path) {
      const done = answer('file-done', ref, 'file-add')
      bus.send('file-add', { roomId: job.roomId, ref, path, draft: job.ref })
      return (await done).file
    }
    const started = answer('file-started', ref, 'file-start')
    const { roomId } = job
    const { name, type: mime, size } = item
    bus.send('file-start', { roomId, ref, name, mime, size, draft: job.ref })
    const { uploadId } = await started
    try {
      for (let at = 0; at < item.size; at += CHUNK) {
        const data = toBase64(await item.file.slice(at, at + CHUNK).arrayBuffer())
        const wrote = answer('file-progress', ref, 'file-chunk')
        bus.send('file-chunk', { roomId, ref, uploadId, data })
        await wrote
      }
      const done = answer('file-done', ref, 'file-end')
      bus.send('file-end', { roomId, ref, uploadId })
      return (await done).file
    } catch (err) {
      bus.send('file-abort', { roomId, uploadId })
      throw err
    }
  } finally {
    off()
  }
}

function sentBefore(job, item) {
  let bytes = 0
  for (const other of job.items) {
    if (other === item) break
    bytes += other.size
  }
  return bytes
}

function answer(type, ref, request) {
  return new Promise((resolve, reject) => {
    const offAnswer = bus.on(type, (message) => {
      if (message.ref !== ref) return
      stop()
      resolve(message)
    })
    const offError = bus.on('error', (message) => {
      if (message.request !== request) return
      stop()
      reject(new Error(message.message))
    })
    function stop() {
      offAnswer()
      offError()
    }
  })
}

function changed(job = null, started = false) {
  if (job?.row) {
    drawPending(job)
    return
  }
  for (const fn of listeners) fn(started)
}

export function onSendsChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function pendingRows(room, thread = null) {
  for (const job of [...jobs]) {
    if (job.state === 'sent' && room.known.has(job.messageId)) forget(job)
  }
  return jobs
    .filter((job) => job.roomId === room.id)
    .filter((job) =>
      thread === null
        ? !job.extras.thread || job.extras.also === true
        : job.extras.thread === thread && job.extras.also !== true
    )
    .map((job) => {
      job.row ||= pendingRow(job)
      drawPending(job)
      return job.row.element
    })
}

function forget(job) {
  for (const item of job.items) URL.revokeObjectURL(item.url)
  jobs.splice(jobs.indexOf(job), 1)
}

function pendingRow(job) {
  const media = job.items.filter((item) => PHOTO.test(item.type) || VIDEO.test(item.type))
  const bubble = h('div', { class: 'bubble bubble--mine bubble--files is-sending' })
  const body = h('div', { class: 'files' })
  if (media.length > 0) {
    const grid = h('div', { class: 'files-grid', dataset: { count: gridCount(media.length) } })
    media.slice(0, 4).forEach((item, place) => {
      const cell = h(
        'div',
        { class: 'files-cell' },
        localThumb(item),
        veil(VIDEO.test(item.type) ? 'video' : 'photo')
      )
      if (place === 3 && media.length > 4) cell.append(moreBadge(media.length - 4))
      grid.append(cell)
    })
    body.append(grid)
  }
  for (const item of job.items.filter((other) => !media.includes(other))) {
    body.append(
      h(
        'div',
        { class: 'file-card' },
        h('span', { class: 'file-card__icon' }, fileIcon(item.name, item.type)),
        h(
          'span',
          { class: 'file-card__text' },
          h('span', { class: 'file-card__name' }, item.name),
          h('span', { class: 'file-card__meta' }, kindOf(item) + ' · ' + sizeOf(item.size))
        ),
        veil('file', { compact: true })
      )
    )
  }
  const bar = h('span', {
    class: 'files-progress',
    role: 'progressbar',
    'aria-label': t('Adding to the room'),
    'aria-valuemin': '0',
    'aria-valuemax': '100'
  })
  bubble.append(body, bar)
  if (job.caption) bubble.append(h('span', { class: 'bubble__text' }, job.caption))
  const meta = h('span', { class: 'group__meta files-pending' })
  const element = h(
    'li',
    { class: 'group group--mine' },
    h('div', { class: 'group__stack-wrap' }, h('div', { class: 'group__stack' }, bubble), meta)
  )
  return { element, bubble, bar, meta, state: null }
}

function sendText(job, percent) {
  if (!(job.speed > 0)) return percent + '%'
  const left = job.steady ? Math.ceil((job.total - job.sent) / job.speed) : null
  const done = t('{done} of {size}', { done: sizeOf(job.sent), size: sizeOf(job.total) })
  return [percent + '%', done, ...measuredParts({ speed: job.speed, left })].join(' · ')
}

function drawPending(job) {
  const { bubble, bar, meta } = job.row
  const percent = job.total ? Math.min(100, Math.round((job.sent / job.total) * 100)) : 100
  bar.style.setProperty('--progress', percent + '%')
  bar.setAttribute('aria-valuenow', String(percent))
  bar.setAttribute('aria-valuetext', sendText(job, percent))
  bubble.classList.toggle('is-failed', job.state === 'failed')
  if (job.state === 'failed') {
    if (job.row.state === 'failed') return
    const retry = h(
      'button',
      { type: 'button', class: 'btn btn--sm files-pending__btn' },
      t('Retry')
    )
    const remove = h(
      'button',
      { type: 'button', class: 'btn btn--sm files-pending__btn' },
      t('Remove')
    )
    retry.addEventListener('click', () => {
      job.state = 'sending'
      changed()
      run()
    })
    remove.addEventListener('click', () => {
      forget(job)
      changed()
    })
    meta.replaceChildren(
      h('span', { class: 'files-pending__failed' }, icon('alert'), t("Couldn't send")),
      retry,
      remove
    )
  } else {
    const what =
      job.items.length === 1
        ? t('Adding {name}', { name: job.items[0].name })
        : t('Adding {count} files', { count: job.items.length })
    let cancel = ''
    if (job.big && job.state === 'sending') {
      if (!job.row.cancel) {
        job.row.cancel = h(
          'button',
          { type: 'button', class: 'btn btn--sm files-pending__btn' },
          t('Cancel')
        )
        job.row.cancel.addEventListener('click', () => cancelSend(job))
      }
      cancel = job.row.cancel
    }
    meta.replaceChildren(
      h('span', { class: 'spinner files-pending__spinner', 'aria-hidden': 'true' }),
      h('span', { class: 'files-pending__what' }, what),
      job.state === 'sent' ? '' : h('span', { class: 'mono' }, sendText(job, percent)),
      cancel
    )
  }
  job.row.state = job.state
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return window.btoa(text)
}

export function resetSends() {
  for (const job of [...jobs]) forget(job)
}
