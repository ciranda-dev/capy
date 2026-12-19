// The live transcript: it follows the newest line only while you are at its bottom, and the
// others' new lines become captions
import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { icon } from '../../ui/icons.js'
import { clock } from './insights.js'
import * as found from '../../found.js'
import { renderFound } from './found-tab.js'
import * as ai from '../../ai.js'
import { attempt, safely } from '../../safe.js'
import * as follower from '../../ui/follow-scroll.js'
import { t } from '../../i18n.js'
import { captions, roomId, follow, root, el } from '../call.js'
import { callBegan, callStart, hearsNow, callIds, feedFound, foundContext, who } from './people.js'
import { panelTab, renderPanel, panelOpen, panelContext } from './side-panel.js'

const CAPTION_FRESH = 20000 // ms: a line older than this when it lands is no caption
export let live = { callId: null, segments: [], marks: [] } // the transcript of your call so far, and its marked moments
export const captioned = new Set() // 'key:startMs' of the lines captions were made of
// where the side panel was scrolled to, kept across the call's redraws, and the transcript's reader
let panelScroll = { tab: null, top: 0 }
const liveRead = { callId: null, bottom: true, lines: 0, unseen: 0 }
const LIVE_LINES = 2000 // lines of the live transcript drawn at most (a long call's are in its notes)

// Only fresh lines: a whole transcript read on joining isn't captions
function captionOthers(id) {
  const began = callBegan.get(id) ?? callStart()
  const now = Date.now()
  for (const segment of live.segments) {
    const mark = segment.key + ':' + segment.startMs
    if (captioned.has(mark) || !segment.text) continue
    captioned.add(mark)
    if (!hearsNow(id, segment.key)) continue
    if (now - (began + segment.endMs) > CAPTION_FRESH) continue
    captions.add({ key: segment.key, id: segment.startMs, text: segment.text, lang: segment.lang })
  }
}

export function mountTranscript() {
  // Everyone's segments replicate: read the transcript again when the room's call list has more
  bus.on('calls', ({ roomId: id, calls: list }) => {
    if (id !== roomId) return
    const call = (list || []).find((item) => item.id === callIds.get(id))
    if (call && call.segments !== live.segments.length) {
      bus.send('get-notes', { roomId: id, callId: call.id })
    }
  })
  bus.on('notes', ({ roomId: id, callId, segments, marks }) => {
    if (id !== roomId || callId !== callIds.get(id)) return
    live = { callId, segments: segments || [], marks: marks || [] }
    captionOthers(id)
    feedFound()
    follow.transcriptChanged()
    if (panelTab === 'transcript' && follow.mode() !== 'sofar') renderPanel()
  })
}

export function mountFollow() {
  // Follow, from the tab's head or from Settings, at once
  settings.onChange('autoScroll', () => {
    if (!roomId || panelTab !== 'transcript') return
    if (following()) liveRead.unseen = 0
    renderPanel()
    if (following() && liveRead.bottom) toNewest()
  })
}

export function resetLive() {
  live = { callId: null, segments: [], marks: [] }
}

// Another tab starts at its top; the transcript at its newest line
export function scrollFor(id) {
  panelScroll = { tab: id, top: 0 }
  if (id === 'transcript') Object.assign(liveRead, { bottom: true, unseen: 0 })
}

function following() {
  return settings.get('autoScroll') !== false
}

function boxOf(scroller) {
  return { top: scroller.scrollTop, height: scroller.scrollHeight, client: scroller.clientHeight }
}

function liveShown() {
  return panelOpen() && panelTab === 'transcript' && follow.mode() === 'transcript'
}

export function onPanelScroll(panel) {
  if (!panel.isConnected) return
  panelScroll = { tab: panelTab, top: panel.scrollTop }
  if (!liveShown()) return
  liveRead.bottom = follower.atBottom(boxOf(panel))
  liveRead.unseen = follower.onScroll(liveRead)
  paintJump()
}

export function restorePanelScroll() {
  const panel = root.querySelector('.call-ins')
  if (!panel) return
  if (liveShown() && following() && liveRead.bottom) panel.scrollTop = panel.scrollHeight
  else if (panelScroll.tab === panelTab) panel.scrollTop = panelScroll.top
  paintJump()
}

function toNewest() {
  const panel = root.querySelector('.call-ins')
  if (!panel) return
  panel.scrollTop = panel.scrollHeight
  liveRead.bottom = true
  liveRead.unseen = 0
  paintJump()
}

function firstSeen(panel) {
  const top = panel.getBoundingClientRect().top
  for (const line of panel.querySelectorAll('.call-live__line')) {
    const box = line.getBoundingClientRect()
    if (box.bottom > top) return { id: line.dataset.line, offset: box.top - top }
  }
  return null
}

