import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import * as settings from '../settings.js'
import * as sight from '../sight.js'
import { onMe, getMe } from '../me.js'
import { icon } from '../ui/icons.js'
import { toast } from '../ui/toast.js'
import { closeMenu } from './chat/popups.js'
import '../media/voice.js'
import '../media/camera.js'
import './call/screen.js'
import { createDeck } from './call/deck.js'
import { keepPage } from './call/slides.js'
import '../ui/backdrop.js'
import { chime } from '../media/tones.js'
import { callChanged, resetRing } from './call/ring.js'
import { unlinkedIn, headcount, routeLabel, isHuddle } from './call/limit.js'
import './call/pages.js'
import { clock } from './call/insights.js'
import './call/quality.js'
import './call/connection.js'
import './call/lobby.js'
import './call/canvas/session.js'
import { tickAgenda, meetingOfCall } from './call/agenda.js'
import * as found from '../found.js'
import './call/found-tab.js'
import { tickRound, dropRound } from './call/round.js'
import { dropPolls } from './call/polls.js'
import { dropQuestions } from './call/questions.js'
import {
  onBreakout,
  breakoutBar,
  breakoutLine,
  barState,
  tickBreakout,
  dropBreakout
} from './call/breakout.js'
import '../media/transcriber.js'
import * as ai from '../ai.js'
import './call/panel.js'
import {
  closeMark,
  markHint,
  placeMarksNote,
  closeNote as closeMarksNote,
  MARK_KEYS
} from './call/marks.js'
import { messagesTab } from './call/messages.js'
import { askTab } from './call/ask.js'
import './call/shared-notes.js'
import { createFloats } from './call/reactions.js'
import { createCaptions } from './call/captions.js'
import { createFollow } from './call/follow.js'
import { createReadAhead } from './call/read-ahead.js'
import './call/shelf.js'
import { secureOf, secureLabel, setShown, startAloneNote, START_ALONE } from './chat/secure.js'
import { whenRoom } from './chat/state.js'
import { attempt, safely, textOf } from '../safe.js'
import * as afterCall from '../after-call.js'
import { t, lang, onLanguage } from '../i18n.js'
import { resetAsks } from './call/asks.js'
import { mountRecording, stopRecording, onRule } from './call/record.js'
import { mountStudio, endStudio } from './call/studio.js'
import {
  mountCamera,
  startPlayers,
  startCamera,
  video,
  screenOut,
  stopCamera,
  stopScreen,
  closePlayers,
  backdropStats,
  backdropNote,
  poorNote,
  mountVideo,
  mountSound,
  camera,
  screenStream,
  fullCamera,
  audioOnly,
  setAudioOnly
} from './call/camera.js'
import { mountInk, resetInk } from './call/screen-ink.js'
import { closeCanvas, closeNotes } from './call/canvas-notes.js'
import { openFloat, closeFloat, drawFloat } from './call/float.js'
import {
  canvasSign,
  canvasSaid,
  paintShelf,
  shelfFocus,
  shelfView,
  headerWatch,
  fitShelf,
  refocusShelf
} from './call/chips.js'
import {
  closeReactions,
  recorders,
  recordingBanner,
  controlsBar,
  hangUp,
  recordingName,
  studioNote,
  forgetStudioAsks
} from './call/controls.js'
import {
  presentDeck,
  guestsMoved,
  mountGuests,
  resetGuests,
  syncGuests,
  tiles,
  unpinGone,
  endGuests
} from './call/guests.js'
import { mountJoin, lobby, closeLobby, prepare } from './call/join.js'
import { mountKeys } from './call/keys.js'
import {
  mic,
  muteMic,
  mountMic,
  resetWarnings,
  startPlayer,
  adoptMic,
  stopMic,
  closePlayer,
  showLevel,
  level,
  levels,
  showLevelOf,
  micButton
} from './call/mic.js'
import {
  who,
  calls,
  callIds,
  mountPeople,
  removing,
  tileOf,
  devices,
  rooms,
  startWaiting,
  waiting,
  startRingback,
  callMoment,
  endRingback,
  present,
  callStart,
  feedFound,
  speakingIds,
  people
} from './call/people.js'
import {
  paintDots,
  panelTab,
  renderPanel,
  mountPanel,
  pickTab,
  startConnections,
  panels,
  panelOpen,
  visibleTabs,
  panelToggle,
  showTab,
  panelView,
  syncFollow,
  watchPanel,
  stopConnections,
  resetPolls
} from './call/side-panel.js'
import {
  resetView,
  stagePages,
  stripPages,
  layoutStage,
  drawStage,
  layout,
  syncView
} from './call/stage.js'
import {
  live,
  mountTranscript,
  resetLive,
  captioned,
  restorePanelScroll,
  mountFollow
} from './call/transcript.js'
import { stageView, endFullScreen, resetStageView, zoomable, applyZoom } from './call/zoom-tools.js'

