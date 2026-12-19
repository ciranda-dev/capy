// What the window's decoders take from someone else's app. The worker already caps how
// much of a peer's media comes here (presence.js); this is the last check before WebCodecs, on
// what the bytes say about themselves. A modified app can write any size in a VP8 keyframe's
// header, and the decoder would make a picture that big (16383 × 16383 is a gigabyte), so a
// keyframe whose size no Capy sends is dropped before it is decoded. Pure: no imports.
// The camera is sent at most 1280 wide and the screen at most 1920 (camera.js), any height
// with their shape kept; a portrait screen of 1920 × 3414 is the tallest an app sends
export const MAX_SIDE = 4096
export const MAX_AREA = 1920 * 4096
// Frames waiting in a decoder before the next one is dropped: a decoder that falls this far
// behind (a flood, a slow computer) skips ahead instead of holding more and more
export const MAX_AUDIO_QUEUE = 25 // 20 ms frames: half a second
export const MAX_VIDEO_QUEUE = 8

// The size a VP8 keyframe says it has ({ width, height }), or null for bytes that aren't one
// (RFC 6386, 9.1: a 3-byte frame tag whose low bit is 0 on a keyframe, the start code 9d 01 2a,
// then the width and the height in 14 bits each, little-endian)
export function vp8Size(bytes) {
  if (!bytes || bytes.length < 10) return null
  if ((bytes[0] & 1) !== 0) return null // an interframe: it has no size of its own
  if (bytes[3] !== 0x9d || bytes[4] !== 0x01 || bytes[5] !== 0x2a) return null
  const width = (bytes[6] | (bytes[7] << 8)) & 0x3fff
  const height = (bytes[8] | (bytes[9] << 8)) & 0x3fff
  return { width, height }
}

// Whether a video frame may go to the decoder: an interframe always (it keeps the keyframe's
// size), a keyframe only with a size an app sends
export function decodable(bytes, key) {
  if (!key) return true
  const size = vp8Size(bytes)
  if (size === null) return false
  const { width, height } = size
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return false
  return width * height <= MAX_AREA
}
