import * as everyday from './everyday.js'
import * as work from './work.js'
import * as feelings from './feelings.js'
import * as others from './others.js'

export const PACKS = [
  { name: everyday.NAME, stickers: withIds(everyday.STICKERS) },
  { name: work.NAME, stickers: withIds(work.STICKERS) },
  {
    name: feelings.NAME,
    stickers: withIds([...feelings.STICKERS, ...others.STICKERS])
  }
]

export const STICKERS = PACKS.flatMap((pack) => pack.stickers)

export function idOf(label) {
  return label
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function withIds(stickers) {
  return stickers.map((sticker) => ({ id: idOf(sticker.label), ...sticker }))
}

export function stickerOf(id) {
  return STICKERS.find((sticker) => sticker.id === id) || null
}
