// A picture made small on this device: the middle square of any image the system opens, as a WebP
// drawn smaller and plainer until it fits. A profile's photo, a room's picture and a link preview's
// picture (whose bytes the worker fetched: Chromium decodes them in this sandboxed window, never
// the worker) are made here; the worker checks each one again (trust.photoOf) before it signs or
// sends it
import { t } from '../i18n.js'

export const MAX_PHOTO = 32 * 1024 // bytes, as the worker takes them
// px, a square, small until it fits. Starts at 512 (trust.js's MAX_PHOTO_SIDE): apps already out
// reject a photo above it, so a larger one would make this person vanish for them
export const PHOTO_SIZES = [512, 384, 256, 192, 128]
const QUALITIES = [0.85, 0.7, 0.55, 0.4]

// The types a picker offers
export const PICTURE_TYPES = 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp'

// { url, base64 } of `file` cut to a square, at the first of `sizes` it fits at
export function squarePhoto(file, sizes = PHOTO_SIZES) {
  return squareWebp(file, { sizes, maxBytes: MAX_PHOTO })
}

// blob: a File or a Blob of an image. sizes: the square's sides to try, largest first.
// maxBytes: the most the WebP may weigh. { url, base64 }, or it throws with what to tell
export async function squareWebp(blob, { sizes, maxBytes }) {
  if (!blob.type.startsWith('image/')) {
    throw new Error(t('Pick a picture: PNG, JPG, WebP or GIF.'))
  }
  let bitmap
  try {
    bitmap = await window.createImageBitmap(blob)
  } catch {
    throw new Error(t('That picture couldn’t be opened.'))
  }
  const side = Math.min(bitmap.width, bitmap.height)
  const x = (bitmap.width - side) / 2
  const y = (bitmap.height - side) / 2
  for (const size of sizes) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    canvas.getContext('2d').drawImage(bitmap, x, y, side, side, 0, 0, size, size)
    for (const quality of QUALITIES) {
      const url = canvas.toDataURL('image/webp', quality)
      if (!url.startsWith('data:image/webp;base64,')) {
        bitmap.close()
        throw new Error(t('This system can’t make WebP pictures.'))
      }
      const base64 = url.slice(url.indexOf(',') + 1)
      if ((base64.length * 3) / 4 <= maxBytes) {
        bitmap.close()
        return { url, base64 }
      }
    }
  }
  bitmap.close()
  throw new Error(t('That picture has too much detail to make small enough. Try a plainer one.'))
}
