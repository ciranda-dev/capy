// Avatars: a circle in one of five looks (lilac, mint, honey, sky, rose) with the first letter of the name. People pick
// their look; a room's look comes from its invite, which every member holds, so a room has the same colour on every
// device. A person with a profile photo shows it instead: the worker checks each one (a small WebP, signed) and hands it
// over as a data URL, which the views register here by identity key, so every avatar of that key shows it, the ones
// already on screen included. An avatar made with `zoom` opens in the shared viewer (ui/viewer.js) with the person's
// name and #tag under it: their photo, or their letter, large, on the colour of their look, drawn here as a picture of
// the app's own. The places that say `zoom` are the ones a person is named in: a message's author, the member list and
// a person's card, a call's tile, your own chip and Settings → Profile. A room's picture opens the same way
// (`kind: 'room'`): its picture, or its letter, large, with the room's name under it and no #tag. While the privacy
// screen is on a picture is not drawn (privacy.css) and doesn't open full size: the pointer on it shows it where it
// is, as a photo in the messages does.
import { t } from '../i18n.js'
import { openViewer } from './viewer.js'
export const LOOKS = ['lilac', 'mint', 'honey', 'sky', 'rose']
const PHOTO = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/

const photos = new Map() // identity key -> data URL

export function initialOf(name) {
  const first = [...String(name || '?').trim()][0] || '?'
  return first.toUpperCase()
}

export function lookOf(seed) {
  let h = 2166136261 // FNV-1a
  for (const char of String(seed || '')) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
  return (h >>> 0) % LOOKS.length
}

// The photo the worker gave for a key, or null for none (anything but a WebP data URL counts
// as none)
export function setPhoto(key, url) {
  if (typeof key !== 'string' || !key) return
  const next = typeof url === 'string' && PHOTO.test(url) ? url : null
  if ((photos.get(key) || null) === next) return
  if (next) photos.set(key, next)
  else photos.delete(key)
  for (const element of document.querySelectorAll('.avatar[data-key]')) {
    if (element.dataset.key === key) paintPhoto(element, next)
  }
}

export function photoOf(key) {
  return photos.get(key) || null
}

// The statuses with a dot of their own (Invisible's is hollow)
const MARKED = ['away', 'busy', 'invisible']

// { key (identity, for its photo), photo (a data URL to show instead, e.g. a draft), name, look (0-4) or seed, size
// in px, online, dark (the muted room style), status ('away', 'busy' or 'invisible', the dot's look; 'active' or none
// is the usual green), zoom (true opens the picture big, as a button the keyboard reaches; 'pointer' for an avatar
// inside a button or a row that is one already, which only a click opens), who (the identity whose #tag the viewer
// shows; the key by default), kind ('room' for a room's picture: the viewer names the room, with no #tag) }
export function avatar({
  key,
  photo,
  name,
  look,
  seed,
  size = 40,
  online = false,
  dark = false,
  status = null,
  zoom = false,
  who = key,
  kind = null
} = {}) {
  const element = document.createElement('span')
  element.className = dark ? 'avatar avatar--dark' : 'avatar'
  element.setAttribute('aria-hidden', 'true')
  element.style.setProperty('--avatar-size', size + 'px')
  const index = Number.isInteger(look) ? look : lookOf(seed ?? name)
  if (!dark) element.style.setProperty('--avatar-bg', `var(--look-${index % LOOKS.length})`)
  element.textContent = initialOf(name)
  if (typeof key === 'string' && key) element.dataset.key = key
  if (zoom) {
    element.dataset.zoom = zoom === 'pointer' ? 'pointer' : 'button'
    if (typeof who === 'string' && who) element.dataset.who = who
    if (name) element.dataset.name = name
    if (kind === 'room') element.dataset.kind = 'room'
    syncZoom(element) // a letter is a button too
  }
  const url = photo !== undefined ? photo : photoOf(key)
  if (typeof url === 'string' && PHOTO.test(url)) paintPhoto(element, url)
  if (online) {
    const dot = document.createElement('span')
    dot.className = 'avatar__online'
    // ('invisible' only ever on your own avatar: others see you as not connected)
    if (MARKED.includes(status)) dot.classList.add('avatar__online--' + status)
    // The colour is not the only way to tell: its word is the dot's name
    const word =
      status === 'away'
        ? t('Away')
        : status === 'busy'
          ? t('Busy')
          : status === 'invisible'
            ? t('Invisible')
            : t('Active')
    dot.setAttribute('role', 'img')
    dot.setAttribute('aria-label', word)
    dot.title = word
    element.append(dot)
  }
  return element
}

