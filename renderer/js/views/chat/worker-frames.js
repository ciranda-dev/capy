import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { onMe, getMe } from '../../me.js'
import { toast } from '../../ui/toast.js'
import { setPhoto } from '../../ui/avatar.js'
import {
  chat,
  rooms,
  roomFor,
  resetRooms,
  forgetIdentity,
  insertMessage,
  replaceMessage,
  lastReadOf,
  followAccount,
  migrateRoomPrefs,
  forgetRoom,
  listedRooms,
  roomOrder,
  seenHere,
  retryHeld
} from './state.js'
import { setSecureRooms, setShown, forgetSecure, erasedReason } from './secure.js'
import { renderSidebar } from './sidebar.js'
import { renderHeader } from './header.js'
import { renderPins } from './pins.js'
import { renderMembers } from './members.js'
import { renderTasks } from './tasks.js'
import { renderDecisions, decisionsChanged, forgetDecisions, resetDecisions } from './decisions.js'
import { renderFilesPanel, forgetFilesPanel, resetFilesPanel } from './filespanel.js'
import { renderFilesPage } from './filespage.js'
import { renderReports, forgetReports, primeReports, resetReports } from './reports.js'
import { showInsights, renderInsights, forgetInsights, resetInsights } from './insights.js'
import { renderThread } from './thread.js'
import * as messages from './messages.js'
import * as composer from './composer.js'
import { roomsAdded, failed, alreadyIn } from './newroom.js'
import { notify, publishState } from './alerts.js'
import { clipUpdate, resetClips } from './clips.js'
import { voiceUpdate, resetVoice } from './voice.js'
import { resetFiles } from './attachments.js'
import { renderFlooding, forgetFlooding } from './flooding.js'
import { listOf, textOf } from '../../safe.js'
import { unlinkedIn } from '../call/limit.js'
import { onAsks } from '../call/asks.js'
import { mountBallots, onBallots } from '../../ballots.js'
import { mountCalendars } from '../../calendars.js'
import { forgetTranslations } from './translate.js'
import {
  paneUi,
  panelOpen,
  openRoom,
  togglePanel,
  showState,
  renderNote,
  renderRemoved,
  firstUnread
} from './pane.js'

const bridge = window.bridge
const MUTED = 'You’re muted in this room'
const FILES_REQUESTS = [
  'add-room-files',
  'add-file-version',
  'add-room-folder',
  'rename-room-file',
  'move-room-file',
  'delete-room-file',
  'remove-room-file-here',
  'restore-file-version',
  'download-room-file',
  'save-room-file',
  'check-room-files',
  'set-room-files-keep'
]

function records(list) {
  return listOf(list).filter((item) => item !== null && typeof item === 'object')
}

