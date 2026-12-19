// The picker's GIFs tab, peer to peer only: GIFs come from this computer and go to the
// room as files (files.js): the worker reads each one by its path into the room's
// Hyperblobs core, and everyone's app plays it from the room. There is no GIF search and
// nothing is fetched from the web. The GIFs this identity sent from this device are offered
// again under Recent: kept in this device's settings with their path and the preview the worker
// made, sent again by their path, and shown moving from the room they were sent in while it's
// open here.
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
const MAX_PREVIEW = 96 * 1024 // characters, as the worker's limit
const MAX_FILES = COUNT.filesPerMessage // as every device takes them (limits.js)
// bytes: the most a file goes as an ordinary one (the worker's SEND_FILE); a bigger GIF would go as a big file,
// a card to download rather than a GIF that plays in the room
const MAX_FILE = BYTES.file

let host = null // { room(), close() } from the picker
let input = null // the hidden file picker, GIFs only
let body = null // where the tab draws, while it's the one on screen
let query = ''
let notice = ''
const links = new Map() // room id + message id -> [link], from the worker's get-files
const asked = new Set()

// host: { room(): the room the composer writes to, close(): close the picker }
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

// The picker went to another composer
export function bindGifs(callbacks) {
  host = callbacks
}

// The tab, drawn into `target` (the picker's body); `search` filters Recent by name
export function renderGifs(target, search = '') {
  body = target
  query = search.trim().toLowerCase()
  draw()
}

// The tab is gone from screen
export function leaveGifs() {
  body = null
  notice = ''
}

// Enter in the search: the first recent GIF that matches goes
export function sendFirst() {
  const first = matching()[0]
  if (first) sendRecent(first)
}

// What this device remembers: the GIFs sent from it, newest first, by identity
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

// A GIF sent from here with its path joins Recent (once per path, newest first)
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

// Links to the GIFs as the rooms serve them, so Recent moves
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
    // a Recent GIF saved earlier can be bigger than today's limit
    notice = t('A GIF can be up to {size}.', { size: sizeOf(MAX_FILE) })
    if (body) draw()
    return
  }
  sendFiles(room, [
    { path: gif.path, name: gif.name, size: gif.size, type: GIF, preview: gif.preview }
  ])
  // It goes to the front of Recent once it's in the room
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
  // The room's copy failed to load (the room is gone): the still preview instead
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
      // over the GIF: a small round of the standard on a picture (.btn--stage)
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