function paintPhoto(element, url) {
  element.querySelector(':scope > .avatar__photo')?.remove()
  element.classList.toggle('avatar--photo', !!url)
  syncZoom(element)
  if (!url) return
  const img = document.createElement('img')
  img.className = 'avatar__photo'
  img.alt = ''
  img.draggable = false
  img.decoding = 'async'
  img.src = url
  element.prepend(img)
}

// A zoomable avatar is a button for the keyboard and screen readers, with a photo or with
// only a letter: either opens the viewer
function syncZoom(element) {
  if (element.dataset.zoom !== 'button') return
  const { name, tag } = whoIs(element.dataset.name, element.dataset.who)
  const who = name || tag
  element.removeAttribute('aria-hidden')
  element.setAttribute('role', 'button')
  element.setAttribute(
    'aria-label',
    element.dataset.kind === 'room'
      ? t('See the picture of {name}', { name: element.dataset.name || '' })
      : element.classList.contains('avatar--photo')
        ? t('See {name}’s photo', { name: who })
        : t('See {name}’s profile', { name: who })
  )
  element.tabIndex = 0
}

// The name and #tag under a profile photo. The views pass the tag as the name for someone
// with no name, which is then shown once, as the tag
export function whoIs(name, key) {
  const tag = '#' + String(key || '').slice(0, 4)
  const clean = String(name || '').trim()
  return { name: clean && clean !== tag && clean !== tag.slice(1) ? clean : '', tag }
}

// What a colour may look like in the SVG below (a hex, or an rgb() the page computed), and
// nothing that could close an attribute
const COLOUR = /^[#a-zA-Z0-9(),.%\s/-]{1,64}$/

function escapeXml(text) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

// The picture of someone with no photo: their letter, large, on their look's colour, as an SVG data URL. The
// letter is escaped, so a name can't write markup into it, and the colours are the page's own, checked before they go in
export function letterPicture(letter, background, ink) {
  const fill = COLOUR.test(background) ? background : '#c7a6ff'
  const text = COLOUR.test(ink) ? ink : '#1a1030'
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">` +
    `<rect width="512" height="512" fill="${escapeXml(fill)}"/>` +
    `<text x="256" y="256" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="Figtree, system-ui, -apple-system, 'Segoe UI', sans-serif" ` +
    `font-size="288" font-weight="700" fill="${escapeXml(text)}">${escapeXml(letter)}</text></svg>`
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

// The picture an avatar made with `zoom` opens: its photo, or its letter on its colour
function pictureOf(element) {
  const photo = element.querySelector(':scope > img.avatar__photo')
  if (photo?.src) return photo.src
  const style = window.getComputedStyle(element)
  const ink = style.getPropertyValue('--avatar-ink').trim()
  return letterPicture(initialOf(element.dataset.name), style.backgroundColor, ink)
}

// The privacy screen is on (js/privacy.js hangs this class on <html>; read here, not imported, since privacy.js
// comes back to this file through status.js and me.js)
function screened() {
  return document.documentElement?.classList.contains('privacy-on') === true
}

// Someone's picture, full size, from an avatar made with `zoom`. Not while the privacy screen
// is on: the pointer or the focus that reached it showed it where it is (the row, the tile, the
// message), and that is all
function openPhoto(element) {
  if (screened()) return
  const room = element.dataset.kind === 'room'
  const { name, tag } = whoIs(element.dataset.name, element.dataset.who)
  const caption = document.createElement('span')
  if (room) {
    // A room has a name and no #tag
    const first = document.createElement('span')
    first.className = 'viewer__who'
    first.textContent = element.dataset.name || ''
    caption.append(first)
  } else {
    const mark = document.createElement('span')
    mark.className = 'viewer__tag mono'
    mark.textContent = tag
    if (name) {
      const first = document.createElement('span')
      first.className = 'viewer__who'
      first.textContent = name
      caption.append(first, ' ')
    }
    caption.append(mark)
  }
  openViewer({
    photos: [{ src: pictureOf(element), alt: room ? element.dataset.name || '' : name }],
    label: room ? t('Room picture') : t('Profile photo'),
    caption: () => caption,
    profile: true,
    tint: element.style.getPropertyValue('--avatar-bg')
  })
}

// Capturing, so the card, tile or row the avatar sits in doesn't act on the click as well
document.addEventListener(
  'click',
  (event) => {
    const element = event.target.closest?.('.avatar[data-zoom]')
    if (!element || event.target.closest('.avatar__online')) return // the dot is the status's
    event.preventDefault()
    event.stopPropagation()
    openPhoto(element)
  },
  true
)

document.addEventListener(
  'keydown',
  (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (!event.target?.matches?.('.avatar[data-zoom="button"]')) return
    event.preventDefault()
    event.stopPropagation()
    openPhoto(event.target)
  },
  true
)
