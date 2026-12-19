// Link previews. A link typed in the composer gets a card over the field: this window only names
// the link to the worker, which fetches the page (the window never does: guard.js still cuts every
// request it makes but its own files and the blob server) and answers the card; the picture, whose
// bytes it fetched, is made a small WebP here as a profile photo is (ui/photo.js), and the card
// goes with the message, in its sealed box. × drops it for that link. The people in the room get it
// with the message and fetch nothing. None in a secure room, none with Settings → Privacy → Link
// previews off. The card a message shows is linkCard below.
import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { icon } from '../../ui/icons.js'
import { squareWebp } from '../../ui/photo.js'
import { copyText, canCopy } from '../../copy.js'
import { t } from '../../i18n.js'
// As workers/lib/linkpreview.js reads a message's links: the worker sends only a card of one
import { URL_IN_TEXT, TRAILING, linkOf } from '../../links.js'
import { linkElement } from '../../ui/link.js'
import { codeRanges, inCode } from '../../code.js'
import { attempt, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { h } from './dom.js'

const WAIT = 600 // ms of no typing before a link is looked at
// The picture: a square thumbnail, small (the worker takes at most 32 KB and 512 px)
const THUMB_SIZES = [192, 144, 96]
const MAX_THUMB = 24 * 1024
// The picture of a card a message carries is the WebP its sender's device made, inline: nothing
// else is drawn (a link here would be a request, which this window never makes)
const INLINE_IMAGE = /^data:image\/(webp|png|jpeg|gif);base64,[A-Za-z0-9+/=]+$/
const MAX_IMAGE = 200 * 1024

let ui = null
let current = null // { roomId, url, card | null } while the composer has a link's card coming or here
let timer = null
let dropped = new Set() // links whose card × dropped, while this room is open
const settling = new Set() // what an edit waits on, told when the card comes or goes

// The bar over the composer's field: it keeps one height while the card loads and when it
// comes, and opens and closes by animating that height, so the composer never jumps
export function mountLinkBar(form, field) {
  const thumb = h('span', { class: 'link-card__thumb', 'aria-hidden': 'true' }, icon('link'))
  const site = h('span', { class: 'link-card__site' })
  const title = h('span', { class: 'link-card__title' })
  const desc = h('span', { class: 'link-card__desc' })
  const cancel = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet link-bar__cancel',
      'aria-label': t('Remove link preview'),
      title: t('Remove link preview')
    },
    icon('x')
  )
  const card = h(
    'div',
    { class: 'link-card link-card--bar' },
    thumb,
    h('span', { class: 'link-card__body', dir: 'auto' }, site, title, desc)
  )
  const element = h(
    'div',
    { class: 'link-bar', role: 'status', 'aria-live': 'polite', dataset: { state: 'closed' } },
    h('div', { class: 'link-bar__inner' }, card, cancel)
  )
  form.insertBefore(element, field)
  ui = { element, card, thumb, site, title, desc }
  cancel.addEventListener(
    'click',
    safely(() => {
      if (current) dropped.add(current.url)
      clearLinkPreview()
      form.querySelector('.composer__input')?.focus()
    })
  )
  bus.on(
    'link-preview',
    safely((message) => onAnswer(message))
  )
}

// The composer's text changed: after a pause, its first link (if any) is asked for
export function linkTyped(room, text) {
  clearTimeout(timer)
  timer = setTimeout(
    safely(() => look(room, text)),
    WAIT
  )
}

function look(room, text) {
  const url = firstLink(text)
  const on = settings.get('linkPreviewsOn') === true // off until its person turns it on
  if (!room || room.secure || !on || !url || dropped.has(url)) {
    if (current && current.url !== url) clearLinkPreview()
    return
  }
  if (current && current.roomId === room.id && current.url === url) return
  current = { roomId: room.id, url, card: null }
  show('loading')
  bus.send('link-preview', { roomId: room.id, url })
}

async function onAnswer({ roomId, url, preview }) {
  if (!current || current.roomId !== roomId || current.url !== url) return
  if (!preview) {
    clearLinkPreview()
    return
  }
  const card = { url, title: textOf(preview.title, 400) }
  if (preview.description) card.description = textOf(preview.description, 600)
  if (preview.siteName) card.siteName = textOf(preview.siteName, 200)
  let thumbUrl = null
  if (preview.image) {
    try {
      const bytes = Uint8Array.from(atob(preview.image.base64), (c) => c.charCodeAt(0))
      const blob = new Blob([bytes], { type: textOf(preview.image.type, 100) })
      const made = await squareWebp(blob, { sizes: THUMB_SIZES, maxBytes: MAX_THUMB })
      card.image = made.base64
      thumbUrl = made.url
    } catch (err) {
      report(err) // a card without its picture
    }
  }
  if (current?.url !== url) return // the link changed meanwhile
  current.card = card
  fill(ui, { ...card, host: hostOf(url), image: thumbUrl })
  show('ready')
  settled()
}

function settled() {
  for (const fn of [...settling]) fn()
}