function objectOf(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export function wireWorker() {
  mountBallots()
  mountCalendars()
  onBallots(({ roomId }) => {
    if (chat.current?.id === roomId && panelOpen === 'thread') renderThread(chat.current)
  })
  bus.on('rooms', ({ rooms: sent }) => {
    chat.listed = true
    const list = records(sent).filter((item) => typeof item.id === 'string')
    const added = list.filter((item) => roomFor(item.id).name === null)
    for (const item of list) {
      const room = roomFor(item.id)
      const renamed = room.name !== null && room.name !== item.name
      room.name = item.name
      room.invite = item.invite
      room.photo = item.photo ?? null
      room.askToJoin = item.askToJoin === true
      room.at = Number.isFinite(item.info?.at) ? item.info.at : 0
      room.joined = Number.isFinite(item.info?.joined) ? item.info.joined : null
      room.secure = item.secure || null
      room.dm = item.info?.direct === true
      const wasWaiting = room.direct?.waiting === true
      room.direct =
        typeof item.direct?.key === 'string'
          ? {
              key: item.direct.key,
              name: textOf(item.direct.name, 100) || item.name,
              waiting: item.direct.waiting === true
            }
          : null
      room.banned = item.banned === true
      room.chatMuted = item.muted === true
      const syncing = Boolean(item.syncing)
      const refused = Boolean(item.refused)
      const waiting = Boolean(item.waiting)
      const changed =
        room.syncing !== syncing ||
        room.refused !== refused ||
        room.waiting !== waiting ||
        wasWaiting !== (room.direct?.waiting === true)
      room.syncing = syncing
      room.refused = refused
      room.broken = item.broken === true
      room.waiting = waiting
      if (changed && room === chat.current) {
        composer.setRoom(room)
        messages.render('keep')
      } else if (renamed && room === chat.current) {
        composer.renamed()
        messages.render('keep')
      }
    }
    setSecureRooms(list)
    followAccount(list)
    migrateRoomPrefs()
    const landed = roomsAdded(added.map((item) => roomFor(item.id)))
    if (!landed && chat.autoOpen && list.length > 0) {
      const last = rooms.get(settings.get('lastRoom'))
      openRoom(last && last.name !== null ? last : roomFor(list[0].id))
    } else if (list.length === 0 && !chat.current && paneUi.pane.dataset.state !== 'erased') {
      showState('empty')
    }
    if (chat.current) {
      renderHeader(chat.current)
      renderRemoved(chat.current)
      renderThread(chat.current)
      if (chat.current.secure) renderNote(chat.current)
    }
    renderSidebar()
    publishState()
    retryHeld()
  })

  bus.on('older-joiner', ({ roomId }) => {
    const room = roomFor(roomId)
    toast(
      t(
        'Someone asked to join {room} with an older Capy, which can’t open a secure room of more than 8 people. Once they update Capy, the invite lets them in.',
        { room: room.name || t('your secure room') }
      )
    )
  })

  bus.on('room-erased', ({ roomId, reason }) => {
    bridge.clearNotifications?.(roomId)
    forgetSecure(roomId)
    const wasOpen = chat.current?.id === roomId
    forgetRoom(roomId)
    forgetInsights(roomId)
    forgetDecisions(roomId)
    forgetFilesPanel(roomId)
    forgetFlooding(roomId)
    if (wasOpen) {
      if (panelOpen === 'thread') togglePanel(null)
      chat.current = null
      messages.setRoom(null)
      composer.setRoom(null)
      renderPins(null)
      renderFlooding(null)
      paneUi.erasedText.textContent = erasedReason(reason)
      showState('erased')
      setShown('chat', null)
    }
    renderSidebar()
    publishState()
  })

  bus.on('secure-unreadable', () => {
    toast(t('A secure room this computer could no longer open was erased here'), {
      duration: 8000
    })
  })
  bus.on('room-existing', ({ roomId, rejoined }) => alreadyIn(roomFor(roomId), rejoined === true))

  bus.on('room-left', ({ roomId }) => {
    bridge.clearNotifications?.(roomId)
    const wasOpen = chat.current?.id === roomId
    forgetRoom(roomId)
    forgetInsights(roomId)
    forgetDecisions(roomId)
    forgetFilesPanel(roomId)
    forgetReports(roomId)
    forgetFlooding(roomId)
    if (wasOpen) {
      chat.current = null
      messages.setRoom(null)
      composer.setRoom(null)
      renderPins(null)
      renderFlooding(null)
      togglePanel(null)
      setShown('chat', null)
      const next = roomOrder(listedRooms())[0]
      if (next) openRoom(next)
      else showState('empty')
    }
    renderSidebar()
    publishState()
  })

  bus.on('messages', ({ roomId, messages: sent }) => {
    const list = records(sent).filter(seenHere)
    const room = roomFor(roomId)
    const firstBatch = !room.loaded
    room.loaded = true
    const fresh = list.filter((message) => insertMessage(room, message) !== -1)
    if (firstBatch) retryHeld()
    if (fresh.length === 0) return
    if (room === chat.current && firstBatch) {
      if (room.newFrom === null) room.newFrom = firstUnread(room)
      messages.loaded()
      renderThread(room)
    } else if (room === chat.current) {
      messages.added(fresh)
      renderThread(room)
    }
    if (!firstBatch) {
      const lastRead = lastReadOf(room)
      for (const message of fresh) if (message.id > lastRead) notify(room, message)
    }
    renderSidebar()
    publishState()
  })

  bus.on('messages-changed', ({ roomId, messages: list }) => {
    const room = roomFor(roomId)
    const changed = records(list)
      .filter(seenHere)
      .filter((message) => replaceMessage(room, message))
    if (changed.length === 0) return
    if (room === chat.current) {
      messages.render('keep')
      renderThread(room)
    }
    renderSidebar()
    publishState()
  })

  bus.on('older', ({ roomId, messages: list }) => {
    const room = roomFor(roomId)
    room.askedOlder = false
    if (list.length === 0) room.reachedStart = true
    for (const message of list.filter(seenHere)) insertMessage(room, message)
    if (room === chat.current) {
      messages.addedOlder()
      renderThread(room)
    }
  })

  bus.on('members', ({ roomId, members: sent }) => {
    const members = records(sent)
    const room = roomFor(roomId)
    room.members = new Map(members.map((member) => [member.key, member]))
    for (const member of members) setPhoto(member.key, member.photo)
    if (room === chat.current) {
      renderHeader(room)
      renderFlooding(room)
      if (panelOpen === 'members') renderMembers(room)
      if (panelOpen === 'tasks') renderTasks(room)
      if (panelOpen === 'decisions') renderDecisions(room)
      if (panelOpen === 'files') renderFilesPanel(room)
      if (panelOpen === 'files') renderFilesPage(room)
      if (panelOpen === 'meetings') renderInsights(room)
      if (panelOpen === 'reports') renderReports(room)
      primeReports(room)
      messages.render('keep')
      renderThread(room)
    }
    renderSidebar()
    publishState()
  })

  onAsks(({ roomId }) => {
    if (chat.current?.id === roomId) renderHeader(chat.current)
    renderSidebar()
  })

  bus.on('call', ({ roomId, people, mine }) => {
    const room = roomFor(roomId)
    const shape = (list) =>
      JSON.stringify(listOf(list).map((person) => [person?.key, person?.huddle]))
    const before = shape(room.call)
    const unlinkedBefore = room.unlinked ?? 0
    room.unlinked = unlinkedIn(roomId)
    room.call = records(people)
    const me = getMe()
    if (me && records(mine).length > 0 && !room.call.some((person) => person.me)) {
      const huddle = records(mine).some((device) => device.huddle === true)
      room.call.push({ key: me.key, me: false, mine: true, huddle })
    }
    const same = shape(room.call) === before
    if (same && room.unlinked === unlinkedBefore) return
    if (room === chat.current) renderHeader(room)
    if (room === chat.current && room.secure) renderNote(room)
    renderSidebar()
  })

  bus.on('tasks', ({ roomId, tasks, open }) => {
    if (open) return
    const room = roomFor(roomId)
    room.tasks = records(tasks)
    if (room === chat.current) {
      renderHeader(room)
      renderTasks(room)
      if (panelOpen === 'meetings') showInsights(room)
    }
  })

  bus.on('decisions-changed', ({ roomId }) => {
    decisionsChanged(roomId, panelOpen === 'decisions' && chat.current?.id === roomId)
    if (panelOpen === 'meetings' && chat.current?.id === roomId) showInsights(chat.current)
  })

  bus.on('calls', ({ roomId, calls }) => {
    const room = roomFor(roomId)
    room.calls = records(calls)
    if (room === chat.current) {
      messages.render('keep')
      if (panelOpen === 'meetings') showInsights(room)
    }
  })

  bus.on('peers', ({ roomId, count }) => {
    roomFor(roomId).peers = count
    publishState()
  })

  bus.on('typing', ({ roomId, keys }) => {
    const room = roomFor(roomId)
    room.typing = listOf(keys).filter((key) => typeof key === 'string')
    if (room === chat.current) messages.renderTyping()
    renderSidebar()
  })

  bus.on('receipts', ({ roomId, receipts }) => {
    const room = roomFor(roomId)
    room.receipts = objectOf(receipts)
    if (room === chat.current) messages.render('keep')
  })

  bus.on('delivered', ({ roomId, delivered }) => {
    const room = roomFor(roomId)
    room.delivered = objectOf(delivered)
    if (room === chat.current) messages.render('keep')
  })

  bus.on('clip', (message) => {
    clipUpdate(message)
    voiceUpdate(message)
  })

  bus.on('reactions', ({ roomId, reactions }) => {
    const room = roomFor(roomId)
    room.reactions = objectOf(reactions)
    if (room === chat.current) {
      messages.render('keep')
      renderThread(room)
    }
  })

  bus.on('pins', ({ roomId, pins }) => {
    const room = roomFor(roomId)
    room.pins = records(pins)
    if (room === chat.current) {
      renderPins(room)
      messages.render('keep')
    }
  })

  bus.on('error', ({ request, roomId, message }) => {
    failed(request, message)
    if (request === 'older' && roomId) roomFor(roomId).askedOlder = false
    if (message === MUTED) {
      toast(t('You’re muted in this room'))
      return
    }
    if (message === 'Wait for them to reply') {
      toast(t('Wait for them to reply'))
      return
    }
    if (request === 'add-message') toast(t("Couldn't send your message. Try again."))
    if (request === 'pin') toast(t("Couldn't change the pin. Try again."))
    if (request === 'set-reaction') toast(t("Couldn't react. Try again."))
    if (request === 'delete-message') toast(t("Couldn't delete the message. Try again."))
    if (request === 'dismiss-report') toast(t("Couldn't dismiss the report. Try again."))
    if (request === 'remove-preview' || request === 'hide-preview') {
      toast(t("Couldn't remove the preview. Try again."))
    }
    if (request === 'remove-files') toast(t("Couldn't free up the space. Try again."))
    if (request === 'download-files') toast(t("Couldn't download"))
    if (request === 'set-role') toast(t(message))
    if (request === 'set-banned' || request === 'set-muted' || request === 'leave-room') {
      toast(t(message))
    }
    if (request === 'rename-room' || request === 'erase-room') toast(t(message))
    if (request === 'set-room-photo') toast(t(message))
    if (FILES_REQUESTS.includes(request)) toast(t(message))

    if (request === 'set-task') toast(t("Couldn't change the task. Try again."))
  })

  events.on('erase-here', ({ key }) => forgetIdentity(key))

  onMe((me) => {
    if (me === false) {
      resetRooms()
      resetClips()
      resetVoice()
      resetFiles()
      resetInsights()
      resetDecisions()
      resetReports()
      resetFilesPanel()
      forgetTranslations()
      togglePanel(null)
      showState('loading')
      messages.setRoom(null)
      renderPins(null)
      renderFlooding(null)
      composer.setRoom(null)
    } else if (me && chat.current) {
      messages.render('keep')
    }
    renderSidebar()
    publishState()
  })
}
