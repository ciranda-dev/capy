// Chat: the sidebar of rooms and the open room, or a short welcome with no room yet. This file
// wires the worker's frames and the menu bar's commands to the parts in ./chat/.
import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import * as settings from '../settings.js'
import * as privacy from '../privacy.js'
import { t, onLanguage, keepTexts } from '../i18n.js'
import { getMe } from '../me.js'
import { toast } from '../ui/toast.js'
// still loaded here, so every module loads in the order it did
import '../ui/icons.js'
import '../ui/avatar.js'
import { h } from './chat/dom.js'
import { chat, rooms, setLastRead } from './chat/state.js'
// still loaded here, so every module loads in the order it did
import './chat/secure.js'
import { renderSidebar, focusSearch, setCollapsed, restoreCollapsed } from './chat/sidebar.js'
// still loaded here, so every module loads in the order it did
import './chat/header.js'
import './chat/pins.js'
import './chat/members.js'
import './chat/tasks.js'
import { showCallDecisions } from './chat/decisions.js'
// still loaded here, so every module loads in the order it did
import './chat/filespanel.js'
import './chat/filespage.js'
import './chat/reports.js'
import './chat/insights.js'
import './chat/ask.js'
import './chat/thread.js'
import * as messages from './chat/messages.js'
// still loaded here, so every module loads in the order it did
import './chat/composer.js'
import { openInviteLink } from './chat/newroom.js'
import { publishState } from './chat/alerts.js'
// still loaded here, so every module loads in the order it did
import './chat/clips.js'
import './chat/voice.js'
import './chat/files.js'
import './chat/flooding.js'
import './chat/invitecard.js'
import { listOf } from '../safe.js'
import { Modal, modalHead, modalActions } from './chat/modal.js'
import { isDeviceLink } from '../invite.js'
// still loaded here, so every module loads in the order it did
import './call/limit.js'
import './call/asks.js'
import '../ballots.js'
import './chat/translate.js'
import {
  mountPane,
  relabel,
  openRoom,
  newRoom,
  togglePanel,
  openThread,
  copyInviteWithToast,
  renderNote,
  paneUi,
  panelOpen
} from './chat/pane.js'
import { wireWorker } from './chat/worker-frames.js'

const bridge = window.bridge

export function mount({ sidebar, pane }) {
  mountPane(pane, sidebar)
  wireWorker()
  wireEvents()
  // A new language, in place: what people wrote (their names, their rooms' names, their tasks) is
  // never taken for the app's words, and the chat is drawn again from its state
  keepTexts(() => peopleTexts())
  onLanguage(() => relabel())
  document.addEventListener('keydown', (event) => {
    if (router.currentView() !== 'main' || !(event.metaKey || event.ctrlKey)) return
    const key = event.key.toLowerCase()
    if (key === 'k') {
      event.preventDefault()
      focusSearch()
    }
    // ⌘N comes from the app menu when the main process has one
    if (key === 'n' && !bridge.onAppCommand) {
      event.preventDefault()
      newRoom()
    }
  })
}

// What people wrote that the chat shows: never translated, even when it reads as the app's words
function peopleTexts() {
  const out = []
  const me = getMe()
  if (typeof me?.name === 'string') out.push(me.name)
  for (const room of rooms.values()) {
    if (typeof room?.name === 'string') out.push(room.name)
    if (room?.members instanceof Map) {
      for (const member of room.members.values()) {
        if (typeof member?.name === 'string') out.push(member.name)
      }
    }
    for (const task of listOf(room?.tasks)) if (typeof task?.text === 'string') out.push(task.text)
  }
  return out
}

// The capy:// link the system opened Capy with (electron/link.js), once the chats show and the
// first run's tour, which starts a moment after them, is over: the Join dialog with its invite
async function takeInviteLink() {
  if (!bridge?.takeInviteLink || router.currentView() !== 'main') return
  await new Promise((resolve) => setTimeout(resolve, 600))
  if (!settings.get('tourDone') || document.querySelector('.tour')) {
    await new Promise((resolve) => {
      const off = events.on('tour-ended', () => {
        off()
        resolve()
      })
    })
  }
  if (router.currentView() !== 'main') return
  const link = await bridge.takeInviteLink().catch(() => null)
  if (typeof link !== 'string' || !link) return
  // a device link adds a device to an account: this computer is signed in already, so it does
  // nothing here (and never fills the Join dialog: it holds no room's invite)
  if (isDeviceLink(link)) signedInAlready()
  else openInviteLink(link)
}

