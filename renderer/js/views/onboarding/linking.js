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

export function baseName(path) {
  const name =
    String(path || '')
      .split(/[\\/]/)
      .filter(Boolean)
      .pop() || ''
  return name.slice(0, 80)
}
