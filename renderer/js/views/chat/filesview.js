// A message's photos, videos and files in the room: photos inline (the worker's preview at once,
// then the photo), videos playing in place, sounds with a player, the rest as cards to save.
import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { openViewer } from '../../ui/viewer.js'
import * as privacy from '../../privacy.js'
import { veil } from '../../ui/veil.js'
import { h } from './dom.js'
import {
  download,
  drawLine,
  retry as retryFiles,
  rewatch,
  sizeOf,
  statusLine,
  unwatch,
  watchOnScreen
} from './incoming.js'
import { AUDIO, GIF, PHOTO, VIDEO, fileIcon, gridCount, kindOf, moreBadge } from './filewords.js'
import { bigCard } from './bigfiles.js'
import { fetchedAgain, removedNote } from './filesremoved.js'

const views = new Map() // room id + message id -> { element, files, cells, links, ready }

bus.on('files', ({ roomId, messageId, files }) => {
  const key = roomId + '/' + messageId
  const view = views.get(key)
  if (!view || !Array.isArray(files)) return
  // no links to what this device doesn't fetch by itself: its line has Download
  view.manual = files.some((file) => file?.manual)
  const again = fetchedAgain.has(key) ? '&again=' + fetchedAgain.get(key) : ''
  view.links = view.files.map((file, index) =>
    files[index]?.link ? files[index].link + again : null
  )
  fill(view)
  watchOnScreen(view.element, view.roomId, view.messageId)
})

// What this device has of a message's files while they're on screen ({ state, bytes, size,
// sources }): its photos load once they're all here
bus.on('file-progress', ({ roomId, messageId, ...status }) => {
  const view = views.get(roomId + '/' + messageId)
  if (!view) return
  view.status = status
  if (status.state !== 'failed') view.failed = false
  if (status.state === 'done') loadPhotos(view)
  drawStatus(view)
})

// Download was pressed and the worker takes it now: its links are asked for again
bus.on('files-asked', ({ roomId, messageId }) => askAgain(views.get(roomId + '/' + messageId)))

function askAgain(view) {
  if (!view) return
  view.manual = false
  view.links = null
  view.loaded = false
  view.asked = true
  bus.send('get-files', { roomId: view.roomId, messageId: view.messageId })
}

// Download automatically changed: every message on screen is asked again, once app.js has told
// the worker (after this key's own listeners ran)
settings.onChange('downloads', () =>
  setTimeout(() => {
    for (const view of views.values()) {
      if (view.removed) continue
      askAgain(view)
      rewatch(view.element)
    }
  })
)

// The room's views still waiting are asked again the next time it draws (errors don't say
// which message failed)
bus.on('error', ({ request, roomId }) => {
  if (request !== 'get-files') return
  for (const view of views.values()) if (view.roomId === roomId && !view.links) view.asked = false
})

// A message's files, made once per message so photos and players keep their state while the
// list draws again. author: the name of who sent it, for a big file's card
export function filesView(roomId, message, author = '') {
  const key = roomId + '/' + message.id
  if (message.files[0]?.big) return bigCard(roomId, message, author)
  const removed = !!message.removedHere
  let view = views.get(key)
  if (view && view.removed !== removed) {
    unwatch(view.element)
    view = null // freed up here, or back
  }
  if (view) view.author = author
  if (!view) {
    view = makeView(roomId, message, author)
    view.removed = removed
    views.set(key, view)
    if (removed) view.element.append(removedNote(roomId, message))
  }
  if (!view.links && !view.asked && !removed) {
    view.asked = true
    bus.send('get-files', { roomId, messageId: message.id })
  }
  return view.element
}

