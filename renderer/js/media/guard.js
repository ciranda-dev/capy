export const MAX_SIDE = 4096
export const MAX_AREA = 1920 * 4096
export const MAX_AUDIO_QUEUE = 25
export const MAX_VIDEO_QUEUE = 8

export function vp8Size(bytes) {
  if (!bytes || bytes.length < 10) return null
  if ((bytes[0] & 1) !== 0) return null
  if (bytes[3] !== 0x9d || bytes[4] !== 0x01 || bytes[5] !== 0x2a) return null
  const width = (bytes[6] | (bytes[7] << 8)) & 0x3fff
  const height = (bytes[8] | (bytes[9] << 8)) & 0x3fff
  return { width, height }
}

export function decodable(bytes, key) {
  if (!key) return true
  const size = vp8Size(bytes)
  if (size === null) return false
  const { width, height } = size
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return false
  return width * height <= MAX_AREA
}
