import * as privacy from '../../privacy.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { attempt } from '../../safe.js'
import { t, lang } from '../../i18n.js'
import { el, leave, roomId, show } from '../call.js'
import { clock } from './insights.js'
import { camera, cameraTold, cameraButton, videoPlayer, audioOnly } from './camera.js'
import { mic, micButton } from './mic.js'
import { callStart, nameOf, people, rooms } from './people.js'

const NAME = 'capy-call'
const STYLES = [
  'css/tokens.css',
  'css/base.css',
  'css/buttons-btn.css',
  'css/float.css',
  'css/rtl.css'
]
const BUTTON = 'btn btn--icon btn--round btn--stage float__btn'

let win = null
let featured = null
let drawn = ''
let stream = null

export function openFloat() {
  if (win && !win.closed) return
  win = window.open('about:blank', NAME)
  if (!win) return
  const doc = win.document
  doc.title = 'Capy'
  for (const href of STYLES) {
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = new URL(href, window.location.href).href
    doc.head.append(link)
  }
  doc.body.className = 'float-body'
  drawn = ''
  drawFloat()
}

export function closeFloat() {
  if (win && !win.closed) attempt(() => win.close())
  win = null
  featured = null
  dropStream()
}

export function drawFloat() {
  // closed by hand: it stays closed for this call
  if (win?.closed) closeFloat()
  if (!win || !roomId) return
  const doc = win.document
  for (const name of ['lang', 'dir', 'data-theme', 'data-accent']) {
    const value = document.documentElement.getAttribute(name)
    if (value !== null && doc.documentElement.getAttribute(name) !== value) {
      doc.documentElement.setAttribute(name, value)
    }
  }
  const time = doc.querySelector('.float__time')
  if (time) time.textContent = clock(Date.now() - callStart())
  const list = people()
  const person = pick(list)
  const hidden = privacy.on()
  const sign = JSON.stringify([
    person?.key,
    person && nameOf(person.key),
    person?.look,
    person?.video,
    hidden,
    !!mic,
    mic?.muted,
    !!camera || cameraTold,
    audioOnly(),
    lang,
    rooms.get(roomId)?.name,
    list.map((one) => one.key)
  ])
  if (sign !== drawn) {
    drawn = sign
    paint(doc, person, hidden)
  }
  doc.querySelector('.float__stage')?.classList.toggle('is-speaking', person?.speaking === true)
}

function paint(doc, person, hidden) {
  const room = rooms.get(roomId)?.name || t('Room')
  const stage = el('div', 'float__stage')
  const media = streamOf(person?.video && !person.me ? videoPlayer?.canvasFor(person.key) : null)
  if (media) {
    const view = doc.createElement('video')
    view.className = 'float__video'
    view.autoplay = true
    view.muted = true
    view.srcObject = media
    stage.append(view)
  } else if (person) {
    stage.append(
      avatar({ key: person.key, name: nameOf(person.key), look: person.look ?? 0, size: 64 })
    )
  }
  if (person) {
    const who = el('span', 'float__who', person.me ? t('You') : nameOf(person.key))
    stage.append(who)
  }

  const info = el('span', 'float__info')
  info.append(
    el('span', 'float__room', room),
    el('span', 'float__time mono', clock(Date.now() - callStart()))
  )
  const back = el('button', BUTTON)
  back.type = 'button'
  back.setAttribute('aria-label', t('Back to the call in {room}', { room }))
  back.title = t('Back to the call')
  back.append(icon('restore'))
  back.addEventListener('click', () => {
    window.bridge.floatBack()
    show()
  })
  const hang = el('button', 'btn btn--icon btn--round btn--hangup float__btn')
  hang.type = 'button'
  hang.setAttribute('aria-label', t('Leave call'))
  hang.title = t('Leave call')
  hang.append(icon('phoneOff'))
  hang.addEventListener('click', () => leave())
  const bar = el('div', 'float__bar')
  bar.append(info, micButton(BUTTON), cameraButton(BUTTON), back, hang)

  const root = el('main', 'float' + (hidden ? ' is-private' : ''))
  root.setAttribute('aria-label', t('Call in {room}', { room }))
  root.append(stage, bar)
  const buttons = [...doc.querySelectorAll('.float__btn')]
  const focused = buttons.indexOf(doc.activeElement)
  const old = doc.querySelector('.float')
  if (old) old.replaceWith(root)
  else doc.body.append(root)
  if (focused !== -1) root.querySelectorAll('.float__btn')[focused]?.focus()
}

function pick(list) {
  const others = list.filter((person) => !person.me)
  const speaking = others.find((person) => person.speaking)
  if (speaking) featured = speaking.key
  const kept = others.find((person) => person.key === featured)
  return kept || others.find((person) => person.video) || others[0] || list[0] || null
}

function streamOf(canvas) {
  if (stream?.canvas === canvas) return stream.media
  dropStream()
  if (!canvas) return null
  stream = { canvas, media: canvas.captureStream() }
  return stream.media
}

function dropStream() {
  for (const track of stream?.media.getTracks() || []) track.stop()
  stream = null
}
