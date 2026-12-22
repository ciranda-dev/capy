import * as ai from './ai.js'
import * as settings from './settings.js'
import * as events from './events.js'
import { t, lang } from './i18n.js'
import { icon } from './ui/icons.js'
import { useSpeaker } from './media/devices.js'
import { attempt, report, safely } from './safe.js'
import { nextSpeed, offered, speedOf, voicesOf, wavOf } from './read-aloud-plan.js'
import { fromBase64 } from './media/base64.js'

let reading = null
let bar = null
let asked = null
let inCall = false

events.on('call-state', (call) => {
  inCall = !!call
  if (inCall) stop()
})

ai.onSpeech(() => {
  for (const button of document.querySelectorAll('.read-aloud-listen')) button.hidden = !available()
})

// a voice never downloaded never starts the AI worker
export function available() {
  if (inCall || !settings.get('readAloudHere')) return false
  asked ||= ai.speechStatus({ fit: true }).catch((err) => {
    asked = null
    report(err)
  })
  return offered(ai.lastSpeechStatus() ?? { cached: true, fit: null })
}

export function listenButton(room, textOf, what) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'btn btn--sm read-aloud-listen'
  button.append(icon('volume'), document.createTextNode(t('Listen')))
  button.setAttribute('aria-label', t('Listen to {what}', { what }))
  button.hidden = !available()
  button.addEventListener(
    'click',
    safely(() => read(textOf(), what, { secure: !!room?.secure }))
  )
  return button
}

export function read(text, what, { language = 'auto', secure = true } = {}) {
  stop()
  if (inCall) return
  const mine = { what, clips: [], audio: null, state: 'preparing', done: false, failed: null }
  const job = ai.speak(text, {
    language,
    secure,
    fallback: lang,
    voices: voicesOf(settings.get('readAloudVoices')),
    onChunk: (frame) => {
      if (reading !== mine) return
      const pcm = fromBase64(frame.pcm)
      const rate = Number.isInteger(frame.rate) && frame.rate > 0 ? frame.rate : 44100
      mine.clips.push(URL.createObjectURL(new Blob([wavOf(pcm, rate)], { type: 'audio/wav' })))
      if (mine.state === 'preparing') next()
    }
  })
  mine.job = job
  reading = mine
  job.promise.then(
    () => {
      mine.done = true
      if (reading === mine && mine.state === 'preparing') next()
    },
    (err) => {
      if (reading !== mine || err?.cancelled) return
      report(err)
      fail(mine, err?.code === 'language' ? t('Capy can’t read this language aloud') : null)
    }
  )
  paint()
}

function next() {
  const mine = reading
  if (!mine || mine.state === 'paused' || mine.state === 'failed') return
  const url = mine.clips.shift()
  if (!url) {
    if (mine.done) stop()
    else {
      mine.state = 'preparing'
      paint()
    }
    return
  }
  const audio = new Audio(url)
  audio.playbackRate = speedOf(settings.get('readAloudSpeed'))
  audio.addEventListener('error', () => {
    if (reading === mine) fail(mine)
  })
  audio.addEventListener('ended', () => {
    URL.revokeObjectURL(url)
    if (reading === mine) next()
  })
  mine.audio = audio
  mine.state = 'playing'
  useSpeaker(audio)
    .then(
      () => reading === mine && mine.audio === audio && mine.state === 'playing' && audio.play()
    )
    .catch(report)
  paint()
}

function fail(mine, why = null) {
  if (!mine.done) attempt(() => mine.job.cancel())
  mine.done = true
  mine.audio?.pause()
  for (const url of mine.clips.splice(0)) URL.revokeObjectURL(url)
  mine.failed = why || t('Couldn’t read it aloud')
  mine.state = 'failed'
  paint()
}

export function toggle() {
  const mine = reading
  if (!mine) return
  if (mine.state === 'playing') {
    mine.audio.pause()
    mine.state = 'paused'
  } else if (mine.state === 'paused') {
    mine.state = 'playing'
    if (mine.audio && !mine.audio.ended) mine.audio.play().catch(report)
    else next()
  }
  paint()
}

export function stop() {
  const mine = reading
  if (!mine) return
  reading = null
  if (!mine.done) attempt(() => mine.job.cancel())
  if (mine.audio) {
    mine.audio.pause()
    URL.revokeObjectURL(mine.audio.src)
  }
  for (const url of mine.clips) URL.revokeObjectURL(url)
  paint()
}

function faster() {
  const rate = nextSpeed(speedOf(settings.get('readAloudSpeed')))
  settings.set('readAloudSpeed', rate)
  if (reading?.audio) reading.audio.playbackRate = rate
  paint()
}

function paint() {
  if (!reading) {
    bar?.element.remove()
    return
  }
  bar ||= makeBar()
  if (!bar.element.isConnected) document.body.append(bar.element)
  const { state, what, failed } = reading
  bar.title.textContent = what
  bar.status.textContent =
    state === 'failed'
      ? failed
      : state === 'preparing'
        ? t('Getting the voice ready…')
        : state === 'paused'
          ? t('Paused')
          : t('Reading aloud')
  bar.status.classList.toggle('is-error', state === 'failed')
  bar.toggle.hidden = state === 'failed'
  bar.toggle.disabled = state === 'preparing'
  bar.toggle.replaceChildren(icon(state === 'paused' ? 'play' : 'pause'))
  bar.toggle.setAttribute('aria-label', state === 'paused' ? t('Resume') : t('Pause'))
  const rate = speedOf(settings.get('readAloudSpeed'))
  const speed = new Intl.NumberFormat(lang).format(rate) + '×'
  bar.speed.textContent = speed
  bar.speed.setAttribute('aria-label', t('Reading speed {speed}: faster', { speed }))
}

function makeBar() {
  const element = document.createElement('div')
  element.className = 'read-aloud'
  element.setAttribute('role', 'region')
  element.setAttribute('aria-label', t('Read aloud'))
  const mark = document.createElement('span')
  mark.className = 'read-aloud__mark'
  mark.append(icon('volume'))
  const text = document.createElement('span')
  text.className = 'read-aloud__text'
  const title = document.createElement('span')
  title.className = 'read-aloud__title'
  const status = document.createElement('span')
  status.className = 'read-aloud__status'
  status.setAttribute('aria-live', 'polite')
  text.append(title, status)
  const toggleButton = control('read-aloud__toggle', toggle)
  const speed = control('read-aloud__speed mono', faster)
  const close = control('read-aloud__close', stop)
  close.append(icon('x'))
  close.setAttribute('aria-label', t('Stop reading'))
  element.append(mark, text, toggleButton, speed, close)
  return { element, title, status, toggle: toggleButton, speed }
}

function control(className, run) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'read-aloud__btn ' + className
  button.addEventListener('click', safely(run))
  return button
}
