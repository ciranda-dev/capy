export const SNAP_PLUGS = { microphone: 'audio-record', camera: 'camera' }
const KINDS_IN_ORDER = ['microphone', 'camera']
const UNAVAILABLE = new Set(['NotAllowedError', 'NotFoundError', 'NotReadableError'])
const SNAP_NAME = /^[a-z0-9](?:-?[a-z0-9])+(?:_[a-z0-9]{1,10})?$/

export function unavailable(err) {
  return !!err && typeof err === 'object' && UNAVAILABLE.has(err.name)
}

export function heldBack(access, kinds) {
  if (!access || typeof access !== 'object') return null
  if (typeof access.name !== 'string' || !SNAP_NAME.test(access.name)) return null
  if (!Array.isArray(kinds)) return null
  const connected = Array.isArray(access.connected) ? access.connected : null
  const held = KINDS_IN_ORDER.filter(
    (kind) => kinds.includes(kind) && (!connected || !connected.includes(SNAP_PLUGS[kind]))
  )
  if (held.length === 0) return null
  return {
    name: access.name,
    kinds: held,
    commands: held.map((kind) => 'sudo snap connect ' + access.name + ':' + SNAP_PLUGS[kind])
  }
}

export const KEYCHAIN_PLUG = 'password-manager-service'

export function keychainHeld(access) {
  if (!access || typeof access !== 'object') return null
  if (typeof access.name !== 'string' || !SNAP_NAME.test(access.name)) return null
  if (Array.isArray(access.connected) && access.connected.includes(KEYCHAIN_PLUG)) return null
  return { name: access.name, command: 'sudo snap connect ' + access.name + ':' + KEYCHAIN_PLUG }
}
