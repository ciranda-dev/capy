export const SPEEDS = [0.75, 1, 1.25, 1.5, 2]
export const VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5']
export const VOICE_LANGUAGES = ['en', 'pt', 'es', 'ar']

export function speedOf(value) {
  return SPEEDS.includes(value) ? value : 1
}

export function nextSpeed(value) {
  return SPEEDS[(SPEEDS.indexOf(speedOf(value)) + 1) % SPEEDS.length]
}

export function voicesOf(value) {
  const stored = value !== null && typeof value === 'object' ? value : {}
  const out = {}
  for (const code of VOICE_LANGUAGES) {
    out[code] = VOICES.includes(stored[code]) ? stored[code] : VOICES[0]
  }
  return out
}

export function offered(status) {
  return status?.cached === true && status.fit?.verdict !== 'too-large'
}

export function wavOf(pcm, rate) {
  const out = new Uint8Array(44 + pcm.byteLength)
  const view = new DataView(out.buffer)
  const text = (at, value) => {
    for (let i = 0; i < value.length; i++) out[at + i] = value.charCodeAt(i)
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + pcm.byteLength, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, pcm.byteLength, true)
  out.set(pcm, 44)
  return out
}
