// The clipboard, and the button that copies a thing and turns into a check for a moment. A secure room
// has neither: nothing leaves it, so the clipboard is shut while one is on screen and the buttons aren't there.
import { t } from './i18n.js'
import { icon } from './ui/icons.js'
import { toBase64 } from './media/base64.js'
import { isProtecting } from './views/chat/secure.js'

const bridge = window.bridge

// Nothing leaves a secure room
export function canCopy() {
  return !isProtecting()
}

export async function copyText(text) {
  if (!canCopy()) return false
  const value = typeof text === 'string' ? text : String(text ?? '')
  if (!value) return false
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    return false
  }
}

// A photo on the clipboard: the window draws it as a PNG (only a page can read an image)
// and main puts that on the clipboard, which a window in the background can't do
export async function copyImage(src) {
  if (!canCopy() || typeof src !== 'string' || !src) return false
  try {
    const png = await pngOf(src)
    if (!bridge.writeImage) return false
    return (await bridge.writeImage(png)) === true
  } catch {
    return false
  }
}

async function pngOf(src) {
  // Only a picture this device already holds: a data: preview, or the worker's own blob link
  const local = /^(data:image\/|blob:|http:\/\/127\.0\.0\.1:)/.test(src)
  if (!local) throw new Error('not a local picture')
  const response = await fetch(src)
  if (!response.ok) throw new Error('the picture did not come')
  const blob = await response.blob()
  const bitmap = await window.createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!png) throw new Error('no picture')
  return toBase64(new Uint8Array(await png.arrayBuffer()))
}

// A button that copies a thing and turns into a check for a moment, keeping its size: an icon, so only the
// glyph changes (a small quiet .btn--icon; with `text` an ordinary .btn, which stays that colour when it
// says Copied). copy-btn on either keeps it off a secure room's screen (copy.css). It has a name and a
// tooltip, since an icon says nothing to a screen reader. A copy that fails says so too; `done(state)`
// hears it ('copied', 'failed', then null when the button is back), for a live region to say it
export function copyButton(
  getText,
  { label = t('Copy'), className = '', title = label, text = false, done = null } = {}
) {
  const button = document.createElement('button')
  button.type = 'button'
  // With `text` the button says what it copies next to its glyph (two copy buttons side by side
  // are told apart that way), and only the glyph changes when it has copied: the size stays
  button.className = text
    ? [className, 'btn', 'copy-btn', 'notes__copy'].filter(Boolean).join(' ')
    : [className, 'btn', 'btn--sm', 'btn--icon', 'btn--quiet', 'copy-btn'].filter(Boolean).join(' ')
  button.setAttribute('aria-label', label)
  button.title = title
  let glyph = icon('copy')
  button.append(glyph)
  if (text) button.append(document.createTextNode(label))
  const show = (name, state, text) => {
    const next = icon(name)
    glyph.replaceWith(next)
    glyph = next
    button.classList.toggle('is-copied', state === 'copied')
    button.classList.toggle('is-failed', state === 'failed')
    button.setAttribute('aria-label', text)
    done?.(state)
  }
  let timer = null
  button.addEventListener('click', async () => {
    const value = typeof getText === 'function' ? getText() : getText
    const ok = typeof value === 'string' ? await copyText(value) : false
    if (!ok && !canCopy()) return // a secure room says nothing, it has no button
    if (ok) show('check', 'copied', t('Copied'))
    else show('x', 'failed', t("Couldn't copy"))
    clearTimeout(timer)
    timer = setTimeout(() => show('copy', null, label), 1600)
  })
  return button
}
