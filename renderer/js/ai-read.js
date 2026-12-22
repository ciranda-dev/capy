import * as ai from './ai.js'
import { jpegOf } from './media/jpeg.js'
import { BYTES } from './limits.js'

// read larger than a slide's picture, so small words stay legible
const READ_SIDE = 1920

export async function readImage(source, width, height) {
  const image = await jpegOf(source, width, height, { side: READ_SIDE, bytes: BYTES.screenshot })
  if (!image) throw new Error('That picture is too detailed to read')
  return ai.readText(image)
}
