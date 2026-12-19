import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { getMe } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'
import { sendFiles, onShared } from './files.js'
import { sizeOf } from './incoming.js'
import { BYTES, COUNT } from '../../limits.js'

const GIF = 'image/gif'
const RECENT_MAX = 24
const MAX_PREVIEW = 96 * 1024
const MAX_FILES = COUNT.filesPerMessage
const MAX_FILE = BYTES.file

let host = null
let input = null
let body = null
let query = ''
let notice = ''
const links = new Map()
const asked = new Set()

export function mountGifs(element, callbacks) {
  host = callbacks
  input = h('input', { type: 'file', accept: '.gif,image/gif', multiple: true, hidden: true })
  input.tabIndex = -1
  element.append(input)
  input.addEventListener('change', () => {
    const files = [...input.files]
    input.value = ''
    send(files)
  })
}

export function bindGifs(callbacks) {
  host = callbacks
}

export function renderGifs(target, search = '') {
  body = target
  query = search.trim().toLowerCase()
  draw()
}

export function leaveGifs() {
  body = null
  notice = ''
}

export function sendFirst() {
  const first = matching()[0]
  if (first) sendRecent(first)
}

function recents() {
  const key = getMe()?.key
  const all = settings.get('recentGifs') || {}
  return key && Array.isArray(all[key]) ? all[key] : []
}

function keep(list) {
  const key = getMe()?.key
  if (!key) return
  const all = { ...(settings.get('recentGifs') || {}) }
  all[key] = list.slice(0, RECENT_MAX)
  settings.set('recentGifs', all)
}

onShared(({ roomId, messageId, items }) => {
  const sent = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.type === GIF && item.path)
  if (sent.length === 0) return
  const paths = new Set(sent.map(({ item }) => item.path))
  const fresh = sent.map(({ item, index }) => {
    const record = item.record || {}
    const preview =
      typeof record.preview === 'string' && record.preview.length <= MAX_PREVIEW
        ? record.preview
        : ''
    return {
      path: item.path,
      name: item.name,
      size: item.size,
      preview,
      width: record.width || 0,
      height: record.height || 0,
      roomId,
      messageId,
      index,
      at: Date.now()
    }
  })
  keep([...fresh.reverse(), ...recents().filter((gif) => !paths.has(gif.path))])
  if (body) draw()
})

bus.on('files', ({ roomId, messageId, files }) => {
  const key = roomId + '/' + messageId
  if (!asked.has(key) || !Array.isArray(files)) return
  links.set(
    key,
    files.map((file) => file?.link || null)
  )
  if (body) draw()
})

function matching() {
  const list = recents()
  return query ? list.filter((gif) => gif.name.toLowerCase().includes(query)) : list
}

function isGif(file) {
  return file.type === GIF || /\.gif$/i.test(file.name)
}

function send(files) {
  const room = host?.room()
  if (!room || room.secure) return
  const all = files.filter(isGif)
  const gifs = all.filter((file) => file.size <= MAX_FILE)
  if (gifs.length === 0) {
    notice =
      all.length > 0
        ? t('A GIF can be up to {size}.', { size: sizeOf(MAX_FILE) })
        : 'Only GIFs go here. Attach other files with the paperclip.'
    if (body) draw()
    return
  }
  notice =
    gifs.length < all.length
      ? t('GIFs over {size} were left out.', { size: sizeOf(MAX_FILE) })
      : gifs.length < files.length
        ? 'Only the GIFs were sent. Attach other files with the paperclip.'
        : gifs.length > MAX_FILES
          ? `A message takes up to ${MAX_FILES} files, so only the first ${MAX_FILES} were sent.`
          : ''
  sendFiles(room, gifs)
  if (notice && body) draw()
  else host.close()
}

function sendRecent(gif) {
  const room = host?.room()
  if (!room || room.secure) return
  if (gif.size > MAX_FILE) {
    notice = t('A GIF can be up to {size}.', { size: sizeOf(MAX_FILE) })
    if (body) draw()
    return
  }
  sendFiles(room, [
    { path: gif.path, name: gif.name, size: gif.size, type: GIF, preview: gif.preview }
  ])
  host.close()
}

function forget(gif) {
  keep(recents().filter((other) => other.path !== gif.path))
  if (body) draw()
}

function draw() {
  const choose = h(
    'button',
    { type: 'button', class: 'btn btn--sm gif-add__btn' },
    icon('upload'),
    'Choose GIFs'
  )
  choose.addEventListener('click', () => input.click())
  const add = h(
    'div',
    { class: 'gif-add' },
    h('span', { class: 'gif-add__mark mono', 'aria-hidden': 'true' }, 'GIF'),
    h(
      'span',
      { class: 'gif-add__text' },
      h('strong', {}, 'GIFs from your computer'),
      h(
        'span',
        {},
        'Choose one, or drop it in the room. It goes to the room like a photo. Nothing comes from the web.'
      )
    ),
    choose
  )
  const parts = [add]
  if (notice) parts.push(h('p', { class: 'gif-notice', role: 'status' }, notice))
  const list = matching()
  if (recents().length === 0) {
    parts.push(
      h('h3', { class: 'picker__heading' }, 'RECENT'),
      h('p', { class: 'picker__none' }, 'GIFs you send show up here, ready to send again.')
    )
  } else if (list.length === 0) {
    parts.push(
      h('h3', { class: 'picker__heading' }, 'RECENT'),
      h('p', { class: 'picker__none' }, 'No recent GIF named “' + query + '”.')
    )
  } else {
    parts.push(
      h('h3', { class: 'picker__heading' }, query ? 'RESULTS' : 'RECENT'),
      h('div', { class: 'gif-grid' }, ...list.map(tile))
    )
  }
  body.replaceChildren(...parts)
}

function tile(gif) {
  const key = gif.roomId + '/' + gif.messageId
  if (!asked.has(key)) {
    asked.add(key)
    bus.send('get-files', { roomId: gif.roomId, messageId: gif.messageId })
  }
  const link = links.get(key)?.[gif.index] || ''
  const img = h('img', { class: 'gif-tile__img', alt: '', decoding: 'async', draggable: 'false' })
  img.src = link || gif.preview
  img.hidden = !img.src
  img.addEventListener('error', () => {
    if (img.src !== gif.preview && gif.preview) img.src = gif.preview
    else img.hidden = true
  })
  const button = h(
    'button',
    {
      type: 'button',
      class: 'gif-tile',
      'aria-label': 'Send ' + gif.name,
      title: gif.name
    },
    img,
    h('span', { class: 'gif-tile__name' }, gif.name)
  )
  button.addEventListener('click', () => sendRecent(gif))
  const remove = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--round btn--stage gif-tile__remove',
      'aria-label': 'Remove ' + gif.name + ' from recent',
      title: 'Remove from recent'
    },
    icon('x')
  )
  remove.addEventListener('click', (event) => {
    event.stopPropagation()
    forget(gif)
  })
  return h('div', { class: 'gif-tile__wrap' }, button, remove)
}
