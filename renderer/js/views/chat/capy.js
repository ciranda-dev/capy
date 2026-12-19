// Capy's own emoji in the view: an id from data/capy.js as the art element, and a reaction's `capy:<id>` as its art and name. Only names this app knows draw; one a peer's newer app made up is shown as the text it is.
import { capyOf, nameOf as capyName } from '../../data/capy.js'
import { nameOf as emojiName } from '../../data/emoji.js'

const PREFIX = 'capy:'

export function capyElement(id) {
  const capy = capyOf(id)
  if (!capy || !capy.art) return null
  const template = document.createElement('template')
  template.innerHTML = capy.art // the app's own art, never a peer's
  return template.content.firstElementChild
}

// The id in a `capy:<id>` reaction, or null for an emoji
export function capyIdOf(emoji) {
  return typeof emoji === 'string' && emoji.startsWith(PREFIX) ? emoji.slice(PREFIX.length) : null
}

export function isCapyReaction(emoji) {
  return capyIdOf(emoji) !== null && capyOf(capyIdOf(emoji)) !== null
}

// A Capy reaction's art, or null for one this app doesn't have (or an emoji)
export function reactionArt(emoji) {
  const id = capyIdOf(emoji)
  return id === null ? null : capyElement(id)
}

// Its name, in this app's language; the emoji itself for one it doesn't know
export function reactionName(emoji) {
  const id = capyIdOf(emoji)
  if (id === null) return emojiName(emoji) || emoji
  return capyName(id) === id ? emoji : capyName(id)
}

export { capyName }
