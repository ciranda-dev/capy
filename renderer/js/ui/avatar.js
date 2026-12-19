import { t } from '../i18n.js'
import { openViewer } from './viewer.js'
export const LOOKS = ['lilac', 'mint', 'honey', 'sky', 'rose']
const PHOTO = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/

const photos = new Map()

export function initialOf(name) {
  const first = [...String(name || '?').trim()][0] || '?'
  return first.toUpperCase()
}

export function lookOf(seed) {
  let h = 2166136261
  for (const char of String(seed || '')) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
  return (h >>> 0) % LOOKS.length
}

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

const MARKED = ['away', 'busy', 'invisible']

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
    syncZoom(element)
  }
  const url = photo !== undefined ? photo : photoOf(key)
  if (typeof url === 'string' && PHOTO.test(url)) paintPhoto(element, url)
  if (online) {
    const dot = document.createElement('span')
    dot.className = 'avatar__online'
    if (MARKED.includes(status)) dot.classList.add('avatar__online--' + status)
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

export function whoIs(name, key) {
  const tag = '#' + String(key || '').slice(0, 4)
  const clean = String(name || '').trim()
  return { name: clean && clean !== tag && clean !== tag.slice(1) ? clean : '', tag }
}

const COLOUR = /^[#a-zA-Z0-9(),.%\s/-]{1,64}$/

function escapeXml(text) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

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

function pictureOf(element) {
  const photo = element.querySelector(':scope > img.avatar__photo')
  if (photo?.src) return photo.src
  const style = window.getComputedStyle(element)
  const ink = style.getPropertyValue('--avatar-ink').trim()
  return letterPicture(initialOf(element.dataset.name), style.backgroundColor, ink)
}

function screened() {
  return document.documentElement?.classList.contains('privacy-on') === true
}

function openPhoto(element) {
  if (screened()) return
  const room = element.dataset.kind === 'room'
  const { name, tag } = whoIs(element.dataset.name, element.dataset.who)
  const caption = document.createElement('span')
  if (room) {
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

document.addEventListener(
  'click',
  (event) => {
    const element = event.target.closest?.('.avatar[data-zoom]')
    if (!element || event.target.closest('.avatar__online')) return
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