const TAKEN_OUT = 'You were taken out of this call. You can join the next one'
const ASK_FIRST = 'Ask to join first: an owner or admin lets you into this call'
export let root = null
export let roomId = null
export let joinedAt = 0
export let insights = null
let ticker = null
export const BAR_BUTTON = 'btn btn--icon btn--round btn--xl btn--stage call__control'
export const TILE_BUTTON = 'btn btn--sm btn--icon btn--stage'
export const floats = createFloats()
export const deck = createDeck({
  roomId: () => roomId,
  who: (key) => who(roomId, key),
  changed: () => presentDeck(),
  moved: () => guestsMoved(),
  slide: keepPage
})
export const captions = createCaptions({ who: (key) => who(roomId, key) })
export const messages = messagesTab({ onChange: () => paintDots() })
export const askPast = askTab()
export const follow = createFollow({
  who: (key) => who(roomId, key),
  names: () =>
    (calls.get(roomId) || []).map((person) => {
      const profile = who(roomId, person.key)
      return profile.name || '#' + profile.tag
    }),
  segments: () => live.segments,
  secure: () => !!secureOf(roomId),
  callId: () => (roomId ? (callIds.get(roomId) ?? null) : null),
  onChange: () => {
    if (roomId && panelTab === 'transcript' && follow.mode() === 'sofar') renderPanel()
  }
})
const leftAt = new Map()
let barDrawn = null

