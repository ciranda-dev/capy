import { COUNT } from '../../limits.js'

export const MAX_EDITS = COUNT.editsPerMessage

function isLine(message) {
  return (
    !!message.left ||
    !!message.joined ||
    !!message.removed ||
    message.renamed !== undefined ||
    message.pictured !== undefined ||
    message.asking !== undefined ||
    message.recordingRule !== undefined ||
    !!message.meeting
  )
}

function hasText(message) {
  return !message.sticker && !message.voice && !message.clip && !message.poll
}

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

export function isCaption(message) {
  return Array.isArray(message?.files) && message.files.length > 0
}

export function editKind(message, { thread = false } = {}) {
  if (isCaption(message)) return 'caption'
  return thread ? 'reply' : 'message'
}

export function newestEditable(room, list) {
  const all = Array.isArray(list) ? list : []
  for (let i = all.length - 1; i >= 0; i--) {
    if (mayEdit(room, all[i]) === 'yes') return all[i]
  }
  return null
}

export function saveOf(message, text) {
  const said = typeof message?.text === 'string' ? message.text : ''
  if (isCaption(message)) return text === said.trim() ? 'unchanged' : 'save'
  if (text === '') return 'empty'
  return text === said ? 'unchanged' : 'save'
}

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

export function editRequest(room, message, text, { mentions = [], preview } = {}) {
  const request = { roomId: room.id, messageId: message.id, text }
  if (mentions.length > 0) request.mentions = mentions
  if (preview) request.preview = preview
  return request
}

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
