// What the privacy screen puts over a photo, a video, a GIF, a sticker or a file that it hides: a round eye-off button and a small label with what it is, so a hidden thing says so instead of being a blur with nothing in it. It is drawn only while the screen is on and the thing isn't shown (privacy.css), it sits over the media without taking any room and a screen reader skips it. A compact one (a file's card) is only the label.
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
  // a kind from a peer's record ('constructor', '__proto__', a number) is a file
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