export function mount(element) {
  root = element
  root.classList.add('call')
  mountCamera()
  mountGuests()
  mountRecording({ onChange: () => roomId && render() })
  mountStudio({
    onChange: () => roomId && render(),
    camera: () => camera,
    voice: () => (mic && !mic.muted ? mic.stream : null),
    screen: () => screenStream,
    fullCamera,
    name: (source) =>
      recordingName(
        ` · ${getMe()?.name || ''} · ${source === 'screen' ? t('Screen') : t('Camera')}`
      )
  })
  onRule((id) => id === roomId && render())
  onLanguage(() => {
    attempt(render)
    attempt(renderPanel)
    attempt(renderDock)
  })
  mountJoin()
  mountPanel()
  mountPeople()
  bus.on('error', ({ request, roomId: id, message }) => {
    if (request === 'call-control') removing.clear()
    if (request === 'ask-to-join' && lobby?.roomId === id) lobby.handle?.refused(message)
    if (request !== 'join-call' || id !== roomId) return
    if (message !== START_ALONE && message !== TAKEN_OUT && message !== ASK_FIRST) return
    leave({ quiet: true, tell: false, toChat: true })
    toast(
      message === START_ALONE
        ? startAloneNote()
        : message === ASK_FIRST
          ? t('Ask to join first: an owner or admin lets you into this call')
          : t(TAKEN_OUT)
    )
  })
  for (const type of ['deck', 'deck-want', 'deck-page']) {
    bus.on(
      type,
      safely((m) => deck.handle(type, m))
    )
  }

  for (const type of ['room-erased', 'room-left']) {
    bus.on(type, ({ roomId: id }) => {
      if (lobby?.roomId === id) closeLobby()
      if (id === roomId) leave({ quiet: true, tell: false, toChat: false })
    })
  }

  bus.on('call-ended', ({ roomId: id, by }) => {
    if (id !== roomId) return
    leave({ tell: false, toChat: true })
    const owner = who(id, by)
    toast(t('{name} ended the call for everyone', { name: owner.name || '#' + owner.tag }))
  })

  mountTranscript()
  const profileName = (id, key) => {
    const profile = who(id, key) || {}
    return textOf(profile.name, 80) || '#' + textOf(profile.tag, 16)
  }
  createReadAhead({
    callOf: (id) => {
      const people = calls.get(id) || []
      const callId = callIds.get(id)
      return people.length > 0 && callId ? { callId, people: people.length } : null
    },
    inCallOf: () => roomId,
    wasIn: (callId) =>
      (roomId !== null && callIds.get(roomId) === callId) ||
      [...leftAt.values()].some((left) => left.callId === callId),
    nameOf: profileName,
    namesOf: (id) => (calls.get(id) || []).map((person) => profileName(id, person.key))
  })

  bus.on('reaction', ({ roomId: id, from, emoji }) => {
    if (id !== roomId) return
    const person = who(id, from)
    floats.float(tileOf(from), emoji, person.name || '#' + person.tag)
  })
  bus.on('call-control', ({ roomId: id, by, action }) => {
    if (id !== roomId) return
    const owner = who(id, by)
    const name = owner.name || '#' + owner.tag
    if (action === 'mute') {
      if (mic && !mic.muted) {
        muteMic(true)
        render()
        renderDock()
      }
      toast(t('{name} muted you. Unmute when you want to talk', { name }))
    }
    if (action === 'lower') toast(t('{name} lowered your hand', { name }))
    if (action === 'remove') {
      leave({ tell: false, toChat: true })
      toast(t('{name} took you out of this call. You can join the next one', { name }))
    }
  })
  bus.on('call-full', ({ roomId: id }) => {
    if (id !== roomId) return
    leave({ tell: false, toChat: true })
    toast(t('The call filled up just before you. You can join when someone leaves'))
  })
  settings.onChange('captions', () => {
    captions.setOn(settings.get('captions') === true)
    if (roomId) render()
  })
  mountFollow()
  bus.on('insights', ({ roomId: id, insights: numbers }) => {
    if (id !== roomId) return
    insights = numbers
    if (panelTab === 'insights') renderPanel()
  })

  mountMic()
  mountKeys()
  mountVideo()
  mountSound()
  mountInk()
  events.on(
    'open-call',
    whenRoom(({ roomId: id, camera: withCamera, meeting = null, huddle = false }) =>
      prepare(id, { camera: withCamera, meeting, huddle })
    )
  )
  onBreakout((id) => {
    if (id === roomId) scheduleRender()
  })
  watchPanel()
  events.on('show-call', () => {
    if (roomId) show()
  })
  events.on('call-mark', ({ roomId: id, kind } = {}) => {
    if (!roomId || id !== roomId || secureOf(roomId) || !MARK_KEYS[kind]) return
    show()
    root.querySelector('.call__mark--' + kind)?.click()
  })
  events.on('leave-call', () => {
    if (roomId) leave()
  })
  router.onPane((name) => {
    if (name !== 'call' && stageView.expanded) attempt(endFullScreen)
    const left = name !== 'call' && lobby !== null
    if (left) closeLobby()
    if (name !== 'call' && (roomId || left)) events.emit('sidebar', { restore: true })
    renderDock()
  })
  router.onView((name) => {
    if (name === 'main' || !lobby) return
    closeLobby()
    if (roomId) return show()
    router.setPane('chat')
    events.emit('sidebar', { restore: true })
  })
  for (const type of ['app-closing', 'leaving']) {
    events.on(type, () => {
      closeMenu()
      resetRing()
      closeLobby()
      if (roomId) leave({ quiet: true, tell: false })
    })
  }
  onMe((me) => {
    if (me !== false) return
    closeLobby()
    if (roomId) leave({ quiet: true, tell: false })
    calls.clear()
    devices.clear()
    resetRing()
    resetAsks()
  })
}

