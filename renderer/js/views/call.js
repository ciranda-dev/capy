// Calls: the lobby first (call/lobby.js), then the call's screen and the dock that keeps it while
// the pane shows something else. The parts live in ./call/; this file joins and leaves a call,
// wires the worker's messages to them and draws the call.
// The bare imports keep the order the call's modules load in
import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import * as settings from '../settings.js'
import * as sight from '../sight.js'
import { onMe } from '../me.js'
import { icon } from '../ui/icons.js'
import { toast } from '../ui/toast.js'
import { closeMenu } from './chat/popups.js'
import '../media/voice.js'
import '../media/camera.js'
import './call/screen.js'
import { createDeck } from './call/deck.js'
import '../ui/backdrop.js'
import { chime } from '../media/tones.js'
import { callChanged, resetRing } from './call/ring.js'
import { unlinkedIn, headcount, routeLabel } from './call/limit.js'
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
import { attempt, safely, textOf } from '../safe.js'
import * as afterCall from '../after-call.js'
import { t, lang, onLanguage } from '../i18n.js'
import { resetAsks } from './call/asks.js'
import { mountRecording, stopRecording, onRule } from './call/record.js'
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
  mountVideo
} from './call/camera.js'
import { closeCanvas, closeNotes } from './call/canvas-notes.js'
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
import { closeReactions, recorders, recordingBanner, controlsBar, hangUp } from './call/controls.js'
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

// what the worker answers a join of the call you were taken out of, while it goes on
const TAKEN_OUT = 'You were taken out of this call. You can join the next one'
// what it answers a join before an owner or an admin let you in, while Ask to join is on
const ASK_FIRST = 'Ask to join first: an owner or admin lets you into this call'
export let root = null
export let roomId = null // the call you're in
export let joinedAt = 0
export let insights = null // the worker's latest numbers for your call
let ticker = null // the timers in the header and the dock
// `call__control` stays a hook
export const BAR_BUTTON = 'btn btn--icon btn--round btn--xl btn--stage call__control'
// one dark fill over a picture in both themes
export const TILE_BUTTON = 'btn btn--sm btn--icon btn--stage'
export const floats = createFloats() // where reactions float, over the whole call
export const deck = createDeck({
  roomId: () => roomId,
  who: (key) => who(roomId, key),
  changed: () => presentDeck(),
  moved: () => guestsMoved() // a folded presentation's page, in its chip
})
export const captions = createCaptions({ who: (key) => who(roomId, key) })
export const messages = messagesTab({ onChange: () => paintDots() })
export const askPast = askTab() // ask the room's earlier calls, from the call
// the AI that follows the call, on this computer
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
const leftAt = new Map() // room id -> { callId, moment }: when you left the call you were in
let barDrawn = null // what the break's bar over the stage showed when last drawn

export function mount(element) {
  root = element
  root.classList.add('call')
  mountCamera()
  mountGuests()
  mountRecording({ onChange: () => roomId && render() })
  onRule((id) => id === roomId && render())
  // a new language, in place: the call and its media go on, drawn again in it
  onLanguage(() => {
    attempt(render)
    attempt(renderPanel)
    attempt(renderDock)
  })
  mountJoin()
  mountPanel()
  mountPeople()
  // a join refused: a secure room alone, a call you were taken out of, or not let in yet
  bus.on('error', ({ request, roomId: id, message }) => {
    if (request === 'call-control') removing.clear() // refused: nobody is taken out
    // the worker refused your ask: the lobby goes back to the start and says why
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
  // a presented PDF: its state, a page somebody wants of yours and a page that came
  for (const type of ['deck', 'deck-want', 'deck-page']) {
    bus.on(
      type,
      safely((m) => deck.handle(type, m))
    )
  }

  // A secure room was erased, or you left a room: its lobby and its call go, the worker left it
  for (const type of ['room-erased', 'room-left']) {
    bus.on(type, ({ roomId: id }) => {
      if (lobby?.roomId === id) closeLobby()
      if (id === roomId) leave({ quiet: true, tell: false, toChat: false })
    })
  }

  // the worker has left a call ended for everyone already
  bus.on('call-ended', ({ roomId: id, by }) => {
    if (id !== roomId) return
    leave({ tell: false, toChat: true })
    const owner = who(id, by)
    toast(t('{name} ended the call for everyone', { name: owner.name || '#' + owner.tag }))
  })

  mountTranscript()
  // after the handlers above, so it reads who is in each call once they have kept it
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
  // the worker obeyed only the room's owner, and has already lowered the hand or left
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
  // The call filled up just before you joined it: the worker left it already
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
  mountVideo()
  // From the room's call buttons and the dock; from a meeting, the call is that occurrence
  events.on('open-call', ({ roomId: id, camera: withCamera, meeting = null }) =>
    prepare(id, { camera: withCamera, meeting })
  )
  onBreakout((id) => {
    if (id === roomId) scheduleRender()
  })
  watchPanel()
  events.on('show-call', () => {
    if (roomId) show()
  })
  // "Mark a decision" from the room's Decisions panel: the call, and the mark's box
  events.on('call-mark', ({ roomId: id, kind } = {}) => {
    if (!roomId || id !== roomId || secureOf(roomId) || !MARK_KEYS[kind]) return
    show()
    root.querySelector('.call__mark--' + kind)?.click()
  })
  events.on('leave-call', () => {
    if (roomId) leave()
  })
  // Another pane takes the window: the call goes on, but the lobby closes as Cancel does
  router.onPane((name) => {
    // full screen is the call's: another pane comes back in the window
    if (name !== 'call' && stageView.expanded) attempt(endFullScreen)
    const left = name !== 'call' && lobby !== null
    if (left) closeLobby()
    if (name !== 'call' && (roomId || left)) events.emit('sidebar', { restore: true })
    renderDock()
  })
  // Settings or onboarding taking the window closes the lobby too; coming back shows the chat
  router.onView((name) => {
    if (name === 'main' || !lobby) return
    closeLobby()
    if (roomId) return show() // back to the call you're in, as Cancel does
    router.setPane('chat')
    events.emit('sidebar', { restore: true })
  })
  // Quitting or logging out: the mic stops sending at once, nothing of the call over the goodbye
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
    if (roomId) leave({ quiet: true, tell: false }) // logged out: the worker closed the rooms
    calls.clear()
    devices.clear()
    resetRing()
    resetAsks()
  })
}

