// The worker's frames about rooms: kept in the chat's state and drawn where they show.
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
  roomOrder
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
import { listOf } from '../../safe.js'
import { unlinkedIn } from '../call/limit.js'
import { onAsks } from '../call/asks.js'
import { mountBallots, onBallots } from '../../ballots.js'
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
const MUTED = 'You’re muted in this room' // what the worker answers a post while you're muted
// what a room's Files ask the worker, whose refusals say why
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

// What a frame carries as a list of records, or a map: a bug's (or a modified app's) null, number
// or list in its place is an empty one, so nothing kept in the room's state breaks every draw after
function records(list) {
  return listOf(list).filter((item) => item !== null && typeof item === 'object')
}

function objectOf(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export function wireWorker() {
  // a poll's counts, a proposal's answers, approvals: a thread whose first message is a poll shows
  // them too (the room's list follows by itself, messages.js)
  mountBallots()
  onBallots(({ roomId }) => {
    if (chat.current?.id === roomId && panelOpen === 'thread') renderThread(chat.current)
  })
  bus.on('rooms', ({ rooms: sent }) => {
    // a room is known by its id, a string: one without is no room
    const list = records(sent).filter((item) => typeof item.id === 'string')
    const added = list.filter((item) => roomFor(item.id).name === null)
    for (const item of list) {
      const room = roomFor(item.id)
      const renamed = room.name !== null && room.name !== item.name
      room.name = item.name
      room.invite = item.invite
      room.photo = item.photo ?? null
      room.askToJoin = item.askToJoin === true
      // times as numbers: the list sorts by them, and the "You joined" line writes one
      room.at = Number.isFinite(item.info?.at) ? item.info.at : 0
      room.joined = Number.isFinite(item.info?.joined) ? item.info.joined : null
      room.secure = item.secure || null
      room.banned = item.banned === true
      room.chatMuted = item.muted === true
      const syncing = Boolean(item.syncing)
      const refused = Boolean(item.refused)
      const waiting = Boolean(item.waiting)
      // A room from another device of yours just opened here (its composer wakes up), said
      // no to this device, or waits for a member to let it in again
      const changed =
        room.syncing !== syncing || room.refused !== refused || room.waiting !== waiting
      room.syncing = syncing
      room.refused = refused
      room.broken = item.broken === true // it didn't open on this device
      room.waiting = waiting
      if (changed && room === chat.current) {
        composer.setRoom(room)
        messages.render('keep')
      } else if (renamed && room === chat.current) {
        composer.renamed()
        messages.render('keep') // "This is the start of …"
      }
    }
    setSecureRooms(list)
    // pinned, muted and read as the account says, on every device of yours
    followAccount(list)
    migrateRoomPrefs()
    const landed = roomsAdded(added.map((item) => roomFor(item.id)))
    if (!landed && chat.autoOpen && list.length > 0) {
      const last = rooms.get(settings.get('lastRoom'))
      openRoom(last && last.name !== null ? last : roomFor(list[0].id))
    } else if (list.length === 0 && !chat.current && paneUi.pane.dataset.state !== 'erased') {
      showState('empty') // a room just erased keeps saying so
    }
    if (chat.current) {
      renderHeader(chat.current)
      renderRemoved(chat.current)
      renderThread(chat.current)
      if (chat.current.secure) renderNote(chat.current) // its clock may have moved
    }
    renderSidebar()
    publishState()
  })

  // your secure room of more than 8 refused someone whose Capy is older, which can't hold it (it
  // would read no members at all); their app can only say the room refused the invite
  bus.on('older-joiner', ({ roomId }) => {
    const room = roomFor(roomId)
    toast(
      t(
        'Someone asked to join {room} with an older Capy, which can’t open a secure room of more than 8 people. Once they update Capy, the invite lets them in.',
        { room: room.name || t('your secure room') }
      )
    )
  })

  // A secure room is gone from this device: from the window too, and from Notification Center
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

  // Once, at a start: a secure room whose file this computer can't open any more (its keychain
  // was reset) was erased here, as one whose time ran out is
  bus.on('secure-unreadable', () => {
    toast(t('A secure room this computer could no longer open was erased here'), {
      duration: 8000
    })
  })
  // the invite you pasted was of a room you're in: that room opens instead
  bus.on('room-existing', ({ roomId, rejoined }) => alreadyIn(roomFor(roomId), rejoined === true))

  // A room you left is gone from this device, here or from another device of yours: from the
  // window too, and the next room opens in its place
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
      const next = roomOrder(listedRooms())[0] // the top of the list
      if (next) openRoom(next)
      else showState('empty')
    }
    renderSidebar()
    publishState()
  })

  bus.on('messages', ({ roomId, messages: sent }) => {
    const list = records(sent)
    const room = roomFor(roomId)
    const firstBatch = !room.loaded
    room.loaded = true
    const fresh = list.filter((message) => insertMessage(room, message) !== -1)
    if (fresh.length === 0) return
    if (room === chat.current && firstBatch) {
      // a room opened before its messages came (the last room, behind the splash at a start)
      // opens at its first unread one once they do, as a room opened later does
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

  // Messages the room has that changed here: deleted, readable now that their key came, or edited
  // by their author, which notifies nobody and moves no room up the list
  bus.on('messages-changed', ({ roomId, messages: list }) => {
    const room = roomFor(roomId)
    const changed = list.filter((message) => replaceMessage(room, message))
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
    for (const message of list) insertMessage(room, message)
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
      renderFlooding(room) // someone removed, or who left, has no note any more
      if (panelOpen === 'members') renderMembers(room)
      if (panelOpen === 'tasks') renderTasks(room)
      if (panelOpen === 'decisions') renderDecisions(room)
      if (panelOpen === 'files') renderFilesPanel(room)
      if (panelOpen === 'files') renderFilesPage(room)
      if (panelOpen === 'meetings') renderInsights(room)
      if (panelOpen === 'reports') renderReports(room) // who may still be muted or removed
      primeReports(room) // the Room menu's count of reports, for whoever runs the room
      messages.render('keep')
      renderThread(room)
    }
    renderSidebar()
    publishState()
  })

  // Ask to join: who waits (the Call pill and the row's tooltip, for the owner and the admins),
  // and your own ask (the pill says Waiting…, the row Waiting to be let in)
  onAsks(({ roomId }) => {
    if (chat.current?.id === roomId) renderHeader(chat.current)
    renderSidebar()
  })

  // Who is in each room's call: the room's row and header show it, with Join
  bus.on('call', ({ roomId, people, mine }) => {
    const room = roomFor(roomId)
    const before = listOf(room.call)
      .map((person) => person?.key)
      .join()
    // and how many in it have no link to this device (call/limit.js), which the pill counts
    const unlinkedBefore = room.unlinked ?? 0
    room.unlinked = unlinkedIn(roomId)
    room.call = records(people)
    // your other device in the call while this one isn't: you are in it, once (the pill says Join
    // call with you counted, the room's line names you), never someone else
    const me = getMe()
    if (me && records(mine).length > 0 && !room.call.some((person) => person.me)) {
      room.call.push({ key: me.key, me: false, mine: true })
    }
    const same = room.call.map((person) => person.key).join() === before
    if (same && room.unlinked === unlinkedBefore) return // only who talks
    if (room === chat.current) renderHeader(room)
    if (room === chat.current && room.secure) renderNote(room) // it goes with its call now
    renderSidebar()
  })

  // The room's tasks, pushed whenever someone changes one; a reply to get-tasks with `open` is
  // someone else's question
  bus.on('tasks', ({ roomId, tasks, open }) => {
    if (open) return
    const room = roomFor(roomId)
    room.tasks = records(tasks)
    if (room === chat.current) {
      renderHeader(room)
      renderTasks(room)
      if (panelOpen === 'meetings') showInsights(room) // their counts change with the tasks
    }
  })

  // Someone marked, changed or withdrew a decision: the log reads them again if it is open
  bus.on('decisions-changed', ({ roomId }) => {
    decisionsChanged(roomId, panelOpen === 'decisions' && chat.current?.id === roomId)
    if (panelOpen === 'meetings' && chat.current?.id === roomId) showInsights(chat.current)
  })

  // The room's past calls: a card for each in the messages, to open its notes
  bus.on('calls', ({ roomId, calls }) => {
    const room = roomFor(roomId)
    room.calls = records(calls)
    if (room === chat.current) {
      messages.render('keep')
      if (panelOpen === 'meetings') showInsights(room) // a call ended, or its minutes came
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

  // who has the room's messages, said without anyone reading them
  bus.on('delivered', ({ roomId, delivered }) => {
    const room = roomFor(roomId)
    room.delivered = objectOf(delivered)
    if (room === chat.current) messages.render('keep')
  })

  // A video message the list plays: its pieces so far, and whether it ended
  bus.on('clip', (message) => {
    clipUpdate(message)
    voiceUpdate(message)
  })

  // Reactions on the messages this window holds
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
    // a post while you're muted says so, instead of "try again"
    if (message === MUTED) {
      toast(t('You’re muted in this room'))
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
    // the worker says why
    if (request === 'set-role') toast(t(message))
    if (request === 'set-banned' || request === 'set-muted' || request === 'leave-room') {
      toast(t(message))
    }
    if (request === 'rename-room') toast(t(message))
    if (request === 'set-room-photo') toast(t(message))
    if (FILES_REQUESTS.includes(request)) toast(t(message))

    if (request === 'set-task') toast(t("Couldn't change the task. Try again."))
  })

  // Log out and erase: nothing of the identity's rooms stays in the window's storage
  events.on('erase-here', ({ key }) => forgetIdentity(key))

  // A log out leaves nothing of the old identity's rooms on screen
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
