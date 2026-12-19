// The sticker packs: Everyday, Work and calls and Feelings, each its own tab of the picker's Stickers. Loaded lazily
// (views/chat/stickers.js imports this file when the picker first opens, or a sticker message needs its art), so the app
// carries the words at boot and the drawings only when they are needed. Only a sticker's name travels: a message says its
// word as the text.
import * as everyday from './everyday.js'
import * as work from './work.js'
import * as feelings from './feelings.js'
import * as others from './others.js'

export const PACKS = [
  { name: everyday.NAME, stickers: withIds(everyday.STICKERS) },
  { name: work.NAME, stickers: withIds(work.STICKERS) },
  // The flirty ones (a wink, a kiss blown, the hot spring) are feelings too, and a shelf of
  // their own at the top of the list reads as a label the app doesn't need
  {
    name: feelings.NAME,
    stickers: withIds([...feelings.STICKERS, ...others.STICKERS])
  }
]

export const STICKERS = PACKS.flatMap((pack) => pack.stickers)

// "let's go" -> 'lets-go': the shape the worker takes (actions.isSticker)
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
