// Links in a message's text, read as the link previews read them (workers/lib/linkpreview.js:
// URL_IN_TEXT and TRAILING are its rules, so a card is always of a link the text shows):
// `http://` or `https://` and what follows up to a space, a quote or an angle bracket, without a
// sentence's last dot or bracket. Only what the main process would open is a link
// (electron/links.js checks the same again): http or https, a host, no user name or password, at
// most MAX_URL characters, and nothing a person wouldn't see (control characters, bidi
// overrides). Anything else stays text. Pure, no imports: test/links-renderer.js runs it.

export const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'`]+/gi
export const TRAILING = /[.,;:!?)\]}'"»”’]+$/
export const MAX_URL = 2048
const UNSHOWN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/

// The link a text names, as the address the browser gets (normalized), or null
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

// Every link in a text, in order: [{ start, end, text, href }], `text` as it is typed and
// `href` what opens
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
