export const INVITE_LENGTH = 106
export const SECURE_LENGTH = 112
export const Z32 = /^[ybndrfg8ejkmcpqxot1uwisza345h769]*$/
export const SCHEME = 'capy:'
// the invite goes in the fragment, which never leaves the browser
const WEB = 'https://capy.ciranda.dev/join'
const WEB_LINK = /^https:\/\/capy\.ciranda\.dev\/join(?=[/?#]|$)/
export const MAX_TEXT = 4096

export function tidyInvite(text) {
  return String(text).replace(/\s+/g, '').toLowerCase()
}

export function isInvite(value) {
  return (
    typeof value === 'string' &&
    (value.length === INVITE_LENGTH || value.length === SECURE_LENGTH) &&
    Z32.test(value)
  )
}

export function inviteLink(invite) {
  return isInvite(invite) ? WEB + '#' + invite : ''
}

export function isLink(text) {
  return typeof text === 'string' && tidyInvite(text.slice(0, MAX_TEXT)).startsWith(SCHEME)
}

export const DEVICE_LINK = SCHEME + '//device/'

export function deviceLinkOf(text) {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null
  const tidy = tidyInvite(text).replace(/\/+$/, '')
  if (!tidy.startsWith(DEVICE_LINK)) return null
  const invite = tidy.slice(DEVICE_LINK.length)
  return isInvite(invite) ? tidy : null
}

export function isDeviceLink(text) {
  return typeof text === 'string' && tidyInvite(text.slice(0, MAX_TEXT)).startsWith(DEVICE_LINK)
}

export const CONTACT_LINK = SCHEME + '//contact/'
const HEX_KEY = /^[0-9a-f]{64}$/
const Z32_KEY = /^[ybndrfg8ejkmcpqxot1uwisza345h769]{52}$/
const CONTACT_TEXT = 512

export function contactKeyOf(text) {
  if (typeof text !== 'string' || text.length > CONTACT_TEXT) return null
  const tidy = tidyInvite(text).replace(/\/+$/, '')
  const body = tidy.startsWith(CONTACT_LINK) ? tidy.slice(CONTACT_LINK.length) : tidy
  const [key, secret, ...rest] = body.split('/')
  if (rest.length > 0 || (secret !== undefined && !Z32_KEY.test(secret))) return null
  return HEX_KEY.test(key) || Z32_KEY.test(key) ? key : null
}

export function isContactLink(text) {
  return typeof text === 'string' && tidyInvite(text.slice(0, MAX_TEXT)).startsWith(CONTACT_LINK)
}

export function parseInvite(text) {
  return checkInvite(text).invite
}

export function checkInvite(text) {
  const raw = typeof text === 'string' ? text : ''
  const tidy = raw.length > MAX_TEXT ? '#' : tidyInvite(raw)
  const value = tidy.startsWith(SCHEME)
    ? fromLink(tidy)
    : WEB_LINK.test(tidy)
      ? fromLink(SCHEME + '//join' + tidy.replace(WEB_LINK, ''))
      : tidy
  const count = value.length
  const total = count > INVITE_LENGTH ? SECURE_LENGTH : INVITE_LENGTH
  const state = !tidy
    ? 'empty'
    : !value || !Z32.test(value)
      ? 'alphabet'
      : isInvite(value)
        ? 'ok'
        : 'length'
  return { invite: state === 'ok' ? value : null, value, state, count, total }
}

function fromLink(tidy) {
  if (tidy.startsWith(DEVICE_LINK)) return ''
  let rest = tidy.slice(SCHEME.length).replace(/^\/+/, '')
  let fragment = ''
  const hash = rest.indexOf('#')
  if (hash !== -1) {
    fragment = decoded(rest.slice(hash + 1))
    rest = rest.slice(0, hash)
  }
  const ask = rest.indexOf('?')
  const query = ask === -1 ? '' : rest.slice(ask + 1)
  const path = ask === -1 ? rest : rest.slice(0, ask)
  for (const pair of query.split('&')) {
    const equals = pair.indexOf('=')
    if (equals === -1) continue
    if (decoded(pair.slice(0, equals)) === 'invite') return decoded(pair.slice(equals + 1))
  }
  const parts = path.split('/').filter(Boolean).map(decoded)
  for (let i = parts.length - 1; i >= 0; i--) if (isInvite(parts[i])) return parts[i]
  return isInvite(fragment) ? fragment : ''
}

function decoded(part) {
  try {
    return tidyInvite(decodeURIComponent(part.replace(/\+/g, ' ')))
  } catch {
    return part
  }
}
