// Editing a message, the rules part, kept apart from the composer so it can be tested without a page: which messages
// their author may edit here, what the composer holds while they do, and what an edit sends. The worker says what it
// would take (`editable` on its view of a message: theirs, signed, read here, with a text, fewer than
// COUNT.editsPerMessage edits); this adds what Capy doesn't offer (a sticker on its own, a poll) and what this window
// knows (muted, removed, a room that isn't open here). Every device's apply decides again: only the message's own
// signer, never a deleted message, a voice or video message, a line or a poll
import { COUNT } from '../../limits.js'

export const MAX_EDITS = COUNT.editsPerMessage

// A line only apply writes (someone left, the room renamed, its picture, Ask to join) or a
// meeting's card: not a message anyone wrote
function isLine(message) {
  return (
    !!message.left ||
    message.renamed !== undefined ||
    message.pictured !== undefined ||
    message.asking !== undefined ||
    message.recordingRule !== undefined ||
    !!message.meeting
  )
}

// What kind of message it is, for what an edit can change: a sticker on its own would turn into
// words, a voice or video message has no text, and a poll's question changed after people voted
// would change what they voted on
function hasText(message) {
  return !message.sticker && !message.voice && !message.clip && !message.poll
}

// 'yes' when Edit opens the composer for it, 'max' when its edits are used up (the row stays,
// disabled, saying why), null when there is nothing to offer
export function mayEdit(room, message) {
  if (!room || !message || typeof message !== 'object' || message.mine !== true) return null
  if (room.banned || room.chatMuted || room.syncing || room.refused || room.waiting) return null
  if (message.deleted || message.locked || message.refused || isLine(message)) return null
  if (!hasText(message)) return null
  if (message.editable === true) return 'yes'
  const n = Number(message.edited?.n)
  if (message.sealed === true && Number.isInteger(n) && n >= MAX_EDITS) return 'max'
  return null
}

// Whether the edit is of a caption: a message with files, whose words are under them
export function isCaption(message) {
  return Array.isArray(message?.files) && message.files.length > 0
}

// What the edit bar says it is editing
export function editKind(message, { thread = false } = {}) {
  if (isCaption(message)) return 'caption'
  return thread ? 'reply' : 'message'
}

// The newest message of `list` its author may edit now (Up arrow in an empty composer), or null
export function newestEditable(room, list) {
  const all = Array.isArray(list) ? list : []
  for (let i = all.length - 1; i >= 0; i--) {
    if (mayEdit(room, all[i]) === 'yes') return all[i]
  }
  return null
}

// What Save does with the field's text (trimmed, as a send trims it): 'unchanged' closes the bar
// and writes nothing, 'empty' writes nothing (a text message is deleted, not emptied; a caption
// may go: its files stay), 'save' sends the edit
export function saveOf(message, text) {
  const said = typeof message?.text === 'string' ? message.text : ''
  if (isCaption(message)) return text === said.trim() ? 'unchanged' : 'save'
  if (text === '') return 'empty'
  return text === said ? 'unchanged' : 'save'
}

// The mentions of a message as the composer picks them ({ key, token }), so an edit keeps lighting
// the people it named while their '@name' is still in the text
export function mentionSeeds(message) {
  const text = typeof message?.text === 'string' ? message.text : ''
  const out = []
  for (const mention of Array.isArray(message?.mentions) ? message.mentions : []) {
    const { key, start, end } = mention || {}
    if (typeof key !== 'string' || !Number.isInteger(start) || !Number.isInteger(end)) continue
    if (start < 0 || end > text.length || end <= start + 1 || text[start] !== '@') continue
    out.push({ key, token: text.slice(start, end) })
  }
  return out
}

// The link card a message has, in the shape a message carries it ({ url, title, description?, siteName?, image? as
// the base64 of a small WebP }), for an edit that keeps its link: the card stays. Undefined when it has none, or the
// new text's first link isn't its
export function keptPreview(message, link) {
  const card = message?.preview
  if (!card || typeof card !== 'object' || typeof card.url !== 'string' || card.url !== link) {
    return undefined
  }
  const out = { url: card.url, title: typeof card.title === 'string' ? card.title : '' }
  if (typeof card.description === 'string' && card.description) {
    out.description = card.description
  }
  if (typeof card.siteName === 'string' && card.siteName) out.siteName = card.siteName
  const image = typeof card.image === 'string' ? card.image : ''
  const WEBP = 'data:image/webp;base64,'
  if (image.startsWith(WEBP)) out.image = image.slice(WEBP.length)
  else if (image && /^[A-Za-z0-9+/=]+$/.test(image)) out.image = image
  return out
}

// What the edit asks the worker for (capy-worker ipc.js edit-message): what it replies to, its
// thread and its files never change, so none of them is sent
export function editRequest(room, message, text, { mentions = [], preview } = {}) {
  const request = { roomId: room.id, messageId: message.id, text }
  if (mentions.length > 0) request.mentions = mentions
  if (preview) request.preview = preview
  return request
}

// An edit in progress, as a draft keeps it (drafts.js): { id, n, text }, or null for anything else
export function editDraftOf(raw) {
  if (typeof raw !== 'string' || raw === '') return null
  try {
    const value = JSON.parse(raw)
    if (!value || typeof value !== 'object' || typeof value.id !== 'string') return null
    if (typeof value.text !== 'string') return null
    return { id: value.id, n: Number.isInteger(value.n) ? value.n : 0, text: value.text }
  } catch {
    return null
  }
}

export function editDraftValue(message, text) {
  const n = Number.isInteger(message?.edited?.n) ? message.edited.n : 0
  return JSON.stringify({ id: message.id, n, text })
}
