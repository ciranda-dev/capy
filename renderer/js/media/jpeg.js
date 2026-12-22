import { toBase64 } from './base64.js'

const QUALITIES = [0.72, 0.56, 0.4]
const SHRINK = 0.75

export function fitOf(width, height, side) {
  const scale = Math.min(1, side / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  }
}

export async function jpegOf(source, width, height, { side, bytes }) {
  const canvas = document.createElement('canvas')
  let size = fitOf(width, height, side)
  for (let step = 0; step < 3; step++) {
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    // a JPEG keeps no transparency: what shows through is white, as on a page
    context.fillStyle = '#fff'
    context.fillRect(0, 0, size.width, size.height)
    context.drawImage(source, 0, 0, size.width, size.height)
    for (const quality of QUALITIES) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (blob && blob.size <= bytes) return toBase64(new Uint8Array(await blob.arrayBuffer()))
    }
    size = fitOf(size.width * SHRINK, size.height * SHRINK, side)
  }
  return null
}