export function open(
  id,
  { mic: openMic = null, camera: openCam = null, audioOnly: audio = false } = {},
  meeting = null,
  { huddle = false } = {}
) {
  if (roomId === id) return show()
  if (roomId) leave({ quiet: true })
  roomId = id
  events.emit('call-state', { roomId: id, name: rooms.get(id)?.name || t('Room') })
  setShown('call', id)
  if (secureOf(id)) pickTab('insights')
  joinedAt = Date.now()
  resetGuests()
  resetStageView()
  resetView()
  insights = null
  startConnections()
  startWaiting(id, huddle)
  resetWarnings()
  bus.send('join-call', {
    roomId: id,
    askToJoin: true,
    ...(meeting && { meeting: { meetingId: meeting.meetingId, occurrence: meeting.occurrence } }),
    ...(huddle && { huddle: true })
  })
  if (meeting) pickTab('agenda')
  if (!secureOf(id)) bus.send('get-recording-rule', { roomId: id })
  bus.send('call-load', ai.busy())
  ai.resetStrain()
  callChanged(id, calls.get(id) || [], { here: true })
  startPlayer(id)
  startPlayers(id)
  syncGuests()
  if (waiting) startRingback()
  ticker = setInterval(tick, 1000)
  resetLive()
  const before = leftAt.get(id)
  const catching = follow.begin({
    joinedMs: callMoment(),
    fromMs: before && before.callId === callIds.get(id) ? before.moment : 0
  })
  if (catching && callIds.get(id)) bus.send('get-notes', { roomId: id, callId: callIds.get(id) })
  messages.start(id)
  captioned.clear()
  captions.reset()
  captions.setOn(settings.get('captions') === true)
  if (settings.get('transcribe') !== false && !secureOf(id)) ai.load('asr').catch(() => {})
  setAudioOnly(audio)
  if (openMic) adoptMic(openMic)
  if (openCam) startCamera(openCam)
  show()
  attempt(openFloat)
}

export function followLoad(me) {
  if (!me) return
  const level = me.quality?.level ?? null
  ai.noteCall({ level, lag: me.lag ?? null })
  video?.noteLink(level)
  screenOut?.noteLink(level)
  video?.noteAudience(me.audience?.camera)
  screenOut?.noteAudience(me.audience?.screen)
}

ai.onBusy((busy) => {
  if (roomId) bus.send('call-load', busy)
})

export function show() {
  closeLobby()
  render()
  router.setPane('call')
  if (roomId && !secureOf(roomId)) attempt(markHint)
  events.emit('sidebar', { collapsed: true, temporary: true })
  root.querySelector('.call__leave')?.focus()
}

let renderQueued = false
export function scheduleRender() {
  if (renderQueued) return
  renderQueued = true
  setTimeout(() => {
    renderQueued = false
    render()
  }, 16)
}

export function leave({ quiet = false, tell = true, toChat = tell } = {}) {
  const id = roomId
  const callId = callIds.get(id)
  if (callId) leftAt.set(id, { callId, moment: callMoment() })
  const prepare = tell || !quiet
  // each step on its own, so one that throws never leaves the mic on in a call you can't leave
  const step = (fn) => attempt(fn)
  removing.clear()
  step(() => follow.reset())
  step(closeCanvas)
  step(closeNotes)
  step(() => closeReactions?.())
  step(closeMark)
  step(closeMarksNote)
  if (callId) step(() => found.stop(callId))
  step(() => captions.reset())
  step(() => messages.hidden())
  step(() => askPast.reset())
  step(stopRecording)
  recorders.clear()
  forgetStudioAsks()
  step(stopMic)
  step(() => stopCamera({ tell: false }))
  step(() => stopScreen({ tell: false }))
  step(resetInk)
  step(endStudio) // after the camera, which it would otherwise open again at the call's size
  step(() => deck.close())
  endGuests()
  resetStageView()
  resetView()
  step(endFullScreen)
  step(endRingback)
  clearInterval(ticker)
  step(closePlayer)
  step(closePlayers)
  levels.clear()
  present.clear()
  insights = null
  step(stopConnections)
  roomId = null
  step(keepAwake)
  step(closeFloat)
  step(() => setAudioOnly(false))
  step(() => ai.resetStrain())
  step(() => dropRound(id))
  step(() => dropPolls(id))
  step(() => dropQuestions(id))
  resetPolls()
  step(() => dropBreakout(id))
  barDrawn = null
  step(() => events.emit('call-state', null))
  step(() => setShown('call', null))
  if (tell) bus.send('leave-call', { roomId: id })
  if (!quiet) step(() => chime('leave'))
  if (prepare && callId && !secureOf(id)) step(() => afterCall.ended(id, callId))
  if (router.currentPane() === 'call') {
    events.emit('sidebar', { restore: true })
    router.setPane('chat')
    if (toChat) events.emit('open-room', { roomId: id })
  }
  step(renderDock)
}

