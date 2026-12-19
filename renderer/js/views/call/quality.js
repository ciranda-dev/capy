import { t } from '../../i18n.js'
import { showTip } from '../../ui/soon.js'
import { attempt, safely, listOf } from '../../safe.js'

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

function levelOf(level) {
  return level === 'good' || level === 'fair' || level === 'poor' ? level : null
}

export function signal(reading, { me = false } = {}) {
  return attempt(() => drawSignal(reading, { me }), null)
}

function drawSignal(reading, { me }) {
  if (!reading || !levelOf(reading.level)) return null
  const button = document.createElement('button')
  button.type = 'button'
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

export function labelOf(reading, { me = false } = {}) {
  const level = levelOf(reading?.level)
  if (!level) return ''
  return (me ? YOURS : LEVELS)[level]()
}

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