// Join a room's call with what the lobby opened: { mic, camera }. One call at a time
export function open(id, { mic: openMic = null, camera: openCam = null } = {}, meeting = null) {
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
  startWaiting(id)
  resetWarnings()
  // this window holds Ask to join: the worker lets it join only once let in, while that is on
  bus.send(
    'join-call',
    meeting
      ? {
          roomId: id,
          askToJoin: true,
          meeting: { meetingId: meeting.meetingId, occurrence: meeting.occurrence }
        }
      : { roomId: id, askToJoin: true }
  )
  if (meeting) pickTab('agenda')
  if (!secureOf(id)) bus.send('get-recording-rule', { roomId: id })
  bus.send('call-load', ai.busy()) // the call's diagnostics start with the AI's work now
  ai.resetStrain()
  callChanged(id, calls.get(id) || [], { here: true })
  startPlayer(id)
  startPlayers(id)
  // Someone already sharing when you join: their screen is what you see first
  syncGuests()
  if (waiting) startRingback()
  ticker = setInterval(tick, 1000)
  resetLive()
  // "Catch me up" looks at what you missed, from the start or from when you left
  const before = leftAt.get(id)
  const catching = follow.begin({
    joinedMs: callMoment(),
    fromMs: before && before.callId === callIds.get(id) ? before.moment : 0
  })
  // …and the transcript so far is asked for at once, not left to the next change in the room
  if (catching && callIds.get(id)) bus.send('get-notes', { roomId: id, callId: callIds.get(id) })
  messages.start(id)
  captioned.clear()
  captions.reset()
  captions.setOn(settings.get('captions') === true)
  // Whisper ready before the first thing you say (it downloads once, 82 MB)
  if (settings.get('transcribe') !== false && !secureOf(id)) ai.load('asr').catch(() => {})
  if (openMic) adoptMic(openMic)
  if (openCam) startCamera(openCam)
  show()
}

// the video's bitrate follows your worst link, and the AI's jobs wait while the call struggles
export function followLoad(me) {
  if (!me) return
  const level = me.quality?.level ?? null
  ai.noteCall({ level, lag: me.lag ?? null })
  video?.noteLink(level)
  screenOut?.noteLink(level)
  video?.noteAudience(me.audience?.camera)
  screenOut?.noteAudience(me.audience?.screen)
}

// what the AI worker has waiting or running goes to the call's diagnostics
ai.onBusy((busy) => {
  if (roomId) bus.send('call-load', busy)
})

export function show() {
  closeLobby()
  render()
  router.setPane('call')
  // the bar's one-time line stays off the other panes
  if (roomId && !secureOf(roomId)) attempt(markHint)
  // The call screen has the narrow sidebar; leaving it gives back the one the user chose
  events.emit('sidebar', { collapsed: true, temporary: true })
  root.querySelector('.call__leave')?.focus()
}

// One draw for a burst of call events; a timer, since animation frames stop behind another window
let renderQueued = false
export function scheduleRender() {
  if (renderQueued) return
  renderQueued = true
  setTimeout(() => {
    renderQueued = false
    render()
  }, 16)
}

