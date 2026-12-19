// A room's invite in a pasted text, a scanned code or a capy:// link, by the join
// dialog's rules: spaces and line breaks dropped, lower case, only z32's letters and digits, and
// 106 characters (a blind-pairing invite) or 112 (a secure room's, which also says when it
// expires). The worker checks it again (workers/lib/rules.js) and blind-pairing the rest. The
// phone reads invites with the same rules (capy-mobile's src/lib/invite.ts).
//
// An invite link is capy://join/<invite>, the form Capy gives out (inviteLink); a link's `invite`
// parameter (capy://join?invite=<invite>), the last part of its path that is an invite
// (capy://<invite>) or its fragment are read too. A link is only ever a way to fill the join
// dialog: the person still presses Join.
//
// capy://device/<invite> is no room's: it adds a device to an account, from the
// device that keeps the 24 words. It never fills the Join dialog (a device link holds no room
// invite here); onboarding's "Link to my account" reads it (deviceLinkOf), and the worker checks
// it again (workers/lib/link.js).
//
// An ES module with no imports (test/invite-link.js evaluates it in Node and Bare).

export const INVITE_LENGTH = 106 // blind-pairing invites are 106 characters of z32
export const SECURE_LENGTH = 112 // a secure room's also says when it expires
export const Z32 = /^[ybndrfg8ejkmcpqxot1uwisza345h769]*$/
export const SCHEME = 'capy:'
// longer than any link of an invite; more is no invite. limits.js TEXT.join (test/limits.js)
export const MAX_TEXT = 4096

// spaces dropped, lower case
export function tidyInvite(text) {
  return String(text).replace(/\s+/g, '').toLowerCase()
}

// a tidy value of 106 or 112 z32 characters
export function isInvite(value) {
  return (
    typeof value === 'string' &&
    (value.length === INVITE_LENGTH || value.length === SECURE_LENGTH) &&
    Z32.test(value)
  )
}

// The link Capy gives out for an invite, or '' for what isn't one
export function inviteLink(invite) {
  return isInvite(invite) ? SCHEME + '//join/' + invite : ''
}

// Whether a text is a capy:// link at all (what the system opens Capy with)
export function isLink(text) {
  return typeof text === 'string' && tidyInvite(text.slice(0, MAX_TEXT)).startsWith(SCHEME)
}

export const DEVICE_LINK = SCHEME + '//device/'

// The device link in a pasted or scanned text, tidied (spaces dropped, lower case), or null:
// capy://device/ and an invite's z32 characters
export function deviceLinkOf(text) {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null
  const tidy = tidyInvite(text).replace(/\/+$/, '')
  if (!tidy.startsWith(DEVICE_LINK)) return null
  const invite = tidy.slice(DEVICE_LINK.length)
  return isInvite(invite) ? tidy : null
}

// Whether a text is a device link's start, whatever follows (a link cut short is still one)
export function isDeviceLink(text) {
  return typeof text === 'string' && tidyInvite(text.slice(0, MAX_TEXT)).startsWith(DEVICE_LINK)
}

// The invite a pasted or scanned text or a link holds, or null
export function parseInvite(text) {
  return checkInvite(text).invite
}

// The same, for the join field's hint: { invite, value, state, count, total }, state 'empty'
// (nothing typed), 'alphabet' (a character z32 never uses, or a link that holds no invite),
// 'length' (z32, but not 106 or 112 long) or 'ok'; value is the invite as read so far, count its
// length and total the length it should have (112 once it's longer than 106)
export function checkInvite(text) {
  const raw = typeof text === 'string' ? text : ''
  const tidy = raw.length > MAX_TEXT ? '#' : tidyInvite(raw)
  const value = tidy.startsWith(SCHEME) ? fromLink(tidy) : tidy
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

// The invite in a capy:// link (already tidy): its `invite` parameter as it is (a cut one still
// says how long it is), else the last part of its path that is an invite, else its fragment when
// it is one; '' when the link holds none
function fromLink(tidy) {
  if (tidy.startsWith(DEVICE_LINK)) return '' // a device link holds no room's invite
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

// A part of a link with its %xx and + read; one that can't be read stays as it is
function decoded(part) {
  try {
    return tidyInvite(decodeURIComponent(part.replace(/\+/g, ' ')))
  } catch {
    return part
  }
}