function tick() {
  attempt(() => {
    const text = clock(Date.now() - callStart())
    for (const element of document.querySelectorAll('.call__time, .call-dock__time')) {
      element.textContent = text
    }
  })
  if (panelTab === 'agenda') attempt(() => tickAgenda(panels.insights, callIds.get(roomId)))
  attempt(() => tickRound(roomId))
  attempt(() => feedFound())
  attempt(drawFloat)
  attempt(() => tickBreakout(roomId))
  attempt(() => {
    if (canvasSign() !== canvasSaid) paintShelf()
  })
  attempt(() => {
    for (const id of zoomable()) {
      const level = root.querySelector(`[data-tile="${window.CSS.escape(id)}"] .call__zoom-level`)
      if (level?.textContent === '—') applyZoom(id)
    }
  })
  attempt(() => {
    if (barDrawn !== null && barDrawn !== barState(roomId)) scheduleRender()
  })
  attempt(() => {
    const speaking = speakingIds()
    const now = performance.now()
    if (stagePages.due(speaking, now) || stripPages.due(speaking, now)) scheduleRender()
  })
  attempt(() => {
    if (!roomId || secureOf(roomId)) return
    bus.send('call-frames', {
      roomId,
      camera: video ? video.take() : null,
      screen: screenOut ? screenOut.take() : null,
      backdrop: backdropStats(),
      hidden: document.hidden,
      minimized: sight.isAway()
    })
  })
}

export function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

export function ordinal(n) {
  if (['pt-BR', 'es', 'it'].includes(lang)) return n + 'º'
  if (lang !== 'en') return String(n)
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'
  return n + suffix
}

export function render() {
  attempt(draw)
  attempt(drawFloat)
  attempt(keepAwake)
  attempt(() => {
    const kind = document.querySelector('#call-dock .call-dock__kind')
    const text = callKind() + ' · '
    if (kind && kind.textContent !== text) kind.textContent = text
  })
}

let awake = false
function keepAwake() {
  const video = !!camera || !!screenStream || people().some((one) => one.video || one.screen)
  const now = roomId !== null && !audioOnly() && video
  if (now === awake) return
  awake = now
  window.bridge.callAwake?.(now)
}

function callKind() {
  if (isHuddle(people())) return t('Huddle')
  if (audioOnly()) return t('Audio only')
  return people().some((person) => person.video) ? t('Video call') : t('Voice call')
}

