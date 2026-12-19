// A strict snap's microphone and camera. The Snap Store auto-connects Capy's audio-record
// and camera plugs; once someone turns them off, a snap of Capy has no microphone or camera, and getUserMedia only says it found none or
// may not open one. Main asks snapctl which plugs are connected (electron/snap.js); this works
// out, from that and from what failed to open, whether the snap is why, and what to run.
// ui/snap-note.js says it. No imports: test/snap.js evaluates it as it is.
// What a person turns on for each kind: the snap's plug
export const SNAP_PLUGS = { microphone: 'audio-record', camera: 'camera' }
// The order the note names them in
const KINDS_IN_ORDER = ['microphone', 'camera']
// getUserMedia's errors when a device isn't there for Capy: not allowed, none found, or listed
// but it can't be opened. Anything else (a bad constraint, a timeout) is not the snap's doing
const UNAVAILABLE = new Set(['NotAllowedError', 'NotFoundError', 'NotReadableError'])
// A snap's instance name, as snapd allows it: lowercase letters, digits and single hyphens, and
// an optional _key of up to 10 (a second install of the same snap side by side)
const SNAP_NAME = /^[a-z0-9](?:-?[a-z0-9])+(?:_[a-z0-9]{1,10})?$/

// Whether a getUserMedia error says the device isn't there for Capy
export function unavailable(err) {
  return !!err && typeof err === 'object' && UNAVAILABLE.has(err.name)
}

// Which of `kinds` ('microphone', 'camera': the ones that failed to open, or that have no device
// listed) the snap holds back: { name, kinds, commands } with the terminal's commands, or null
// when Capy isn't a snap or every one of their plugs is connected (then something else is why,
// and the usual messages say what). `access` is main's answer, { name, connected }: connected
// lists the plugs snapctl says are connected, or is null when snapctl couldn't say, and then each
// kind that failed is named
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

// The keychain's plug: Capy seals the 24 words and each secure room's file with it (Electron's
// safeStorage, libsecret). The Snap Store keeps it a manual connection, since it opens every
// secret of the user's keyring, so a snap of Capy keeps them in a plain file (mode 0600) until a
// person connects it, and Capy runs on without it
export const KEYCHAIN_PLUG = 'password-manager-service'

// { name, command } while a snap of Capy's keychain plug isn't connected, or null: not a snap, or
// it is connected. `access` is main's answer, as heldBack's: connected null (snapctl couldn't say)
// counts as not connected, so the note is shown, since main already said there is no keychain
export function keychainHeld(access) {
  if (!access || typeof access !== 'object') return null
  if (typeof access.name !== 'string' || !SNAP_NAME.test(access.name)) return null
  if (Array.isArray(access.connected) && access.connected.includes(KEYCHAIN_PLUG)) return null
  return { name: access.name, command: 'sudo snap connect ' + access.name + ':' + KEYCHAIN_PLUG }
}
