import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import * as settings from '../settings.js'
import * as privacy from '../privacy.js'
import { t, onLanguage, keepTexts } from '../i18n.js'
import { getMe } from '../me.js'
import { toast } from '../ui/toast.js'
import '../ui/icons.js'
import '../ui/avatar.js'
import { h } from './chat/dom.js'
import { chat, rooms, setLastRead, whenRoom } from './chat/state.js'
import './chat/secure.js'
import { renderSidebar, focusSearch, setCollapsed, restoreCollapsed } from './chat/sidebar.js'
import './chat/header.js'
import './chat/pins.js'
import { renderMembers } from './chat/members.js'
import './chat/tasks.js'
import { showCallDecisions } from './chat/decisions.js'
import './chat/filespanel.js'
import './chat/filespage.js'
import './chat/reports.js'
import './chat/insights.js'
import './chat/ask.js'
import './chat/voice-texts.js'
import './chat/thread.js'
import * as messages from './chat/messages.js'
import './chat/composer.js'
import { openInviteLink } from './chat/newroom.js'
import { publishState } from './chat/alerts.js'
import './chat/clips.js'
import './chat/voice.js'
import './chat/files.js'
import './chat/flooding.js'
import './chat/invitecard.js'
import { listOf } from '../safe.js'
import { onGroups } from '../groups.js'
import { Modal, modalHead, modalActions } from './chat/modal.js'
import { isDeviceLink, isContactLink } from '../invite.js'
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
  keepTexts(() => peopleTexts())
  onLanguage(() => relabel())
  onGroups(() => {
    if (!chat.current) return
    if (panelOpen === 'members') renderMembers(chat.current)
    messages.render('keep')
  })
  document.addEventListener('keydown', (event) => {
    if (router.currentView() !== 'main' || !(event.metaKey || event.ctrlKey)) return
    const key = event.key.toLowerCase()
    if (key === 'k') {
      event.preventDefault()
      focusSearch()
    }
    if (key === 'n' && !bridge.onAppCommand) {
      event.preventDefault()
      newRoom()
    }
  })
}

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
  if (isDeviceLink(link)) signedInAlready()
  else if (isContactLink(link)) events.emit('add-contact', { link })
  else openInviteLink(link)
}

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

function wireEvents() {
  events.on('secure-clock', () => {
    if (chat.current?.secure && paneUi) renderNote(chat.current)
  })
  events.on('invite-link', () => takeInviteLink())
  router.onView((name) => {
    if (name === 'main') takeInviteLink()
  })
  takeInviteLink()
  events.on(
    'open-room',
    whenRoom(({ roomId }) => openRoom(rooms.get(roomId)))
  )
  events.on('show-message', ({ roomId, id }) => {
    const room = rooms.get(roomId)
    if (!room || room.name === null) return
    openRoom(room)
    if (typeof id === 'string') messages.jumpTo(id)
  })
  events.on('new-room', () => newRoom())
  events.on('open-thread', ({ roomId, id }) => openThread(rooms.get(roomId), id))
  events.on(
    'open-panel',
    whenRoom(({ roomId, panel, callId }) => {
      const room = rooms.get(roomId)
      if (room.secure || !['decisions', 'tasks'].includes(panel)) return
      if (chat.current !== room || router.currentPane() !== 'chat') openRoom(room)
      if (panelOpen !== panel) togglePanel(panel)
      if (panel === 'decisions' && callId) showCallDecisions(callId)
    })
  )
  events.on('copy-invite', () => {
    if (chat.current) copyInviteWithToast(chat.current)
    else toast(t('Open a room to copy its invite'))
  })
  events.on(
    'reply',
    whenRoom(({ roomId, text }) => {
      if (typeof text !== 'string' || !text.trim()) return
      bus.send('add-message', { roomId, text: text.trim() })
    })
  )
  events.on(
    'mark-read',
    whenRoom(
      ({ roomId, until }) => {
        const room = rooms.get(roomId)
        const id = typeof until === 'string' ? until : room.history.at(-1)?.id
        if (!id) return
        if (setLastRead(room, id)) bus.send('read', { roomId, until: id })
        renderSidebar()
        publishState()
      },
      { history: true }
    )
  )
  events.on('toggle-dnd', ({ value }) => {
    settings.set('dnd', typeof value === 'boolean' ? value : !settings.get('dnd'))
  })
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
  privacy.onChange(() => {
    publishState()
    if (chat.current) renderNote(chat.current)
  })
  settings.onChange('readReceipts', () => {
    if (chat.current) messages.render('keep')
  })
}
