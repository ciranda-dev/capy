const SIZE = 20
const WIDE = 1.15
const FONT = '16px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'

const answers = new Map()
let ctx = null
let tried = false
let boxes = null
let one = 0

function context() {
  if (tried) return ctx
  tried = true
  try {
    const canvas = document.createElement('canvas')
    canvas.width = SIZE
    canvas.height = SIZE
    ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.font = FONT
    ctx.textBaseline = 'top'
    one = ctx.measureText('😀').width
    boxes = new Set([drawing('\u{10fffe}'), drawing('￿')])
  } catch {
    ctx = null
  }
  return ctx
}

function drawing(text) {
  ctx.clearRect(0, 0, SIZE, SIZE)
  ctx.fillText(text, 0, 2)
  const data = ctx.getImageData(0, 0, SIZE, SIZE).data
  let covered = ''
  for (let i = 3; i < data.length; i += 4) covered += data[i] > 40 ? '1' : '0'
  return covered
}

export function canDraw(char) {
  if (answers.has(char)) return answers.get(char)
  if (!context() || !(one > 0)) return true
  let ok = true
  try {
    ok = ctx.measureText(char).width / one <= WIDE && !boxes.has(drawing(char))
  } catch {
    ok = true
  }
  answers.set(char, ok)
  return ok
}

export function warm(chars) {
  const later = window.requestIdleCallback || ((fn) => setTimeout(fn, 50))
  let at = 0
  const step = (deadline) => {
    while (at < chars.length && (!deadline?.timeRemaining || deadline.timeRemaining() > 4)) {
      canDraw(chars[at++])
      if (at % 100 === 0 && !deadline?.timeRemaining) break
    }
    if (at < chars.length) later(step)
  }
  later(step)
}
