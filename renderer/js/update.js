// Over-the-air updates in the views' words: the sidebar's update row and Settings → About
import { t, clockLocale } from './i18n.js'
import { timeOf } from './views/chat/incoming.js'

// Why an update couldn't go in, or is held (workers/lib/updates.js says the reason),
// in one plain sentence. place: the worker's { kind } of where the app is
export function reasonText(reason, { place = null, version = '', from = '', min = '' } = {}) {
  switch (reason) {
    // The new version's Info.plist says a newer macOS than this Mac's: it is never
    // downloaded nor applied, and this version stays (workers/lib/minos.js)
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
    // A snap's new versions are on the Snap Store's beta channel (its stable channel is closed);
    // a flatpak names no remote, since none lists Capy yet: Flatpak updates it from where it
    // was installed
    case 'store':
      return place?.kind === 'snap'
        ? t('This copy of Capy updates through the Snap Store’s beta channel.')
        : t('This copy of Capy updates through Flatpak.')
    // The worker holds an AppImage when the newest release has no AppImage for its computer (a
    // release without one would be the updater's "update not found"); it looks again at every check
    case 'store-only':
      return version
        ? t(
            'Version {version} has no AppImage for this computer yet. Capy keeps looking by itself.',
            { version: versionOf(version) }
          )
        : t(
            'The newest version has no AppImage for this computer yet. Capy keeps looking by itself.'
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

const MOVABLE = ['disk-image', 'translocated', 'read-only', 'permission', 'other-disk']

// What fixes it: a move, when where the app is stops it (a Mac app outside Applications, an
// AppImage in a folder its user can't write). null when Capy only has to try again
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

// What happens next, said once the reason is: Capy tries again by itself
export function nextText(reason, { retryAt = null } = {}) {
  if (reason === 'rolled-back') return t('It updates by itself when a newer version is out.')
  if (['store', 'store-only', 'not-appimage', 'dev', 'os-too-old'].includes(reason)) return ''
  if (reason === 'disk-full') return t('Free up some space and Capy tries again by itself.')
  if (reason === 'damaged') return ''
  if (retryAt) return t('Capy tries again by itself at {time}.', { time: clock(retryAt) })
  return t('Capy tries again by itself.')
}

// A download that stopped and is starting again by itself (workers/lib/stall.js), in
// plain words: what the worker is doing about it, never something to do. '' when nothing stalls
export function stallText(stall) {
  if (!stall?.stalled) return ''
  if (stall.retryAt) {
    return t('Still downloading: trying again at {time}…', { time: clock(stall.retryAt) })
  }
  if (stall.step === 'updater') return t('Still downloading: picking up where it stopped…')
  if (stall.step === 'restart') return t('Still downloading: starting the download over…')
  return t('Still downloading: looking for peers again…')
}

// The last stall, for Settings → About: when, for how long, and what got it going again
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

// While it downloads, with how far along it is once the worker says (update-progress)
export function downloading(update) {
  return update.percent > 0
    ? t('Downloading an update… {percent}%', { percent: update.percent })
    : t('Downloading an update…')
}

// What the download is doing, so a slow one doesn't look stuck: "250 MB of about 600 MB ·
// 1.3 MB/s · about 4 min left". The whole is an estimate, and each part shows once the worker has
// it: the speed and the time left are measured from the bytes that came (workers/lib/rate.js), the
// time left only at a steady speed. `peers`: Settings → About's box also says from how many peers
// it comes, the sidebar card leaves it to that box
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
  // the update's peers are devices, not people
  if (peers && update.peers === 1) parts.push(t('from 1 device'))
  else if (peers && update.peers > 1) parts.push(t('from {count} devices', { count: update.peers }))
  return parts.join(' · ')
}

// 950e3 → "0.9 MB", 82e6 → "82 MB", 1.06e9 → "1.1 GB"
function megabytes(bytes) {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' GB'
  const mb = bytes / 1e6
  return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' MB'
}