function draw() {
  if (!roomId || lobby) return
  const room = rooms.get(roomId)
  const list = tiles()
  unpinGone(list)
  layoutStage(list)

  const header = el('header', 'call__header')
  const pill = el('span', 'chip chip--ok call__pill')
  pill.append(el('i', 'chip__dot'), document.createTextNode(callKind()))
  const title = el('div', 'call__title')
  const sub = el('span', 'call__sub')
  const unlinked = unlinkedIn(roomId)
  sub.append(
    el('span', 'call__time mono', clock(Date.now() - callStart())),
    document.createTextNode(
      ' · ' +
        headcount(calls.get(roomId), unlinked) +
        ' · ' +
        (secureOf(roomId) ? secureLabel(secureOf(roomId)) : routeLabel(calls.get(roomId), unlinked))
    )
  )
  title.append(el('span', 'call__room', room?.name || t('Room')), sub)
  const meeting = meetingOfCall(callIds.get(roomId))
  if (meeting && meeting.title !== room?.name) {
    title.firstChild.append(el('span', 'call__meeting', ' · ' + meeting.title))
  }
  const open = panelOpen()
  const shownTabs = visibleTabs()
  const toggle = panelToggle(shownTabs)
  const bar = attempt(() => breakoutBar(roomId, { onGroups: () => showTab('agenda') }), null)
  const focused = shelfFocus()
  const shelfBox = attempt(shelfView, null)
  const recording = recordingBanner()
  const banner = recording ? el('span', 'chip chip--danger call__recording') : null
  if (banner) {
    banner.title = recording
    banner.append(el('i', 'chip__dot'), el('span', '', recording))
  }
  header.append(
    pill,
    title,
    ...(banner ? [banner] : []),
    ...(bar ? [bar] : []),
    ...(shelfBox ? [shelfBox] : []),
    toggle
  )

  const stage = drawStage(list)
  const body = el('div', 'call__body')
  const scene = el('div', 'call__scene')
  scene.append(stage, captions.element, follow.element)
  const note = attempt(studioNote, null) || attempt(backdropNote, null) || attempt(poorNote, null)
  if (note) scene.append(note)
  const line = attempt(() => breakoutLine(roomId, { who: (key) => who(roomId, key) }), null)
  if (line) {
    scene.append(line)
    scene.classList.add('has-line')
  }
  barDrawn = bar || line ? barState(roomId) : null
  body.append(scene)
  const panel = panelView(open && !layout.expanded, shownTabs)
  if (panel) body.append(panel)
  showLevel(mic ? level : 0)

  root.replaceChildren(header, body, controlsBar(), floats.element)
  attempt(restorePanelScroll)
  for (const id of zoomable()) attempt(() => applyZoom(id))
  if (!secureOf(roomId)) attempt(markHint)
  attempt(placeMarksNote)
  for (const [key, value] of levels) showLevelOf(key, value)
  paintDots()
  syncFollow()
  headerWatch.disconnect()
  headerWatch.observe(header)
  attempt(fitShelf)
  if (focused) refocusShelf(focused)
  attempt(syncView)
}

export function renderDock() {
  const full = document.getElementById('call-dock')
  const rail = document.getElementById('call-dock-rail')
  if (!full || !rail) return
  const visible = !!roomId && router.currentPane() !== 'call'
  full.hidden = !visible
  rail.hidden = !visible
  if (!visible) {
    full.replaceChildren()
    rail.replaceChildren()
    return
  }
  const name = rooms.get(roomId)?.name || t('Room')

  const back = el('button', 'call-dock__back')
  back.type = 'button'
  back.setAttribute('aria-label', t('Back to the call in {room}', { room: name }))
  const text = el('span', 'call-dock__text')
  const label = el('span', 'call-dock__label')
  label.append(
    el('i', 'call__dot'),
    el('span', 'call-dock__kind', callKind() + ' · '),
    el('span', 'call-dock__time mono', clock(Date.now() - callStart()))
  )
  text.append(label, el('span', 'call-dock__room', name))
  back.append(text)
  back.addEventListener('click', () => show())

  const hang = el('button', 'btn btn--icon btn--round btn--sm btn--hangup call-dock__hang')
  hang.type = 'button'
  hang.setAttribute('aria-label', t('Leave call'))
  hang.title = t('Leave call')
  hang.append(icon('phoneOff'))
  hang.addEventListener('click', () => hangUp(hang))

  full.replaceChildren(back, micButton('btn btn--icon btn--round btn--sm call-dock__mic'), hang)

  const phone = el('button', 'btn btn--icon btn--join rail-call')
  phone.type = 'button'
  phone.setAttribute('aria-label', t('Back to the call in {room}', { room: name }))
  phone.title = t('Back to the call')
  phone.append(icon('phone'))
  phone.addEventListener('click', () => show())
  rail.replaceChildren(phone)
}
