// Validates a link from a message before electron/shell.js opens it in the default browser, since a window is where a peer's text lands.
// Only a string of at most MAX_URL characters naming an http or https address with a host, no user name or password and no control or bidi characters; no file:, javascript:, data: or another app's scheme.
// What opens is the address as the URL parser writes it. Pure, no Electron: test/links.js drives it.
const MAX_URL = 2048
const UNSHOWN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/

function externalUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL) return null
  if (UNSHOWN.test(value) || /\s/.test(value)) return null
  let url
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (!url.hostname || url.username || url.password) return null
  const href = url.href
  return href.length <= MAX_URL ? href : null
}

// true once the system took it, false when refused or when the system couldn't (never a rejection)
async function openExternalLink(value, open) {
  const href = externalUrl(value)
  if (!href) return false
  try {
    await open(href)
    return true
  } catch (err) {
    console.error('open link:', err?.message || err)
    return false
  }
}

module.exports = { MAX_URL, externalUrl, openExternalLink }