// quiet: no hang-up sound; tell: say so to the worker; toChat: back to the room's messages
export function leave({ quiet = false, tell = true, toChat = tell } = {}) {
  const id = roomId
  const callId = callIds.get(id)
  if (callId) leftAt.set(id, { callId, moment: callMoment() })
  const prepare = tell || !quiet
  // each step on its own, so one that throws never leaves the mic on in a call you can't leave
  const step = (fn) => attempt(fn)
  removing.clear() // out of the call, nobody's going is yours to say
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
  step(stopMic)
  step(() => stopCamera({ tell: false }))
  step(() => stopScreen({ tell: false }))
  step(() => deck.close())
  // what you folded and chose to look at is this call's, and goes with it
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
  step(() => ai.resetStrain())
  step(() => dropRound(id))
  step(() => dropPolls(id))
  resetPolls()
  step(() => dropBreakout(id))
  barDrawn = null
  step(() => events.emit('call-state', null))
  step(() => setShown('call', null))
  if (tell) bus.send('leave-call', { roomId: id })
  if (!quiet) step(() => chime('leave'))
  // your notes of it, made on this computer once the last segments land
  if (prepare && callId && !secureOf(id)) step(() => afterCall.ended(id, callId))
  if (router.currentPane() === 'call') {
    events.emit('sidebar', { restore: true })
    router.setPane('chat')
    if (toChat) events.emit('open-room', { roomId: id })
  }
  step(renderDock)
}

function tick() {
  // each part on its own: one that throws doesn't stop the others for the rest of the call
  attempt(() => {
    const text = clock(Date.now() - callStart())
    for (const element of document.querySelectorAll('.call__time, .call-dock__time')) {
      element.textContent = text
    }
  })
  if (panelTab === 'agenda') attempt(() => tickAgenda(panels.insights, callIds.get(roomId)))
  attempt(() => tickRound(roomId))
  attempt(() => feedFound()) // the AI looks again when there is enough new talk and time
  attempt(() => tickBreakout(roomId))
  // someone's minute on the canvas with no move ran out, or they left the call
  attempt(() => {
    if (canvasSign() !== canvasSaid) paintShelf()
  })
  // a zoom's level that couldn't be measured yet (no page or frame had come): again
  attempt(() => {
    for (const id of zoomable()) {
      const level = root.querySelector(`[data-tile="${window.CSS.escape(id)}"] .call__zoom-level`)
      if (level?.textContent === '—') applyZoom(id)
    }
  })
  // a line to every group went
  attempt(() => {
    if (barDrawn !== null && barDrawn !== barState(roomId)) scheduleRender()
  })
  // someone off the page has been talking long enough to come onto it
  attempt(() => {
    const speaking = speakingIds()
    const now = Date.now()
    if (stagePages.due(speaking, now) || stripPages.due(speaking, now)) scheduleRender()
  })
  // for the call's diagnostics: what your camera and share did, and whether the window was hidden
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
  if (lang === 'ar') return String(n) // Arabic counts without a suffix
  if (lang !== 'en') return n + 'º' // 1º, 2º: the English suffixes are English only
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'
  return n + suffix
}

export function render() {
  // something that throws while drawing is reported, and the next change draws again
  attempt(draw)
  // the dock says what the call is too
  attempt(() => {
    const kind = document.querySelector('#call-dock .call-dock__kind')
    const text = callKind() + ' · '
    if (kind && kind.textContent !== text) kind.textContent = text
  })
}

function callKind() {
  return people().some((person) => person.video) ? t('Video call') : t('Voice call')
}

function draw() {
  if (!roomId || lobby) return // the lobby has the pane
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
  // your group in a break and its time left, between the name and the panel's button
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
  // Captions sit over the stage, under the tiles' names
  const scene = el('div', 'call__scene')
  scene.append(stage, captions.element, follow.element)
  const note = attempt(backdropNote, null) || attempt(poorNote, null)
  if (note) scene.append(note)
  // the latest line to every group of a break, over the stage
  const line = attempt(() => breakoutLine(roomId, { who: (key) => who(roomId, key) }), null)
  if (line) {
    scene.append(line)
    scene.classList.add('has-line')
  }
  barDrawn = bar || line ? barState(roomId) : null
  body.append(scene)
  // full screen: the stage alone, the panel stays shut until it ends
  const panel = panelView(open && !layout.expanded, shownTabs)
  if (panel) body.append(panel)
  showLevel(mic ? level : 0)

  root.replaceChildren(header, body, controlsBar(), floats.element)
  attempt(restorePanelScroll)
  // the zooms, on the new tiles, once they have their size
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

// The call you're in while the pane shows something else: a bar in the sidebar, a phone in the rail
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
