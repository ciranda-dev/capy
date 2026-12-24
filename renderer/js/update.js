import { t, clockLocale } from './i18n.js'
import { timeOf } from './views/chat/incoming.js'

export function reasonText(reason, { place = null, version = '', from = '', min = '' } = {}) {
  switch (reason) {
    case 'os-too-old':
      if (!min) return t('Something stopped the update.')
      return t('Capy {version} needs macOS {min} or later', { version: versionOf(version), min })
    case 'disk-image':
      return t('Capy is running from its disk image, which can’t be changed.')
    case 'translocated':
      return t('macOS is running Capy from a temporary read-only copy.')
    case 'read-only':
      return t('Capy is on a disk that can’t be written to.')
    case 'permission':
      return t('Your user account can’t change Capy where it is.')
    case 'other-disk':
      return t('Capy is on a different disk from its data.')
    case 'disk-full':
      return t('This computer is almost out of space.')
    case 'store':
      return place?.kind === 'snap'
        ? t('This copy of Capy updates through the Snap Store’s beta channel.')
        : t('This copy of Capy updates through Flatpak.')
    case 'store-only':
      return version
        ? t(
            'Version {version} has no AppImage for this computer yet. Capy keeps looking by itself.',
            { version: versionOf(version) }
          )
        : t(
            'The newest version has no AppImage for this computer yet. Capy keeps looking by itself.'
          )
    case 'package':
      return t(
        'This copy of Capy was installed from a .deb or .rpm package: to update it, install the newer package from capy.ciranda.dev.'
      )
    case 'not-appimage':
      return t('This copy of Capy wasn’t installed as an AppImage, so it can’t swap itself.')
    case 'untrusted':
      return t('Windows doesn’t trust the update’s signature on this PC yet.')
    case 'sideloading-off':
      return t('Windows is set to install apps only from the Microsoft Store.')
    case 'damaged':
      return t('The update’s files didn’t check out, so Capy is downloading it again.')
    case 'timeout':
      return t('The update took too long to go in.')
    case 'worker':
      return t('Capy’s background process stopped during the update.')
    case 'not-ready':
      return t('The update isn’t fully downloaded yet.')
    case 'missing':
      return t('Capy can’t find where it is installed.')
    case 'dev':
      return t('This is a development build: it doesn’t update itself.')
    case 'rolled-back':
      return t('Version {version} didn’t start on this computer, so Capy went back to {from}.', {
        version: versionOf(version),
        from: versionOf(from)
      })
    default:
      return t('Something stopped the update.')
  }
}

// what updates this copy when Capy doesn't: the Snap Store or Flatpak ('store'), or a newer .deb or
// .rpm ('package': the copy they install in /usr/lib/capy, where main turns updates off)
export function updatedBy(status) {
  const place = status?.place
  if (place?.reason === 'store') return 'store'
  if (place?.reason === 'not-appimage' && place.path === '/usr/lib/capy') return 'package'
  return null
}

const MOVABLE = ['disk-image', 'translocated', 'read-only', 'permission', 'other-disk']

export function moveFor(reason, place) {
  if (!MOVABLE.includes(reason)) return null
  if (place?.kind === 'app') {
    return {
      text: t('Move Capy to Applications so it can update itself.'),
      button: t('Move to Applications')
    }
  }
  if (place?.kind === 'appimage') {
    return {
      text: t('Move it to your Applications folder so it can update itself.'),
      button: t('Move it for me')
    }
  }
  return null
}

export function nextText(reason, { retryAt = null } = {}) {
  if (reason === 'rolled-back') return t('It updates by itself when a newer version is out.')
  if (['store', 'store-only', 'package', 'not-appimage', 'dev', 'os-too-old'].includes(reason)) {
    return ''
  }
  if (reason === 'disk-full') return t('Free up some space and Capy tries again by itself.')
  if (reason === 'damaged') return ''
  if (retryAt) return t('Capy tries again by itself at {time}.', { time: clock(retryAt) })
  return t('Capy tries again by itself.')
}

export function stallText(stall) {
  if (!stall?.stalled) return ''
  if (stall.retryAt) {
    return t('Still downloading: trying again at {time}…', { time: clock(stall.retryAt) })
  }
  if (stall.step === 'updater') return t('Still downloading: picking up where it stopped…')
  if (stall.step === 'restart') return t('Still downloading: starting the download over…')
  return t('Still downloading: looking for peers again…')
}

export function stallLast(last) {
  if (!last) return t('None')
  const how =
    last.worked === 'restart'
      ? t('started over')
      : last.worked === 'updater'
        ? t('picked up where it stopped')
        : t('found peers again')
  const long =
    last.seconds < 120
      ? t('{count} s', { count: last.seconds })
      : t('{count} min', { count: Math.round(last.seconds / 60) })
  return t('{time} · stopped for {duration}, then {how}', {
    time: clock(last.since),
    duration: long,
    how
  })
}

export function clock(at) {
  return new Date(at).toLocaleTimeString(clockLocale, { hour: '2-digit', minute: '2-digit' })
}

export function versionOf(version) {
  return version ? 'v' + String(version).replace(/^v/, '') : ''
}

export function downloading(update) {
  return update.percent > 0
    ? t('Downloading an update… {percent}%', { percent: update.percent })
    : t('Downloading an update…')
}

export function downloadDetail(update, { peers = false } = {}) {
  const parts = []
  if (update.bytes > 0) {
    parts.push(
      update.total > update.bytes
        ? t('{done} of about {total}', {
            done: megabytes(update.bytes),
            total: megabytes(update.total)
          })
        : megabytes(update.bytes)
    )
  }
  if (update.speed > 0) parts.push(t('{speed}/s', { speed: megabytes(update.speed) }))
  if (update.left > 0) parts.push(t('about {time} left', { time: timeOf(update.left) }))
  if (peers && update.peers === 1) parts.push(t('from 1 device'))
  else if (peers && update.peers > 1) parts.push(t('from {count} devices', { count: update.peers }))
  return parts.join(' · ')
}

function megabytes(bytes) {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' GB'
  const mb = bytes / 1e6
  return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' MB'
}
