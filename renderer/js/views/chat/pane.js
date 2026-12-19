// The open room's pane: its layout and side panels, the one panel on screen, and opening a room.
import * as bus from '../../bus.js'
import * as router from '../../router.js'
import * as settings from '../../settings.js'
import * as privacy from '../../privacy.js'
import { t } from '../../i18n.js'
import { toast } from '../../ui/toast.js'
import { icon } from '../../ui/icons.js'
import { h } from './dom.js'
import { chat, lastReadOf, inMainChat } from './state.js'
import { setShown, protectionNote, eraseClock } from './secure.js'
import { mountSidebar, renderSidebar, flashRow } from './sidebar.js'
import { mountHeader, renderHeader, setPanelOpen } from './header.js'
import { mountPins, renderPins } from './pins.js'
import { mountMembers, renderMembers } from './members.js'
import { mountTasks, renderTasks, focusTasks } from './tasks.js'
import { mountDecisions, showDecisions, renderDecisions } from './decisions.js'
import { mountFilesPanel, showFilesPanel, renderFilesPanel } from './filespanel.js'
import { mountFilesPage, showFilesPage, renderFilesPage } from './filespage.js'
import { mountReports, showReports, renderReports } from './reports.js'
import { mountInsights, showInsights, renderInsights } from './insights.js'
import { mountAsk, renderAsk, showAsk, hideAsk } from './ask.js'
import { mountThread, showThread, renderThread, closeThread } from './thread.js'
import * as messages from './messages.js'
import * as composer from './composer.js'
import { mountNewRoom, openNewRoomMenu, openCreate, emptyActions } from './newroom.js'
import { publishState } from './alerts.js'
import { mountDrop } from './attachments.js'
import { mountFlooding, renderFlooding } from './flooding.js'
import { syncInviteCards } from './invitecard.js'
import { attempt, listOf } from '../../safe.js'
import { askBallots } from '../../ballots.js'

const note = () => t('Encrypted so only this room can read it · peer to peer')
export let paneUi = null
// the side panel on screen: 'ask', 'tasks', 'decisions', 'meetings', 'members', 'reports', 'thread'
// or null
export let panelOpen = null

