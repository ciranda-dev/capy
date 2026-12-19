// The capybara stickers: Everyday, Work and calls, Feelings and the flame, each a tab of the picker's Stickers. The art
// lives in data/stickers/ and is loaded when the picker first opens (or a message with a sticker needs it), so boot
// doesn't carry the drawings. Each sticker goes as a message that names it (`sticker`, a short id) with its word as the
// text, so a preview, a search or an app that doesn't know the sticker still says something.
import { t } from '../../i18n.js'

let data = null
let loading = null
const listeners = new Set() // views to redraw once the art arrives

export function loadStickers() {
  if (!loading) {
    loading = import('../../data/stickers/index.js').then((module) => {
      data = module
      for (const listener of listeners) listener()
      listeners.clear()
      return module
    })
  }
  return loading
}

// Called once the packs are here (at once if they already are); returns how to stop waiting
export function onStickersLoaded(listener) {
  if (data) {
    listener()
    return () => {}
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function stickerPacks() {
  return data ? data.PACKS : []
}

export function stickerOf(id) {
  return data ? data.stickerOf(id) : null
}

// The sticker's art as an element, or null for one this app doesn't have (its word shows)
export function stickerArt(id) {
  if (!data) {
    loadStickers().catch(() => {})
    return null
  }
  const sticker = stickerOf(id)
  if (!sticker) return null
  const template = document.createElement('template')
  template.innerHTML = sticker.svg // the app's own art, never a peer's
  return template.content.firstElementChild
}

const fold = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

// Stickers whose word, in either language, contains the query
export function searchStickers(query) {
  if (!data) {
    loadStickers().catch(() => {})
    return []
  }
  const q = fold(query.trim())
  if (!q) return data.STICKERS
  return data.STICKERS.filter((sticker) => fold(sticker.label + ' ' + t(sticker.label)).includes(q))
}