function makeView(roomId, message, author) {
  const files = message.files
  const media = []
  const others = []
  files.forEach((file, index) => {
    const entry = { file, index }
    if (PHOTO.test(file.type) || VIDEO.test(file.type)) media.push(entry)
    else others.push(entry)
  })
  const element = h('div', { class: 'files' })
  const view = { roomId, messageId: message.id, author, element, files, cells: [], links: null }
  Object.assign(view, { ready: [], asked: false, status: null, failed: false, loaded: false })
  Object.assign(view, { tries: 0, line: null })
  let grid = null
  if (media.length > 0) {
    grid = h('div', { class: 'files-grid', dataset: { count: gridCount(media.length) } })
    const { width, height } = media[0].file
    if (media.length === 1 && width && height) {
      grid.style.setProperty('--ratio', String(Math.min(1.9, Math.max(0.6, width / height))))
    }
    media.slice(0, 4).forEach((entry, place) => {
      const cell = mediaCell(view, entry, media)
      if (place === 3 && media.length > 4) cell.append(moreBadge(media.length - 4))
      grid.append(cell)
    })
    element.append(grid)
  }
  for (const entry of others) element.append(fileCard(view, entry))
  view.line = makeLine(view, grid)
  return view
}

// How a message's files are coming, over its photos (or under its file cards), with Try again
function makeLine(view, grid) {
  const line = statusLine({
    over: !!grid,
    onRetry: () => {
      view.failed = false
      view.loaded = false
      view.tries++
      view.status = view.status && { ...view.status, state: 'waiting' }
      drawStatus(view)
      retryFiles(view.roomId, view.messageId)
    },
    onDownload: () => download(view.roomId, view.messageId)
  })
  ;(grid || view.element).append(line.element)
  return line
}

function drawStatus(view) {
  const status = view.status
  const state = view.failed ? 'failed' : status?.state
  const busy = !!state && state !== 'done' && state !== 'failed' && state !== 'manual'
  view.element.setAttribute('aria-busy', busy ? 'true' : 'false')
  view.element.classList.toggle('is-manual', state === 'manual')
  drawLine(view.line, { state, status, what: whatOf(view.files) })
}

// What a message's attachments are, for its Download line: "Photo", "3 photos", "Video",
// "PDF", "4 files"
function whatOf(files) {
  const count = files.length
  if (files.every((file) => PHOTO.test(file.type))) {
    return count === 1 ? t('Photo') : t('{count} photos', { count })
  }
  if (files.every((file) => VIDEO.test(file.type))) {
    return count === 1 ? t('Video') : t('{count} videos', { count })
  }
  return count === 1 ? kindOf(files[0]) : t('{count} files', { count })
}

function mediaCell(view, entry, media) {
  const { file, index } = entry
  const video = VIDEO.test(file.type)
  const cell = h('button', {
    type: 'button',
    class: 'files-cell' + (video ? ' files-cell--video' : ''),
    'aria-label': video
      ? t('Play {name}', { name: file.name })
      : t('Open {name}', { name: file.name }),
    title: file.name
  })
  const img = h('img', { class: 'files-cell__img is-preview', alt: '', decoding: 'async' })
  if (file.preview) img.src = file.preview
  else img.hidden = true
  cell.append(img)
  if (file.type === GIF) {
    cell.classList.add('files-cell--gif')
    cell.append(h('span', { class: 'files-cell__gif mono', 'aria-hidden': 'true' }, 'GIF'))
  }
  if (video) {
    cell.append(h('span', { class: 'files-cell__play', 'aria-hidden': 'true' }, icon('play')))
    if (file.duration) {
      cell.append(h('span', { class: 'files-cell__badge mono' }, clockOf(file.duration)))
    }
  }
  // what the privacy screen says over it while it hides it
  cell.append(veil(file.type === GIF ? 'gif' : video ? 'video' : 'photo'))
  cell.addEventListener('click', (event) => {
    event.stopPropagation()
    // with the privacy screen on, nothing opens: the pointer on it shows it where it is
    if (privacy.on()) {
      privacy.reveal(cell)
      return
    }
    if (video) playInPlace(view, cell, entry)
    else openPhotoViewer(view, media, entry)
  })
  view.cells.push({ index, img, video })
  return cell
}

// A video plays where its poster was, from the blob server, which answers range requests
function playInPlace(view, cell, entry) {
  const link = view.links?.[entry.index]
  if (!link) return
  const player = h('video', {
    class: 'files-cell__video',
    controls: true,
    autoplay: true,
    playsinline: true,
    preload: 'auto',
    src: link
  })
  if (entry.file.preview) player.poster = entry.file.preview
  const holder = h('div', { class: 'files-cell files-cell--playing' }, player)
  player.addEventListener('error', () => {
    holder.replaceWith(fileCard(view, entry, t("This video can't play here. Save it to watch it.")))
  })
  cell.replaceWith(holder)
  player.focus()
}