export function mountPane(pane, sidebar) {
  const header = h('header', { class: 'chat-header' })
  const pinned = h('div', { class: 'pinned', hidden: true })
  const wrap = h('div', { class: 'messages-wrap' })
  const composerForm = h('form', { class: 'composer' })
  // the room's owner or an admin removed you, or muted you there; you still read it
  const removedNote = h(
    'p',
    { class: 'removed-note', hidden: true, role: 'status' },
    icon('x'),
    t('You were removed from this room. You can still read what was said here.')
  )
  const mutedNote = h(
    'p',
    { class: 'removed-note muted-note', hidden: true, role: 'status' },
    icon('micOff'),
    t('You’re muted in this room. You can still read it, and write again once you’re unmuted.')
  )
  // someone this computer stopped taking in, with the remove for whoever runs the room
  const floodNote = mountFlooding()
  const membersPanel = h('aside', { class: 'members', 'aria-label': t('Members'), hidden: true })
  const tasksPanel = h('aside', { class: 'members tasks', 'aria-label': t('Tasks'), hidden: true })
  const decisionsPanel = h('aside', {
    class: 'members tasks decisions',
    'aria-label': t('Decisions'),
    hidden: true
  })
  const meetingsPanel = h('aside', {
    class: 'members tasks insights',
    'aria-label': t('Meetings'),
    hidden: true
  })
  // what people reported to the room's owner and admins, for them alone
  const reportsPanel = h('aside', {
    class: 'members reports',
    'aria-label': t('Reports'),
    hidden: true
  })
  const filesPanel = h('aside', { class: 'files-panel', 'aria-label': t('Files'), hidden: true })
  // a room's Files as a page too, in place of the messages and the panel, for many files at once
  const filesPage = h('section', { class: 'files-page', 'aria-label': t('Files'), hidden: true })
  const askPanel = h('aside', {
    class: 'members ask',
    'aria-label': t('Search and ask'),
    hidden: true
  })
  const threadPanel = h('aside', {
    class: 'members thread',
    'aria-label': t('Thread'),
    hidden: true
  })
  const roomView = h(
    'div',
    { class: 'chat-room' },
    header,
    pinned,
    h(
      'div',
      { class: 'chat-body' },
      h(
        'div',
        { class: 'chat-main' },
        wrap,
        removedNote,
        mutedNote,
        floodNote,
        composerForm,
        // the composer's code hint takes this place while the caret is in a block: both in one
        // grid cell, so nothing moves
        h(
          'p',
          { class: 'secure-note composer-note' },
          h(
            'span',
            { class: 'composer-note__main' },
            icon('lock'),
            h('span', { class: 'secure-note__text' }, note())
          )
        )
      ),
      membersPanel,
      tasksPanel,
      decisionsPanel,
      meetingsPanel,
      reportsPanel,
      filesPanel,
      filesPage,
      askPanel,
      threadPanel
    )
  )
  const welcome = h(
    'section',
    { class: 'welcome', 'aria-labelledby': 'welcome-title' },
    h('span', { class: 'welcome__mark', 'aria-hidden': 'true' }),
    h('h2', { class: 'welcome__title', id: 'welcome-title' }, t('No rooms yet')),
    h(
      'p',
      { class: 'welcome__text' },
      t('Create a room to meet in and invite people, or join one with an invite you got.')
    ),
    h('div', { class: 'actions actions--center welcome__actions' }, ...emptyActions())
  )
  // A secure room that was erased while on screen
  const erasedText = h('p', { class: 'welcome__text' })
  const erased = h(
    'section',
    { class: 'welcome erased', role: 'status', 'aria-labelledby': 'erased-title' },
    h('span', { class: 'welcome__mark', 'aria-hidden': 'true' }),
    h('h2', { class: 'welcome__title', id: 'erased-title' }, t('This room was erased')),
    erasedText,
    // what an erase really reaches, as Log out and erase says it
    h(
      'p',
      { class: 'welcome__text' },
      t(
        'Capy removed all it kept of it on this device. What the disk keeps of removed files until it reuses the space isn’t reached; full-disk encryption covers that.'
      )
    )
  )
  pane.classList.add('chat')
  pane.dataset.state = 'loading'
  pane.replaceChildren(roomView, welcome, erased)
  paneUi = {
    pane,
    filesPage,
    panels: {
      members: membersPanel,
      tasks: tasksPanel,
      decisions: decisionsPanel,
      meetings: meetingsPanel,
      reports: reportsPanel,
      files: filesPanel,
      ask: askPanel,
      thread: threadPanel
    },
    sidebar,
    erasedText,
    composerForm,
    removedNote,
    mutedNote,
    note: roomView.querySelector('.secure-note__text'),
    noteLine: roomView.querySelector('.secure-note')
  }
  router.onPane((name) => setShown('chat', name === 'chat' ? (chat.current?.id ?? null) : null))

  mountNewRoom({
    openRoom,
    refresh: () => {
      renderSidebar()
      syncInviteCards()
    },
    flash: flashRow
  })
  mountSidebar(sidebar, {
    openRoom,
    newRoom: (anchor) => openNewRoomMenu(anchor),
    copyInvite: copyInviteWithToast
  })
  mountHeader(header, { togglePanel, copyInvite })
  mountMembers(membersPanel, { close: () => togglePanel(null) })
  mountTasks(tasksPanel, { close: () => togglePanel(null) })
  mountDecisions(decisionsPanel, { close: () => togglePanel(null) })
  mountInsights(meetingsPanel, { close: () => togglePanel(null) })
  mountReports(reportsPanel, {
    close: () => togglePanel(null),
    changed: (roomId) => chat.current?.id === roomId && renderHeader(chat.current),
    jumpTo: (id) => messages.jumpTo(id)
  })
  mountAsk(askPanel, { close: () => togglePanel(null) })
  mountFilesPanel(filesPanel, {
    close: () => togglePanel(null),
    openPage: (folderId) => setFilesPage(true, folderId)
  })
  mountFilesPage(filesPage, { back: () => setFilesPage(false) })
  mountThread(threadPanel, {
    close: () => togglePanel(null),
    read() {
      messages.render('keep') // the thread's line says what is new in it
    }
  })
  mountPins(pinned, { jumpTo: (id) => messages.jumpTo(id) })
  messages.mountMessages(wrap, {
    onRead() {
      renderSidebar()
      publishState()
    }
  })
  composer.mountComposer(composerForm, { note: paneUi.noteLine })
  // Files dropped anywhere on the open room go in its composer's tray
  mountDrop(roomView.querySelector('.chat-main'), () => chat.current?.name || t('this room'))

  router.register('main', {
    show() {
      if (chat.current) {
        messages.render('keep')
        messages.maybeRead()
      }
    }
  })
}

