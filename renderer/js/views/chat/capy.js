import { capyOf, nameOf as capyName } from '../../data/capy.js'
import { nameOf as emojiName } from '../../data/emoji.js'

const PREFIX = 'capy:'

export function capyElement(id) {
  const capy = capyOf(id)
  if (!capy || !capy.art) return null
  const template = document.createElement('template')
  template.innerHTML = capy.art // the app's own art, never a peer's: it goes through innerHTML
  return template.content.firstElementChild
}

export function capyIdOf(emoji) {
  return typeof emoji === 'string' && emoji.startsWith(PREFIX) ? emoji.slice(PREFIX.length) : null
}

export function isCapyReaction(emoji) {
  return capyIdOf(emoji) !== null && capyOf(capyIdOf(emoji)) !== null
}

export function reactionArt(emoji) {
  const id = capyIdOf(emoji)
  return id === null ? null : capyElement(id)
}

export function reactionName(emoji) {
  const id = capyIdOf(emoji)
  if (id === null) return emojiName(emoji) || emoji
  return capyName(id) === id ? emoji : capyName(id)
}

export { capyName }