function keepSeen(panel, seen) {
  if (!seen) return
  const line = panel.querySelector(`.call-live__line[data-line="${window.CSS.escape(seen.id)}"]`)
  if (!line) return
  const now = line.getBoundingClientRect().top - panel.getBoundingClientRect().top
  panel.scrollTop += now - seen.offset
}

// The chip's slot is always there, a line of no height, so nothing moves when it shows
function paintJump() {
  const button = root?.querySelector('.call-live__jump-btn')
  if (!button) return
  const chip = follower.chipOf({
    on: following(),
    bottom: liveRead.bottom,
    unseen: liveRead.unseen
  })
  button.hidden = !chip
  if (!chip) return
  const count = chip.count
  const lines = count === 1 ? t('1 new line') : count > 1 ? t('{count} new lines', { count }) : ''
  const label =
    chip.kind === 'jump' ? [lines, t('Jump to newest')].filter(Boolean).join(' · ') : lines
  if (button.textContent !== label) button.textContent = label
}

// The same switch as Settings', lit while on
function followToggle() {
  const on = following()
  const button = el('button', 'chip chip--btn call-live__follow')
  button.type = 'button'
  button.setAttribute('aria-pressed', String(on))
  button.title = on
    ? t('The transcript follows the newest line while you are at the bottom')
    : t('The transcript never scrolls by itself')
  button.append(icon('arrowDown'), document.createTextNode(t('Follow')))
  button.addEventListener(
    'click',
    safely(() => settings.set('autoScroll', !following()))
  )
  return button
}

export function renderTranscript(content) {
  const on = settings.get('transcribe') !== false
  const head = el('header', 'call-ins__head')
  head.append(
    el('h2', 'call-ins__title', t('Transcript')),
    el(
      'span',
      'call-ins__since',
      ai.noModel('asr')
        ? t('Download a model in Settings → Notes & AI')
        : on
          ? t('your voice, transcribed on this computer')
          : t('yours is off: Settings → Notes & AI')
    )
  )
  const lit = found.waiting(callIds.get(roomId), foundContext()) > 0
  head.append(
    follow.modeSwitch(
      () => {
        Object.assign(liveRead, { bottom: true, unseen: 0 })
        renderPanel()
        restorePanelScroll()
      },
      { lit }
    )
  )
  if (follow.mode() === 'found') {
    renderFound(content, head, panelContext(), foundContext())
    return
  }
  if (follow.mode() === 'sofar') {
    follow.renderSoFar(content, head)
    return
  }
  head.classList.add('call-live__head')
  head.append(followToggle())
  const spoken = live.segments.filter((segment) => segment?.text)
  if (liveRead.callId !== live.callId) {
    Object.assign(liveRead, { callId: live.callId, bottom: true, lines: 0, unseen: 0 })
  }
  if (spoken.length === 0) {
    content.replaceChildren(
      head,
      el(
        'p',
        'call-ins__empty',
        t(
          'What people say shows up here a moment after they say it, for everyone who has transcription on.'
        )
      )
    )
    return
  }
  const scroller = content.closest('.call-ins')
  const shown = !!scroller?.isConnected
  const before = shown ? follower.atBottom(boxOf(scroller)) : liveRead.bottom
  const seen = shown && !before ? attempt(() => firstSeen(scroller), null) : null
  const step = follower.onLines({
    on: following(),
    bottom: before,
    added: spoken.length - liveRead.lines,
    unseen: liveRead.unseen
  })
  liveRead.lines = spoken.length
  liveRead.unseen = step.unseen
  const list = el('ol', 'call-live')
  for (const segment of spoken.slice(-LIVE_LINES)) {
    // A line from a peer that can't be drawn is left out; the others still show
    const line = attempt(() => {
      const person = who(roomId, segment.key)
      const item = el('li', 'call-live__line')
      item.dataset.line = segment.key + ':' + segment.startMs
      item.append(
        el(
          'span',
          'call-live__who',
          (person.me
            ? t('{name} (you)', { name: person.name || '#' + person.tag })
            : person.name || '#' + person.tag) +
            ' · ' +
            clock(segment.startMs)
        ),
        el('span', 'call-live__text', String(segment.text))
      )
      return item
    }, null)
    if (line) list.append(line)
  }
  const slot = el('div', 'call-live__jump')
  const jump = el('button', 'chip chip--btn chip--accent call-live__jump-btn')
  jump.type = 'button'
  jump.hidden = true
  jump.addEventListener('click', safely(toNewest))
  slot.append(jump)
  content.replaceChildren(head, list, slot)
  if (shown) {
    // following: the newest line in view; else the line the reader was on stays where it was
    if (step.follow) scroller.scrollTop = scroller.scrollHeight
    else attempt(() => keepSeen(scroller, seen))
    liveRead.bottom = follower.atBottom(boxOf(scroller))
    panelScroll = { tab: panelTab, top: scroller.scrollTop }
  } else if (step.follow) liveRead.bottom = true
  paintJump()
}