// The chat again in the page's language: the list, and the open room with what it shows
export function relabel() {
  attempt(() => renderSidebar())
  const room = chat.current
  if (!room || !paneUi) return
  for (const draw of [
    () => renderNote(room),
    () => renderHeader(room),
    () => renderRemoved(room),
    () => renderFlooding(room),
    () => renderPins(room),
    () => panelOpen === 'members' && renderMembers(room),
    () => panelOpen === 'tasks' && renderTasks(room),
    () => panelOpen === 'decisions' && renderDecisions(room),
    () => panelOpen === 'files' && renderFilesPanel(room),
    () => panelOpen === 'files' && renderFilesPage(room),
    () => panelOpen === 'meetings' && renderInsights(room),
    () => panelOpen === 'reports' && renderReports(room),
    () => panelOpen === 'ask' && renderAsk(room),
    () => renderThread(room),
    () => messages.render('keep'),
    () => composer.renamed()
  ]) {
    attempt(draw)
  }
}

// The line under the composer: what protects the room, or that the privacy screen is on and how
// to peek. It is always there, so it moves nothing when the words change
export function renderNote(room) {
  const peek = !room.secure && privacy.on()
  // in a secure room's last hour (no call on) the line says when it goes, by the minute
  const clock = room.secure ? eraseClock(room.secure, listOf(room.call).length > 0) : null
  const soon = !!clock?.soon && listOf(room.call).length === 0 && !!clock.time
  const text = soon
    ? t('Secure room · erased in {time}, on every device in it · nothing kept but this chat', {
        time: clock.time
      })
    : room.secure
      ? t('Secure room · nothing kept but this chat · erased with its call · {protection}', {
          protection: protectionNote()
        })
      : peek
        ? t('Privacy mode on · hover a message to peek')
        : note()
  if (paneUi.note.textContent !== text) paneUi.note.textContent = text
  paneUi.noteLine.classList.toggle('secure-note--privacy', peek)
  paneUi.noteLine.classList.toggle('secure-note--soon', soon)
}

// 'room', 'empty' (no room yet: the welcome) or 'loading' (the list hasn't arrived)
export function showState(state) {
  paneUi.pane.dataset.state = state
}

// The first message of a room you haven't read, for the NEW MESSAGES divider
export function firstUnread(room) {
  const lastRead = lastReadOf(room)
  if (!lastRead) return null
  // (a reply in a thread is not in the list)
  return (
    room.history.find((message) => message.id > lastRead && !message.mine && inMainChat(message))
      ?.id ?? null
  )
}