// "This computer is already signed in.": what a capy://device link opened here says, and nothing
// more happens
function signedInAlready() {
  const modal = new Modal({ label: t('This computer is already signed in.') })
  const ok = h('button', { type: 'button', class: 'btn btn--primary' }, t('OK'))
  ok.addEventListener('click', () => modal.close())
  modal.open(
    modalHead(
      t('This computer is already signed in.'),
      t(
        'This link adds a device to an account. To add this computer to another account, log out first; to add a device to this one, open Settings → Devices → Add a device.'
      )
    ),
    modalActions(ok)
  )
}

// Commands from the menu bar and notifications, and the call screen's sidebar requests
function wireEvents() {
  // the open secure room's line under the composer counts its last hour down
  events.on('secure-clock', () => {
    if (chat.current?.secure && paneUi) renderNote(chat.current)
  })
  // a capy:// link waits in main until the chats show (so one that came before sign-in waits for
  // it), then fills the Join dialog
  events.on('invite-link', () => takeInviteLink())
  router.onView((name) => {
    if (name === 'main') takeInviteLink()
  })
  takeInviteLink()
  events.on('open-room', ({ roomId }) => openRoom(rooms.get(roomId)))
  // a message of a room, from elsewhere (Upcoming's proposals waiting for a time)
  events.on('show-message', ({ roomId, id }) => {
    const room = rooms.get(roomId)
    if (!room || room.name === null) return
    openRoom(room)
    if (typeof id === 'string') messages.jumpTo(id)
  })
  events.on('new-room', () => newRoom())
  events.on('open-thread', ({ roomId, id }) => openThread(rooms.get(roomId), id))
  // a call's card opens the room's Decisions or Tasks, the Decisions on that call
  events.on('open-panel', ({ roomId, panel, callId } = {}) => {
    const room = rooms.get(roomId)
    if (!room || room.secure || !['decisions', 'tasks'].includes(panel)) return
    if (chat.current !== room) openRoom(room)
    if (panelOpen !== panel) togglePanel(panel)
    if (panel === 'decisions' && callId) showCallDecisions(callId)
  })
  events.on('copy-invite', () => {
    if (chat.current) copyInviteWithToast(chat.current)
    else toast(t('Open a room to copy its invite'))
  })
  events.on('reply', ({ roomId, text }) => {
    if (rooms.has(roomId) && typeof text === 'string' && text.trim()) {
      bus.send('add-message', { roomId, text: text.trim() })
    }
  })
  events.on('mark-read', ({ roomId }) => {
    const room = rooms.get(roomId)
    const newest = room?.history[room.history.length - 1]
    if (!newest) return
    if (setLastRead(room, newest.id)) bus.send('read', { roomId, until: newest.id })
    renderSidebar()
    publishState()
  })
  events.on('toggle-dnd', ({ value }) => {
    settings.set('dnd', typeof value === 'boolean' ? value : !settings.get('dnd'))
  })
  // the privacy screen, from the menu bar or the popover: the same eye
  events.on('toggle-privacy', () => privacy.toggle())
  events.on('sidebar', (request = {}) => {
    if (request.restore) restoreCollapsed()
    else if (typeof request.collapsed === 'boolean') {
      setCollapsed(request.collapsed, { persist: !request.temporary })
    }
  })
  for (const key of ['dnd', 'mutedRooms', 'notifications']) {
    settings.onChange(key, () => publishState())
  }
  // the menu bar's popover shows the eye: it says so when the screen goes on or off
  privacy.onChange(() => {
    publishState()
    if (chat.current) renderNote(chat.current)
  })
  settings.onChange('readReceipts', () => {
    if (chat.current) messages.render('keep')
  })
}
