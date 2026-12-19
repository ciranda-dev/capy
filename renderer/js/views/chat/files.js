// Sending photos, videos and files into a room, one after the other, shown with their progress
// as your message until it's in the room
import * as bus from '../../bus.js'
// still loaded here, so every module loads in the order it did
import '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
// still loaded here, so every module loads in the order it did
import '../../data/capy.js'
import '../../code.js'
import '../../ui/fit.js'
import '../../ui/viewer.js'
import '../../privacy.js'
import { veil } from '../../ui/veil.js'
import { h } from './dom.js'
import { measuredParts, sizeOf } from './incoming.js'
// still loaded here, so every module loads in the order it did
import './popups.js'
import { BYTES, COUNT } from '../../limits.js'
import { PHOTO, VIDEO, fileIcon, gridCount, kindOf, moreBadge } from './filewords.js'

// The most the team's machines carry for a room: over it a file is a big one, with no cap of its own
export const MAX_FILE = BYTES.file
export const MAX_FILES = COUNT.filesPerMessage

const CHUNK = 768 * 1024 // bytes of a pasted file per pipe frame (1 MB in base64)

const jobs = [] // sends, oldest first: { ref, roomId, caption, items, total, sent, state, messageId, row }
let running = false
let nextRef = 0
const listeners = new Set()
const sharedListeners = new Set()

// A file picked, dropped or pasted in the page, ready to send
export function fileItem(file, name = file.name) {
  return {
    id: ++nextRef,
    file,
    name,
    size: file.size,
    type: file.type || 'application/octet-stream',
    url: URL.createObjectURL(file),
    record: null // what the worker answered once it has the file
  }
}

// A file still on this computer: the photo, the video's first frame, or its icon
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

// Sends at once, without the tray: files picked in the page, or files on this computer by their
// path ({ path, name, size, type, preview }), which the worker reads itself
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
          url: file.preview || '', // a data: URL, nothing to revoke
          record: null
        }
  )
  queue(room, list, caption, extras)
  return true
}

// A file over MAX_FILE goes in a send of its own, after the others, which keep the caption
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
      state: 'sending', // then 'sent' (waiting for the message in the room) or 'failed'
      big: items.some((item) => item.size > MAX_FILE),
      messageId: null,
      row: null
    })
  })
  changed(null, true)
  run()
}

// fn({ roomId, messageId, items: [{ name, type, size, path, record }] }): files sent from
// this device are in a message. path is '' for a pasted file
export function onShared(fn) {
  sharedListeners.add(fn)
  return () => sharedListeners.delete(fn)
}

// Sends go one after the other, so every reply belongs to the one running
async function run() {
  if (running) return
  running = true
  for (let job = next(); job; job = next()) {
    try {
      const records = []
      for (const item of job.items) {
        item.record ||= await upload(job, item) // a retry doesn't send a file twice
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
    }
    if (!job.cancelled) changed()
  }
  running = false
}

function next() {
  return jobs.find((job) => job.state === 'sending')
}

// A send of files still on its way into the worker: a restart waits for it
export function isSending() {
  return jobs.some((job) => job.state === 'sending')
}

// A big file's send given up while it's read: the worker stops the read and drops what it wrote
function cancelSend(job) {
  job.cancelled = true
  bus.send('file-cancel', { roomId: job.roomId, draft: job.ref })
  forget(job)
  changed()
}

// One file to the worker; resolves with its record for the message
async function upload(job, item) {
  const before = sentBefore(job, item)
  const ref = job.ref + '-' + item.id
  const off = bus.on('file-progress', (message) => {
    if (message.ref !== ref) return
    job.sent = before + message.bytes
    // a time left is said only when the worker's read was steady
    job.speed = message.speed ?? null
    job.steady = message.steady === true
    changed(job)
  })
  try {
    const path = item.path || window.bridge.pathForFile?.(item.file) || ''
    item.path = path
    if (path) {
      const done = answer('file-done', ref, 'file-add')
      // every file of a send goes in the same core, which the message's delete shreds
      bus.send('file-add', { roomId: job.roomId, ref, path, draft: job.ref })
      return (await done).file
    }
    // Not on disk (pasted): its bytes, in pieces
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

// The worker's answer with `ref`, or its error for `request`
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

// Progress redraws the send's own row; anything else, the room
function changed(job = null, started = false) {
  if (job?.row) {
    drawPending(job)
    return
  }
  for (const fn of listeners) fn(started)
}

// fn(started): your sends changed (one started, finished or failed): the room draws again,
// and follows a send you just started
export function onSendsChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Your sends not in the room's history yet; `thread`: a thread's id, for its panel's own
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

// "42%", and once the worker measures the read: "42% · 3.2 of 7.6 MB · 38 MB/s · about 5 s left"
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
    // the percent is what this device read into the room's store, which nobody has yet: "adding"
    const what =
      job.items.length === 1
        ? t('Adding {name}', { name: job.items[0].name })
        : t('Adding {count} files', { count: job.items.length })
    // made once, so the progress that redraws the row doesn't swap it under the pointer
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