// an edit whose text has a link its message didn't goes as a send does, with the card the sender's
// worker makes for it, so it waits for that card while it is on its way (the bar says "Getting a
// preview…"), at most `ms`. Resolves with the card, or undefined when none comes
export function settledPreview(room, text, ms = 6000) {
  const url = firstLink(text)
  const waiting = () =>
    !!current && !current.card && !!room && current.roomId === room.id && current.url === url
  if (!url || !waiting()) return Promise.resolve(previewFor(room, text))
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(cap)
      settling.delete(check)
      resolve(previewFor(room, text))
    }
    const check = () => {
      if (!waiting()) done()
    }
    const cap = setTimeout(done, ms)
    settling.add(check)
  })
}

// What the message being sent carries: the card of the link still in its text, or nothing
export function previewFor(room, text) {
  if (!current?.card || !room || current.roomId !== room.id) return undefined
  return firstLink(text) === current.url ? current.card : undefined
}

// After a send, or when the link goes
export function clearLinkPreview() {
  clearTimeout(timer)
  current = null
  if (ui) show('closed')
  settled()
}

// Another room: what × dropped is forgotten with what was typed
export function setLinkRoom() {
  dropped = new Set()
  clearLinkPreview()
}

function show(state) {
  ui.element.dataset.state = state
  ui.card.classList.toggle('link-card--loading', state === 'loading')
  if (state === 'loading') {
    ui.site.textContent = hostOf(current.url)
    ui.title.textContent = t('Getting a preview…')
    ui.desc.textContent = ''
    ui.thumb.replaceChildren(icon('link'))
  }
}

// The card a message shows under its text (preview from the worker's view: { url, host, title,
// description?, siteName?, image? as a data: URL }). Text goes in as text; the picture is the WebP
// the sender's device made, inline. With `open` (never in a secure room) its picture, site and
// title open the link in the browser, as the link in the text does; Copy link puts it on the
// clipboard
export function linkCard(preview, options = {}) {
  try {
    return drawCard(preview, options)
  } catch (err) {
    // a card of a shape this app doesn't expect is a line saying so, never a thrown message
    report(err)
    return brokenItem('div', 'link-card')
  }
}

function drawCard(preview, { open = false } = {}) {
  const thumb = h('span', { class: 'link-card__thumb', 'aria-hidden': 'true' })
  const site = h('span', { class: 'link-card__site' })
  const title = h('span', { class: 'link-card__title' })
  const desc = h('span', { class: 'link-card__desc' })
  const body = h('span', { class: 'link-card__body', dir: 'auto' }, site, title, desc)
  const href = open ? linkOf(preview?.url) : null
  const card = h(
    'div',
    { class: 'link-card', role: 'group', 'aria-label': t('Link preview') },
    href
      ? linkElement(href, '', {
          className: 'link-card__open',
          children: [thumb, body],
          dir: null
        })
      : [thumb, body]
  )
  fill({ thumb, site, title, desc }, preview)
  if (canCopy()) {
    const copy = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--sm btn--icon btn--quiet link-card__copy',
        'aria-label': t('Copy link'),
        title: t('Copy link')
      },
      icon('copy')
    )
    const link = textOf(preview?.url, 2048)
    copy.addEventListener(
      'click',
      safely(async (event) => {
        event.stopPropagation()
        if (await copyText(link)) {
          copy.replaceChildren(icon('check'))
          setTimeout(
            safely(() => copy.replaceChildren(icon('copy'))),
            1200
          )
        }
      })
    )
    card.append(copy)
  }
  return card
}

function fill({ thumb, site, title, desc }, preview) {
  // every field is text (or nothing), whatever a peer's app put in it
  const card = preview && typeof preview === 'object' ? preview : {}
  const host = textOf(card.host, 300) || hostOf(textOf(card.url, 2048))
  const siteName = textOf(card.siteName, 200)
  const description = textOf(card.description, 600)
  const image =
    typeof card.image === 'string' &&
    card.image.length <= MAX_IMAGE &&
    INLINE_IMAGE.test(card.image)
      ? card.image
      : null
  site.textContent = siteName && siteName !== host ? `${siteName} · ${host}` : host
  title.textContent = textOf(card.title, 400)
  desc.textContent = description
  desc.hidden = !description
  if (image) {
    thumb.replaceChildren(h('img', { class: 'link-card__img', src: image, alt: '' }))
    thumb.classList.remove('link-card__thumb--none')
  } else {
    thumb.replaceChildren(icon('link'))
    thumb.classList.add('link-card__thumb--none')
  }
}

// The first link of a text, as the worker reads it (a sentence's last dot isn't part of it, and a
// link in code is code: it gets no card)
export function firstLink(text) {
  if (typeof text !== 'string') return null
  const code = codeRanges(text)
  for (const match of text.matchAll(URL_IN_TEXT)) {
    if (inCode(code, match.index, match.index + match[0].length)) continue
    const link = match[0].replace(TRAILING, '')
    try {
      const url = new URL(link)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname) return link
    } catch {}
  }
  return null
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