export function openRoom(room) {
  if (!room || room.name === null) return
  // Onboarding, the boot (no view yet: the splash, the lock screen) and Settings at the list's
  // own first opening keep the screen: the room gets ready behind them, unseen
  const view = router.currentView()
  if (
    view !== null &&
    view !== 'main' &&
    view !== 'onboarding' &&
    !(chat.autoOpen && view === 'settings')
  ) {
    router.go('main')
  }
  const changed = chat.current !== room
  chat.current = room
  chat.autoOpen = false
  router.setPane('chat') // a call you're in goes on, in the sidebar
  settings.set('lastRoom', room.id)
  if (changed) {
    room.newFrom = firstUnread(room)
    room.readAtOpen = lastReadOf(room) // where its threads count news from
    if (panelOpen === 'thread') togglePanel(null) // a thread belongs to its room
    setFilesPage(false) // and so does the Files page
  }
  // A secure room has no tasks, no decisions, no meetings' insights, no Ask and no reports
  if (
    room.secure &&
    ['tasks', 'decisions', 'meetings', 'ask', 'files', 'reports'].includes(panelOpen)
  ) {
    togglePanel(null)
  }
  showState('room')
  setShown('chat', room.id)
  renderNote(room)
  renderHeader(room)
  renderRemoved(room)
  renderFlooding(room)
  renderPins(room)
  renderMembers(room)
  renderTasks(room)
  if (panelOpen === 'meetings') showInsights(room)
  if (panelOpen === 'decisions') showDecisions(room)
  if (panelOpen === 'files') showFilesPanel(room)
  if (panelOpen === 'reports') showReports(room)
  // A room not open on this device (coming over, or it said no) has none to ask for; one that
  // opens sends them itself
  if (changed && !room.syncing && !room.refused) bus.send('get-tasks', { roomId: room.id })
  // its polls, proposals and who approved its calls' minutes (none in a secure room)
  if (changed && !room.syncing && !room.refused && !room.secure) askBallots(room.id)
  if (panelOpen === 'ask') renderAsk(room)
  if (changed) {
    messages.setRoom(room)
    composer.setRoom(room)
  }
  renderSidebar()
  publishState()
  // (a room got ready behind another view: nothing of it is read, and it takes no focus; the
  // main view reads it when it shows)
  if (router.currentView() === 'main') {
    composer.focus()
    messages.maybeRead()
  }
}

// The + menu, anchored to whichever + is on screen; straight to Create when neither is
export function newRoom() {
  if (router.currentView() === 'onboarding') return // no rooms before there's an identity
  if (router.currentView() !== 'main') router.go('main')
  const plus = [...paneUi.sidebar.querySelectorAll(`[aria-label="${t('New room')}"]`)].find(
    (button) => button.offsetParent !== null
  )
  if (plus) openNewRoomMenu(plus)
  else openCreate()
}

async function copyInvite(room) {
  if (!room?.invite) return false
  try {
    await navigator.clipboard.writeText(room.invite)
    return true
  } catch {
    return false
  }
}

// From places with no button to turn into "Copied": the room menu, the menu bar
export async function copyInviteWithToast(room) {
  toast((await copyInvite(room)) ? t('Invite copied') : t("Couldn't copy the invite"))
}

// One side panel at a time: the same button again, or its ✕, closes it
export function togglePanel(name) {
  const next = name === panelOpen ? null : name
  if (next !== 'files') setFilesPage(false)
  if (panelOpen === 'ask' && next !== 'ask') hideAsk()
  if (panelOpen === 'thread' && next !== 'thread') closeThread()
  panelOpen = next
  for (const [panel, element] of Object.entries(paneUi.panels)) element.hidden = panel !== next
  setPanelOpen(next)
  if (next === 'members') {
    renderMembers(chat.current)
    paneUi.panels.members.querySelector('button')?.focus()
  }
  if (next === 'tasks') {
    renderTasks(chat.current)
    focusTasks()
  }
  if (next === 'decisions') showDecisions(chat.current)
  if (next === 'files') showFilesPanel(chat.current)
  if (next === 'meetings') showInsights(chat.current)
  if (next === 'reports') showReports(chat.current)
  if (next === 'ask') showAsk(chat.current)
}

// A room's Files as a page: the messages and the panel give it their place
function setFilesPage(on, folderId = '') {
  const page = paneUi?.filesPage
  if (!page || page.hidden === !on) return
  page.hidden = !on
  page.parentElement.classList.toggle('is-files-page', on)
  if (on) showFilesPage(chat.current, folderId)
  else if (panelOpen === 'files') paneUi.panels.files.querySelector('.ftree .frow')?.focus()
}

// A message's thread opens in the side panel, whichever panel was there
export function openThread(room, id) {
  if (!room || room !== chat.current) return
  if (panelOpen !== 'thread') togglePanel('thread')
  showThread(room, id)
}

// A room whose owner removed you, or where you're muted, has no composer, and says why
export function renderRemoved(room) {
  paneUi.composerForm.hidden = room.banned || room.chatMuted
  paneUi.removedNote.hidden = !room.banned
  paneUi.mutedNote.hidden = room.banned || !room.chatMuted
}