// Photos wait until all their bytes are here: a request that hangs holds one of the page's few
// connections to the blob server, and other photos would wait behind it
function fill(view) {
  if (view.status?.state === 'done') loadPhotos(view)
  for (const fn of view.ready.splice(0)) fn()
}

// Photos load in full behind their previews; one that doesn't load says so, with Try again
function loadPhotos(view) {
  if (view.loaded || !view.links) return
  view.loaded = true
  const again = view.tries > 0 ? '&try=' + view.tries : ''
  for (const { index, img, video } of view.cells) {
    const link = view.links[index]
    if (!link || video) continue
    const full = new window.Image()
    full.decoding = 'async'
    full.onload = () => {
      img.src = link + again
      img.hidden = false
      img.classList.remove('is-preview')
    }
    full.onerror = () => {
      view.failed = true
      view.loaded = false
      drawStatus(view)
    }
    full.src = link + again
  }
}

function whenLinked(view, fn) {
  if (view.links) fn()
  else view.ready.push(fn)
}

function fileCard(view, { file, index }, note = '') {
  const save = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--round file-card__save',
      'aria-label': t('Save {name}', { name: file.name }),
      title: t('Save')
    },
    icon('download')
  )
  const card = h(
    'div',
    { class: 'file-card' },
    h('span', { class: 'file-card__icon' }, fileIcon(file.name, file.type)),
    h(
      'span',
      { class: 'file-card__text' },
      h('span', { class: 'file-card__name' }, file.name),
      h('span', { class: 'file-card__meta' }, note || kindOf(file) + ' · ' + sizeOf(file.size))
    ),
    veil('file', { compact: true }),
    save
  )
  if (AUDIO.test(file.type)) {
    const player = h('audio', { class: 'file-card__audio', controls: true, preload: 'none' })
    whenLinked(view, () => {
      if (view.links[index]) player.src = view.links[index]
    })
    card.classList.add('file-card--audio')
    card.append(player)
  }
  save.addEventListener('click', (event) => {
    event.stopPropagation()
    saveFile(view, index, file.name, save)
  })
  return card
}

// A download Electron hands to the system's save dialog (no will-download handler sets a path)
async function saveFile(view, index, name, button) {
  const link = view.links?.[index]
  if (!link || button.disabled) return
  button.disabled = true
  button.classList.remove('is-failed')
  button.classList.add('is-busy')
  button.setAttribute('aria-busy', 'true')
  try {
    const response = await fetch(link)
    if (!response.ok) throw new Error('The file server answered ' + response.status)
    const url = URL.createObjectURL(await response.blob())
    const a = h('a', { href: url, download: name, hidden: true })
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    button.title = t('Save')
  } catch {
    button.classList.add('is-failed')
    button.title = t("Couldn't save it. Try again")
  } finally {
    button.disabled = false
    button.classList.remove('is-busy')
    button.removeAttribute('aria-busy')
  }
}

// A message's photos full size in the shared viewer (ui/viewer.js), with Save
function openPhotoViewer(view, media, entry) {
  const photos = media.filter((other) => PHOTO.test(other.file.type))
  openViewer({
    photos: photos.map(({ file, index }) => ({
      src: view.links?.[index] || file.preview || '',
      alt: file.name,
      name: file.name,
      meta: (file.width ? `${file.width}×${file.height} · ` : '') + sizeOf(file.size),
      index,
      file
    })),
    at: Math.max(0, photos.indexOf(entry)),
    actions: [
      {
        icon: 'download',
        label: t('Save'),
        title: t('Save'),
        onClick: (photo, button) => saveFile(view, photo.index, photo.file.name, button)
      }
    ]
  })
}

function clockOf(seconds) {
  const whole = Math.round(seconds)
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

export function resetViews() {
  for (const view of views.values()) unwatch(view.element)
  views.clear()
}
