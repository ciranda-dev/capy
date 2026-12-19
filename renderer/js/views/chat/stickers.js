import { t } from '../../i18n.js'

let data = null
let loading = null
const listeners = new Set()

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

export function stickerArt(id) {
  if (!data) {
    loadStickers().catch(() => {})
    return null
  }
  const sticker = stickerOf(id)
  if (!sticker) return null
  const template = document.createElement('template')
  template.innerHTML = sticker.svg // the app's own art, never a peer's: it goes through innerHTML
  return template.content.firstElementChild
}

const fold = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function searchStickers(query) {
  if (!data) {
    loadStickers().catch(() => {})
    return []
  }
  const q = fold(query.trim())
  if (!q) return data.STICKERS
  return data.STICKERS.filter((sticker) => fold(sticker.label + ' ' + t(sticker.label)).includes(q))
}
