import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import * as ai from '../../ai.js'
import { readImage } from '../../ai-read.js'
import { jpegOf } from '../../media/jpeg.js'
import { report, safely } from '../../safe.js'
import { COUNT, BYTES, TEXT } from '../../limits.js'
import { secureOf } from '../chat/secure.js'
import { roomId } from '../call.js'
import { callIds, callMoment } from './people.js'
import { ruleFor } from './record.js'
import { keeps, lumaOf, mayKeep, SAMPLE } from '../notes/slides-model.js'

const CHECK_MS = 2000

const counts = new Map()
const pages = new Set()
let stopWatch = null

function keeping(page) {
  const id = roomId
  const callId = id ? callIds.get(id) : null
  if (!callId || page > COUNT.deckPages) return null
  const state = {
    secure: secureOf(id),
    transcribe: settings.get('transcribe'),
    mayRecord: ruleFor(id)?.mayRecord,
    kept: counts.get(callId) || 0,
    screens: counts.get(callId + ':screen') || 0,
    page
  }
  return mayKeep(state, COUNT.slidesPerCall) ? { roomId: id, callId } : null
}

async function keep(at, { startMs, page = 0, text = '', source, width, height }) {
  const slide = { side: BYTES.slideSide, bytes: BYTES.slide }
  const picture = await jpegOf(source, width, height, slide)
  // a deck page brings its PDF's text; only a shared screen needs the reader
  const read =
    page === 0 && ai.hasModel('ocr')
      ? await readImage(source, width, height).catch((err) => {
          report(err)
          return ''
        })
      : text
  const said = read.slice(0, TEXT.slide.max)
  if (!picture && !said) return false
  const startAt = Math.max(0, Math.round(startMs))
  bus.send('add-slide', { ...at, startMs: startAt, page, text: said, picture })
  counts.set(at.callId, (counts.get(at.callId) || 0) + 1)
  if (page === 0) counts.set(at.callId + ':screen', (counts.get(at.callId + ':screen') || 0) + 1)
  return true
}

export function watchScreen(track) {
  stopWatching()
  const capture = new window.ImageCapture(track)
  const sample = document.createElement('canvas')
  sample.width = SAMPLE.width
  sample.height = SAMPLE.height
  const context = sample.getContext('2d', { willReadFrequently: true })
  let kept = null
  let before = null
  let busy = false
  let stopped = false
  const timer = setInterval(
    safely(async () => {
      if (busy || stopped || track.readyState !== 'live') return
      const at = keeping(0)
      if (!at) return
      busy = true
      let frame = null
      try {
        frame = await capture.grabFrame()
        if (stopped) return
        context.drawImage(frame, 0, 0, sample.width, sample.height)
        const now = lumaOf(context.getImageData(0, 0, sample.width, sample.height).data)
        const changed = keeps(kept, before, now)
        before = now
        if (!changed) return
        // the frame held still since the check before, so it was shown then
        const shown = { startMs: callMoment() - CHECK_MS, source: frame }
        if (await keep(at, { ...shown, width: frame.width, height: frame.height })) kept = now
      } catch (err) {
        if (!stopped && track.readyState === 'live') throw err
      } finally {
        frame?.close()
        busy = false
      }
    }),
    CHECK_MS
  )
  stopWatch = () => {
    stopped = true
    clearInterval(timer)
  }
}

export function stopWatching() {
  if (stopWatch) stopWatch()
  stopWatch = null
}

export function keepPage({ deck, page, data, text, since }) {
  const at = keeping(page)
  if (!at) return
  const id = at.callId + ':' + deck + ':' + page
  if (pages.has(id)) return
  pages.add(id)
  const startMs = callMoment() - (performance.now() - since)
  window
    .createImageBitmap(new Blob([data], { type: 'image/jpeg' }))
    .then((bitmap) =>
      keep(at, {
        startMs,
        page,
        text: typeof text === 'string' ? text : '',
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height
      }).finally(() => bitmap.close())
    )
    .then(
      (kept) => {
        if (!kept) pages.delete(id)
      },
      (err) => {
        pages.delete(id)
        report(err)
      }
    )
}
