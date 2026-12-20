import { getMe } from '../../me.js'
import { toast } from '../../ui/toast.js'
import { openCanvas } from './canvas/session.js'
import { meetingOfCall } from './agenda.js'
import { createNotes } from './shared-notes.js'
import { templateFor } from './note-model.js'
import { secureOf } from '../chat/secure.js'
import { safely } from '../../safe.js'
import { t } from '../../i18n.js'
import { root, el, roomId, render } from '../call.js'
import { canvasPeer, onCanvas, chipOf } from './chips.js'
import { canvasLeaderChanged, canvasLeader, fold, FOLD_MS, announce } from './guests.js'
import { who, calls, members, callIds, nameOf, callMoment } from './people.js'
import { startMine, closeMine } from './my-notes.js'
import { panelOpen, panelTab, paintDots, shutOverCanvas, showTab } from './side-panel.js'
import { icon } from '../../ui/icons.js'
import { live } from './transcript.js'

export let canvas = null
export let canvasOpen = false
export let canvasActivity = false
export let notes = null
export let notesActivity = false

export function startCanvas(id, callId) {
  if (canvas?.callId === callId || secureOf(id)) return
  closeCanvas()
  const me = getMe()
  const session = openCanvas({
    roomId: id,
    boardId: callId,
    me: { key: me?.key, name: me?.name, look: me?.look ?? 0 },
    who: (key) => who(id, key),
    people: () => (calls.get(id) || []).map((person) => person.key),
    members: () => [
      ...(me ? [{ key: me.key, name: me.name }] : []),
      ...(members.get(id) || []).filter((person) => person.key !== me?.key && !person.left)
    ],
    transcript: () =>
      live.callId === callId
        ? live.segments.map((segment) => ({
            name: who(id, segment.key)?.name || '',
            startMs: segment.startMs,
            text: segment.text
          }))
        : [],
    onActivity: () => {
      canvasActivity = true
      root.querySelector('.call__share')?.classList.add('has-activity')
    },
    onClose: () => toggleCanvas(false),
    onLeader: safely(() => canvasLeaderChanged()),
    onMinimize: safely(() => toggleCanvas(false)),
    onPeer: safely((key, here) => canvasPeer(key, here))
  })
  canvas = { ...session, callId }
}

export function startNotes(id, callId) {
  if (notes?.callId === callId || secureOf(id)) return startMine(id, callId, callMoment)
  closeNotes()
  const me = getMe()
  if (!me) return
  const view = createNotes({
    roomId: id,
    callId,
    me: me.key,
    who: (key) => who(id, key),
    people: () => members.get(id) || [],
    suggested: () => templateFor(meetingOfCall(callId)?.template),
    onActivity: () => {
      if (panelOpen() && panelTab === 'notes') return
      notesActivity = true
      paintDots()
    }
  })
  notes = { callId, view }
  startMine(id, callId, callMoment)
}

export function closeNotes() {
  closeMine()
  if (!notes) return
  notes.view.destroy()
  notes = null
  notesActivity = false
}

export function renderNotes(content) {
  notesActivity = false
  const head = el('header', 'call-ins__head')
  const yours = el('button', 'btn btn--sm btn--quiet call-ins__mine')
  yours.type = 'button'
  yours.title = t('Only you see these. They stay on this computer.')
  yours.append(icon('lock'), document.createTextNode(t('My notes')))
  yours.addEventListener(
    'click',
    safely(() => showTab('mynotes'))
  )
  head.append(
    el('h2', 'call-ins__title', meetingOfCall(callIds.get(roomId))?.title || t('Notes')),
    el('span', 'call-ins__since', t('written by everyone in the call, together')),
    yours
  )
  if (!notes) {
    content.replaceChildren(head, el('p', 'call-ins__empty', t('The call is still starting…')))
    return
  }
  notes.view.attach(content, head)
}

export function closeCanvas() {
  onCanvas.clear()
  if (!canvas) return
  canvas.close()
  canvas = null
  canvasOpen = false
  canvasActivity = false
}

export function toggleCanvas(open = !canvasOpen) {
  if (open && !canvas) {
    toast(t('The call is still starting. Try the canvas again in a moment.'))
    return
  }
  const from = !open ? root.querySelector('.call__canvas-main')?.getBoundingClientRect() : null
  canvasOpen = open
  canvasActivity = false
  shutOverCanvas()
  if (open) canvas.show()
  else canvas?.hide()
  render()
  if (open) return
  const leader = canvasLeader()
  const chip = leader ? chipOf('canvas') : null
  if (!chip) {
    root.querySelector('.call__share')?.focus()
    return
  }
  fold(from, chip.getBoundingClientRect(), FOLD_MS)
  chip.querySelector('.shelf-chip__show')?.focus()
  announce(
    t('Minimized. {name} is still presenting on the canvas; Open is in the header.', {
      name: nameOf(leader)
    })
  )
}
