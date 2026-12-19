// Bytes to and from base64, for the worker's pipe: Opus packets and samples. Its own
// module so the sender, the copy and the deck can use it without importing each other.
export function toBase64(bytes) {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return window.btoa(text)
}

export function fromBase64(text) {
  return Uint8Array.from(window.atob(text), (char) => char.charCodeAt(0))
}
