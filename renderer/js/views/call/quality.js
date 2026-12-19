// The connection quality in a call: the small signal on each person's tile and in the call's people list, and what a tap on it says. The numbers come from the worker, which measures each connection on this device (the round-trip time of its UDX stream, the audio frames and video datagrams that never came, by their sequence numbers, and how unevenly the audio arrives); the words are here. A round trip is never called the call's delay: what a voice takes from mouth to ear is not measured, so nothing here says it.
import { t } from '../../i18n.js'
import { showTip } from '../../ui/soon.js'
import { attempt, safely, listOf } from '../../safe.js'

// The reading the worker sends: { level, rtt, lost, jitter, frames, relayed, reasons }
// The level: 'good', 'fair' or 'poor'. The reasons: 'rtt', 'loss', 'video', 'jitter' and 'relay'
const LEVELS = {
  good: () => t('Connection is good'),
  fair: () => t('Connection is so-so'),
  poor: () => t('Connection is poor')
}
const YOURS = {
  good: () => t('Your connection is good'),
  fair: () => t('Your connection is so-so'),
  poor: () => t('Your connection is poor')
}
const WHY = {
  rtt: () => t('Long round trip'),
  loss: () => t('Audio is getting lost'),
  video: () => t('Video is getting lost'),
  jitter: () => t('The audio is uneven'),
  relay: () => t('Not a direct connection')
}

// A level a peer's reading may name; anything else is none
function levelOf(level) {
  return level === 'good' || level === 'fair' || level === 'poor' ? level : null
}

// The signal: three bars, green (good), amber (so-so) or red (bad). A tap on it says why, in
// words. Nothing on it, or a reading with no level, gives nothing back
export function signal(reading, { me = false } = {}) {
  // (a reading that can't be drawn gives no signal, like none at all)
  return attempt(() => drawSignal(reading, { me }), null)
}

function drawSignal(reading, { me }) {
  if (!reading || !levelOf(reading.level)) return null
  const button = document.createElement('button')
  button.type = 'button'
  // a small status you can press: the standard's chip
  button.className = 'chip chip--btn call__signal call__signal--' + reading.level
  button.dataset.level = reading.level
  const bars = document.createElement('span')
  bars.className = 'call__signal-bars'
  for (let i = 0; i < 3; i++) bars.append(document.createElement('i'))
  button.append(bars)
  const label = labelOf(reading, { me })
  button.setAttribute('aria-label', label)
  button.title = whyOf(reading)
  button.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      showTip(button, whyOf(reading))
    })
  )
  return button
}

// What the signal says about the connection: good, so-so or bad
export function labelOf(reading, { me = false } = {}) {
  const level = levelOf(reading?.level)
  if (!level) return ''
  return (me ? YOURS : LEVELS)[level]()
}

// Why the connection is like this, in words
export function whyOf(reading) {
  if (!reading) return ''
  const reasons = listOf(reading.reasons)
    .map((reason) =>
      typeof reason === 'string' && Object.hasOwn(WHY, reason) ? WHY[reason]() : ''
    )
    .filter(Boolean)
  if (reasons.length > 0) return reasons.join(' · ')
  return labelOf(reading)
}
