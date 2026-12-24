import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as ai from '../../ai.js'
import { readImage } from '../../ai-read.js'
import { onMe, getMe } from '../../me.js'
import { request } from '../../request.js'
import { listOf, report } from '../../safe.js'
import { keepWords, samplesOf, whisperPieces } from './voice.js'
import { GRACE_MS, MAX_MS } from './voice-record.js'

export const WAIT = { SETTLE_MS: 10000, GAP_MS: 2000 }

const tried = new Set()
let inCall = false
let running = false
let timer = null

events.on('call-state', (state) => {
  inCall = !!state
  if (!inCall) later(WAIT.SETTLE_MS)
})

onMe((me) => {
  if (me) return later(WAIT.SETTLE_MS)
  clearTimeout(timer)
  timer = null
  tried.clear()
})

ai.onStatus(() => {
  if (ai.hasModel('asr') || ai.hasModel('ocr')) later(WAIT.SETTLE_MS)
})

bus.on('file-progress', ({ state }) => {
  if (state === 'done') later(WAIT.SETTLE_MS)
})

bus.on('messages', ({ messages }) => {
  if (listOf(messages).some((message) => message?.voice || message?.files)) {
    later(WAIT.SETTLE_MS)
  }
})

function later(ms) {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    next()
  }, ms)
}

async function next() {
  if (running || !getMe()) return
  running = true
  try {
    const voices = await ai.ready('asr')
    if (inCall) return
    let more = 0
    if (voices) more += await readVoices()
    if (ai.hasModel('ocr')) more += await readPictures()
    if (more > 0) later(WAIT.GAP_MS)
  } catch (err) {
    unlessLoggedOut(err)
  } finally {
    running = false
  }
}

// a device removed or logged out meanwhile hears it from the worker before the window knows
function unlessLoggedOut(err) {
  if (err?.said !== 'Log in first') report(err)
}

async function readVoices() {
  const { clips } = await request('get-voice-pending', { skip: [...tried] }, 'voice-pending')
  const fresh = listOf(clips).filter((one) => !tried.has(one?.clipId))
  for (const clip of fresh) {
    if (inCall || !getMe()) return 0
    tried.add(clip.clipId)
    await transcribe(clip).catch(unlessLoggedOut)
    await new Promise((resolve) => setTimeout(resolve, WAIT.GAP_MS))
  }
  return fresh.length
}

async function readPictures() {
  const { pictures } = await request('get-picture-pending', { skip: [...tried] }, 'picture-pending')
  const fresh = listOf(pictures).filter((one) => !tried.has(one?.messageId))
  for (const picture of fresh) {
    if (inCall || !getMe()) return 0
    tried.add(picture.messageId)
    await read(picture).catch(unlessLoggedOut)
    await new Promise((resolve) => setTimeout(resolve, WAIT.GAP_MS))
  }
  return fresh.length
}

// only the first picture of a message is read
async function read({ roomId, messageId }) {
  const me = getMe()?.key
  const { files } = await request(
    'get-files',
    { roomId, messageId },
    'files',
    (one) => one.messageId === messageId
  )
  let text = ''
  for (const { link } of listOf(files)) {
    if (typeof link !== 'string') continue
    const answer = await fetch(link)
    if (!answer.ok) throw new Error('Could not open the picture (' + answer.status + ')')
    if (!answer.headers.get('content-type')?.startsWith('image/')) continue
    const blob = await answer.blob()
    // a format Chromium can't open has no words to give: kept as read, never asked again
    const bitmap = await window.createImageBitmap(blob).catch((err) => {
      report(err)
      return null
    })
    if (!bitmap) break
    try {
      text = await readImage(bitmap, bitmap.width, bitmap.height)
    } finally {
      bitmap.close()
    }
    break
  }
  if (inCall || getMe()?.key !== me) {
    tried.delete(messageId)
    return
  }
  await request(
    'set-picture-text',
    { roomId, messageId, text },
    'picture-text',
    (one) => one.messageId === messageId
  )
}

async function transcribe({ roomId, clipId }) {
  const me = getMe()?.key
  const clip = await request('get-clip', { roomId, clipId }, 'clip', (one) => one.clipId === clipId)
  const links = []
  for (const { fragIdx, link } of listOf(clip.fragments)) links[fragIdx] = link
  if (!clip.done || clip.refused || links.length === 0 || typeof clip.text === 'string') return
  if (!(clip.meta?.duration <= MAX_MS + GRACE_MS)) return
  const parts = []
  // a call or another person on this computer: left for later, never kept for the wrong one
  const stopped = () => {
    if (!inCall && getMe()?.key === me) return false
    tried.delete(clipId)
    return true
  }
  for (const pcm of whisperPieces(await samplesOf(links))) {
    if (stopped()) return
    const { text } = await ai.transcribe(pcm)
    if (text?.trim()) parts.push(text.trim())
  }
  if (!stopped()) keepWords(roomId, clipId, parts)
}
