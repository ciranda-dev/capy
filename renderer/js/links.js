export const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'`]+/gi
export const TRAILING = /[.,;:!?)\]}'"»”’]+$/
export const MAX_URL = 2048
const UNSHOWN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/

export function linkOf(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_URL) return null
  if (UNSHOWN.test(text) || /\s/.test(text)) return null
  let url
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (!url.hostname || url.username || url.password) return null
  return url.href.length <= MAX_URL ? url.href : null
}

export function linksIn(text) {
  if (typeof text !== 'string') return []
  const out = []
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const typed = match[0].replace(TRAILING, '')
    const href = linkOf(typed)
    if (href) out.push({ start: match.index, end: match.index + typed.length, text: typed, href })
  }
  return out
}
