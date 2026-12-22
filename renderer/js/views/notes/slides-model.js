export const SAMPLE = { width: 32, height: 18 }
const CHANGE = 0.06
const STILL = 0.02

export function lumaOf(rgba) {
  const luma = new Uint8Array(rgba.length / 4)
  for (let i = 0; i < luma.length; i++) {
    const at = i * 4
    luma[i] = (rgba[at] * 299 + rgba[at + 1] * 587 + rgba[at + 2] * 114) / 1000
  }
  return luma
}

export function distance(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 1
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / (a.length * 255)
}

// a screen that moves (a video, a scroll) is kept once it holds still on something new
export function keeps(kept, before, now) {
  return distance(now, before) <= STILL && distance(now, kept) > CHANGE
}

// half of a call's slides at most are keyframes, so a long share leaves room for a deck
export function mayKeep({ secure, transcribe, mayRecord, kept, screens, page }, max) {
  if (secure || transcribe === false || mayRecord !== true || kept >= max) return false
  return page > 0 || screens < max / 2
}

export function slideId(slide) {
  return 'slide:' + slide.key + ':' + slide.startMs
}

export function withPictures(notes, pictures) {
  const slides = (Array.isArray(notes.slides) ? notes.slides : []).map((slide) => ({
    ...slide,
    picture: pictures.get(slideId(slide)) ?? null
  }))
  return { ...notes, slides }
}

export function withSlides(transcript, slides, nameOf) {
  const shown = (Array.isArray(slides) ? slides : [])
    .filter((slide) => typeof slide?.text === 'string' && slide.text !== '')
    .map((slide) => ({
      name: nameOf(slide.key),
      startMs: slide.startMs,
      text: slide.text,
      slide: true
    }))
  return [...transcript, ...shown].sort((a, b) => a.startMs - b.startMs)
}
