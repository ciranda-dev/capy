// What the device flow's screens read out of what the worker says, apart from the
// screens: a platform's name, a phone or a computer, which card a link's state shows and a saved
// file's name. An ES module with no imports (test/onboarding-link.js evaluates it in Node).

// What a platform the worker reports (the OS's own word) is called on screen; one Capy doesn't
// know shows as it came, if it's a short word, else nothing
const PLATFORMS = {
  darwin: 'macOS',
  win32: 'Windows',
  linux: 'Linux',
  ios: 'iOS',
  android: 'Android'
}

export function platformName(platform) {
  if (typeof platform !== 'string') return ''
  if (Object.prototype.hasOwnProperty.call(PLATFORMS, platform)) return PLATFORMS[platform]
  return /^[a-z0-9]{1,16}$/i.test(platform) ? platform : ''
}

export function deviceIcon(platform) {
  return platform === 'ios' || platform === 'android' ? 'smartphone' : 'laptop'
}

// What the waiting card shows for a state of the worker's link-status (workers/lib/link.js), one
// step each: 'look' (the request is out, looking for the other device), 'found' (it
// answered: connecting to it), 'asked' (it has the request, the person decides there), 'accepted'
// (accepted there: the account is on its way, then opens here), one of the refusals, or null for
// one it doesn't know
const ACCEPTED = ['accepted', 'joining', 'done']
const REFUSED = ['cantreach', 'declined', 'expired', 'used', 'two', 'cancelled', 'failed']

export function linkView(state) {
  if (state === 'asking') return 'look'
  if (state === 'connecting') return 'found'
  if (state === 'asked') return 'asked'
  if (ACCEPTED.includes(state)) return 'accepted'
  if (REFUSED.includes(state)) return state
  return null
}

// A path's last part, the file's name, for "Reading {file}…" (never the folders it's in)
export function baseName(path) {
  const name =
    String(path || '')
      .split(/[\\/]/)
      .filter(Boolean)
      .pop() || ''
  return name.slice(0, 80)
}
