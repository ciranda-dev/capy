// capy:// links: what the system opens Capy with when someone clicks one: a cold launch's [link] argument
// (Windows, Linux), a running Capy's second launch (second-instance) or the Mac's open-url. Main keeps the newest
// one for the window, which takes it once the chats show and reads the invite in it (renderer/js/invite.js): a link
// only fills the Join dialog, the person presses Join. capy://device/<invite> adds this computer to an account, and
// onboarding takes that kind alone. Pure, no Electron (test/invite-link.js)
const MAX_LINK = 4096 // longer than any link of an invite
const KINDS = ['join', 'device']

// The link in a value, trimmed, when it is one of `protocol`'s, else null
function linkOf(value, protocol = 'capy') {
  if (typeof value !== 'string') return null
  const link = value.trim()
  if (link.length > MAX_LINK) return null
  return link.toLowerCase().startsWith(protocol + ':') ? link : null
}

// What a link is for: 'device' (capy://device/<invite>) or 'join' (capy://join/<invite> and every
// other form the Join dialog reads: ?invite=, #, capy://<invite>, capy:<invite>; the dialog says
// so when it holds no invite). Null for what is no link of `protocol`'s
function kindOf(value, protocol = 'capy') {
  const link = linkOf(value, protocol)
  if (!link) return null
  const rest = link.slice(protocol.length + 1).replace(/^\/\//, '')
  return rest.split(/[/?#]/)[0].toLowerCase() === 'device' ? 'device' : 'join'
}

// The first link in a launch's arguments (a second instance's argv), or null
function linkIn(args, protocol = 'capy') {
  if (!Array.isArray(args)) return null
  for (const arg of args) {
    const link = linkOf(arg, protocol)
    if (link) return link
  }
  return null
}

// The one link waiting for the window: the newest wins, and taking it empties the box. take(kind)
// hands it over only when it is of that kind ('join' or 'device') and otherwise leaves it; take()
// hands over any
function createInbox(protocol = 'capy') {
  let waiting = null
  return {
    put(link) {
      waiting = link
    },
    take(kind) {
      if (kind !== undefined && kind !== null) {
        if (!KINDS.includes(kind) || kindOf(waiting, protocol) !== kind) return null
      }
      const link = waiting
      waiting = null
      return link
    },
    has() {
      return waiting !== null
    }
  }
}

module.exports = { MAX_LINK, KINDS, linkOf, kindOf, linkIn, createInbox }
