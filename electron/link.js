const MAX_LINK = 4096
const KINDS = ['join', 'device']

function linkOf(value, protocol = 'capy') {
  if (typeof value !== 'string') return null
  const link = value.trim()
  if (link.length > MAX_LINK) return null
  return link.toLowerCase().startsWith(protocol + ':') ? link : null
}

function kindOf(value, protocol = 'capy') {
  const link = linkOf(value, protocol)
  if (!link) return null
  const rest = link.slice(protocol.length + 1).replace(/^\/\//, '')
  return rest.split(/[/?#]/)[0].toLowerCase() === 'device' ? 'device' : 'join'
}

function linkIn(args, protocol = 'capy') {
  if (!Array.isArray(args)) return null
  for (const arg of args) {
    const link = linkOf(arg, protocol)
    if (link) return link
  }
  return null
}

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
