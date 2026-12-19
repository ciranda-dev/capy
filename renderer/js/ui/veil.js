import { t } from '../i18n.js'
import { icon } from './icons.js'
import { attempt } from '../safe.js'

const LABELS = {
  photo: () => t('Photo'),
  video: () => t('Video'),
  gif: () => t('GIF'),
  sticker: () => t('Sticker'),
  file: () => t('File')
}

export function veil(kind, options) {
  const compact = options?.compact === true
  const element = document.createElement('span')
  element.className = compact ? 'privacy-veil privacy-veil--compact' : 'privacy-veil'
  element.setAttribute('aria-hidden', 'true')
  if (!compact) {
    const eye = document.createElement('span')
    eye.className = 'privacy-veil__eye'
    const glyph = attempt(() => icon('eyeOff'), null)
    if (glyph) eye.append(glyph)
    element.append(eye)
  }
  const label = document.createElement('span')
  label.className = 'privacy-veil__label'
  const name = typeof kind === 'string' && Object.hasOwn(LABELS, kind) ? kind : 'file'
  label.textContent = LABELS[name]()
  element.append(label)
  return element
}
