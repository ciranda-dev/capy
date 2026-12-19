// The call's side panel: its tabs, their dots, the raised hands and the Insights' connections
import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { getMe, tagOf } from '../../me.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { showMenu } from '../chat/popups.js'
import { renderInsights } from './insights.js'
import * as link from './connection.js'
import { renderAgenda, onAgenda, meetingOfCall, agendaOf } from './agenda.js'
import * as found from '../../found.js'
import { onCheckins } from '../schedule/checkin.js'
import { renderPolls, onPoll } from './polls.js'
import { addPanelTab, panelTabs, panelTabOf, primaryTabs, overflowTabs } from './panel.js'
import { fitLabel } from '../../ui/fit.js'
import { secureOf } from '../chat/secure.js'
import { attempt, report, safely } from '../../safe.js'
import { t } from '../../i18n.js'
import { asksIn, asksCard, markSeen } from './asks.js'
import { roomId, insights, askPast, messages, root, render, follow, el } from '../call.js'
import { renderNotes, notesActivity, canvasOpen, canvas, notes } from './canvas-notes.js'
import { setHand } from './controls.js'
import {
  calls,
  who,
  foundContext,
  callIds,
  rooms,
  amOwner,
  hostIn,
  hands,
  runsFor
} from './people.js'
import { renderTranscript, onPanelScroll, scrollFor } from './transcript.js'
import { stageView, endFullScreen } from './zoom-tools.js'

// The side panel's tabs a secure room's call has: nothing it shows is kept
const SECURE_TABS = new Set(['insights', 'messages'])
export const panels = { insights: null } // where the insights go while the panel is open
const connection = link.createSection() // the Insights tab's Connection section
let netReading = null // the worker's test of the network, while you're alone in the call
let netTimer = null // asks for it every NET_EVERY ms
const NET_EVERY = 10000
export let panelTab = 'insights'
let panelButton = null // the header's panel button: { button, label, icon }
let insightsOverCanvas = false // the insights beside the open canvas: only when you ask
let pollsActivity = false // a poll started or closed while the Polls tab was out of sight

// This device's own reading of its link to each person; yours is the worst of your links, or the
// worker's test of the network while you are alone
function connectionPeople() {
  const list = calls.get(roomId) || []
  const alone = !list.some((person) => !person.me)
  const people = []
  const mine = list.find((person) => person.me)
  const me = getMe()
  if (mine && me) {
    people.push({
      key: mine.key,
      me: true,
      label: link.labelOf(me, mine.key, true),
      name: me.name,
      look: me.look ?? 0,
      reading: alone
        ? link.fromTest(netReading)
        : link.yourRoute(
            link.fromLink(mine.quality),
            list.filter((other) => !other.me).map((other) => other.quality)
          )
    })
  }
  for (const person of list.filter((other) => !other.me).sort((a, b) => a.at - b.at)) {
    const profile = who(roomId, person.key)
    people.push({
      key: person.key,
      me: false,
      label: link.labelOf(profile, person.key, false),
      name: profile.name,
      look: profile.look ?? 0,
      reading: link.fromLink(person.quality)
    })
  }
  return people
}

export function trackConnections() {
  connection.update(connectionPeople())
}

// The worker answers with its last test while it is under a minute old: a burst a minute at most
function askNetwork() {
  if (!roomId) return
  const alone = !(calls.get(roomId) || []).some((person) => !person.me)
  if (!alone) return
  const id = roomId
  const ref = 'call-' + Date.now()
  const off = bus.on('connection-test', (message) => {
    if (message.ref !== ref) return
    off()
    if (id !== roomId) return
    netReading = link.fromTest(message)
    trackConnections()
  })
  setTimeout(off, 30000)
  bus.send('test-connection', { roomId: id, ref, fresh: false, shape: link.SHAPE })
}

export function startConnections() {
  netReading = null
  clearInterval(netTimer)
  netTimer = setInterval(askNetwork, NET_EVERY)
  askNetwork()
}

export function stopConnections() {
  clearInterval(netTimer)
  netTimer = null
  netReading = null
}

export function mountPanel() {
  addPanelTab({
    id: 'agenda',
    // a getter: the label is in the language of the moment it is read
    get label() {
      return t('Agenda')
    },
    order: 0,
    primary: true,
    render: (content, panel) =>
      renderAgenda(content, { roomId: panel.roomId, callId: panel.callId, who: panel.who }),
    // the AI noticed the talk is on another item (a suggestion, nothing moved)
    dot: (panel) =>
      !!panel.callId && !!found.followHint(panel.callId, agendaOf(panel.callId)?.agenda)
  })
  addPanelTab({
    id: 'notes',
    get label() {
      return t('Notes')
    },
    order: 5,
    primary: true,
    render: renderNotes,
    dot: () => notesActivity
  })
  addPanelTab({
    id: 'polls',
    get label() {
      return t('Polls')
    },
    order: 7,
    render: (content, panel) => {
      pollsActivity = false
      renderPolls(content, panel)
    },
    dot: () => pollsActivity
  })
  addPanelTab({
    id: 'insights',
    get label() {
      return t('Insights')
    },
    order: 10,
    render: (content) => {
      trackConnections()
      renderInsights(content, insights, (key) => who(roomId, key), connection)
    }
  })
  addPanelTab({
    id: 'transcript',
    get label() {
      return t('Transcript')
    },
    order: 20,
    primary: true,
    render: renderTranscript,
    // something the AI heard is waiting in the Found view
    dot: (panel) => !!panel.callId && found.waiting(panel.callId, foundContext()) > 0,
    opened: (panel) => {
      if (panel.callId) bus.send('get-notes', { roomId: panel.roomId, callId: panel.callId })
    }
  })
  addPanelTab(askPast)
  addPanelTab(messages)

  // A poll started or was closed in your call: the tab lights up unless it is the one on screen
  onPoll(({ roomId: id, poll }) => {
    if (id !== roomId || !poll) return
    if (poll.done || poll.mine === null) {
      const seen = panelOpen() && panelTab === 'polls'
      if (!seen) pollsActivity = true
      paintDots()
    }
  })
}

// The tabs on screen follow the agenda, what the AI found and the check-ins
export function watchPanel() {
  onAgenda((callId) => {
    if (!roomId || callId !== callIds.get(roomId)) return
    if (panelTab === 'agenda') renderPanel()
    const room = root.querySelector('.call__meeting')
    const meeting = meetingOfCall(callId)
    if (meeting && !room && meeting.title !== rooms.get(roomId)?.name) render()
  })
  // What the AI found in your call: the Found view and the agenda's strip draw it
  found.onChange((callId) => {
    if (!roomId || callId !== callIds.get(roomId)) return
    if (panelTab === 'agenda' || (panelTab === 'transcript' && follow.mode() === 'found')) {
      renderPanel()
    }
    paintDots()
  })
  // The daily check-ins of the meeting this call is
  onCheckins(() => {
    if (
      roomId &&
      panelTab === 'agenda' &&
      meetingOfCall(callIds.get(roomId))?.template === 'standup'
    ) {
      renderPanel()
    }
  })
}

export function pickTab(id) {
  panelTab = id
}

export function resetPolls() {
  pollsActivity = false
}

// The canvas opens with the panel over it shut, until you ask
export function shutOverCanvas() {
  insightsOverCanvas = false
}

export function panelContext() {
  return {
    roomId,
    callId: callIds.get(roomId) || null,
    who: (key) => who(roomId, key),
    people: () => (calls.get(roomId) || []).map((person) => person.key),
    owner: amOwner(),
    refresh: () => renderPanel()
  }
}

export function renderPanel() {
  const content = panels.insights
  if (!content) return
  // a tab that throws must not take the call's screen with it
  try {
    panelTabOf(panelTab).render(content, panelContext())
  } catch (err) {
    report(err)
    content.replaceChildren(el('p', 'call-ins__empty', t("This part couldn't be shown.")))
  }
  syncFollow()
}

// The "so far" is written only while it is on screen, and never in a secure room
export function syncFollow() {
  follow.setVisible(
    !!roomId &&
      !secureOf(roomId) &&
      !stageView.expanded && // full screen, the panel isn't drawn
      panelOpen() &&
      panelTab === 'transcript' &&
      follow.mode() === 'sofar'
  )
}

function hasDot(id) {
  const tab = panelTabs().find((item) => item.id === id)
  if (!tab?.dot || !roomId) return false
  return !!tab.dot(panelContext()) && !(panelOpen() && tab.id === panelTab)
}

// The panel button's dot: a message or a poll while the panel shows something else or is shut
export function paintDots() {
  if (!roomId) return
  const open = panelOpen()
  let more = false
  let button = false
  for (const tab of panelTabs()) {
    const lit = hasDot(tab.id)
    const el = root.querySelector(`.call-ins__tabs [data-panel-tab="${tab.id}"]`)
    if (el) el.classList.toggle('has-dot', lit)
    else if (lit && !tab.primary) more = true
    if (lit && (tab.id === 'messages' || tab.id === 'polls' || !open)) button = true
  }
  if (!open && hostIn(roomId) && asksIn(roomId).length > 0) button = true
  root.querySelector('.call-ins__more')?.classList.toggle('has-dot', more)
  root.querySelector('.call__panel-btn')?.classList.toggle('has-dot', button)
  paintPanelButton()
}

// Messages while the panel is shut and a message is waiting, so its label is what a click shows
function paintPanelButton() {
  if (!panelButton) return
  const open = panelOpen()
  const next = !open && hasDot('messages') ? 'messages' : panelTab
  const tab = panelTabOf(next)
  if (!tab) return
  panelButton.next = next
  panelButton.label.show(tab.label)
  const label = open
    ? t('Close the panel: {tab}', { tab: panelTabOf(panelTab).label })
    : t('Open the panel: {tab}', { tab: tab.label })
  panelButton.button.setAttribute('aria-label', label)
  panelButton.button.title = label
  panelButton.icon.replaceChildren(icon(next === 'messages' ? 'message' : 'insights'))
}

export function panelOpen() {
  return canvasOpen && canvas ? insightsOverCanvas : settings.get('callInsights') !== false
}

function setPanelOpen(open) {
  if (canvasOpen && canvas) insightsOverCanvas = open
  else settings.set('callInsights', open)
}

// A secure room's call keeps nothing: no transcript, and no meeting to follow
export function visibleTabs() {
  return panelTabs().filter((item) => !secureOf(roomId) || SECURE_TABS.has(item.id))
}

export function panelToggle(shownTabs) {
  const toggle = el('button', 'btn call__chat call__panel-btn')
  toggle.type = 'button'
  toggle.setAttribute('aria-pressed', String(panelOpen()))
  const panelLabel = fitLabel(shownTabs.map((item) => item.label))
  const panelIcon = el('span', 'call__panel-icon')
  toggle.append(panelIcon, panelLabel.element)
  panelButton = { button: toggle, label: panelLabel, icon: panelIcon, next: panelTab }
  paintPanelButton()
  toggle.addEventListener('click', () => {
    if (stageView.expanded) {
      endFullScreen() // the panel comes back with the rest of the call
      showTab(panelButton?.next || panelTab)
      root.querySelector('.call__panel-btn')?.focus()
      return
    }
    if (panelOpen()) {
      setPanelOpen(false)
      render()
    } else showTab(panelButton?.next || panelTab)
    root.querySelector('.call__panel-btn')?.focus()
  })
  return toggle
}

export function panelView(shown, shownTabs) {
  panels.insights = null
  if (!shown || panelTab !== 'messages') messages.hidden()
  if (!shown || panelTab !== 'notes') notes?.view.hidden()
  if (!shown) return null
  const panel = el('aside', 'call-ins call-ins--' + panelTabOf(panelTab).id)
  panel.setAttribute('aria-label', t('Call panel'))
  panel.addEventListener(
    'scroll',
    safely(() => onPanelScroll(panel))
  )
  // the panel open is who waits looked at
  const asking = hostIn(roomId) ? attempt(() => asksCard(roomId), null) : null
  if (asking) {
    panel.append(asking)
    markSeen(roomId)
  }
  const raised = attempt(handsList, null)
  if (raised) panel.append(raised)
  const tabs = el('div', 'call-ins__tabs')
  tabs.setAttribute('role', 'tablist')
  const current = (shownTabs.find((item) => item.id === panelTab) || shownTabs[0]).id
  // More's slot is lit while one of its tabs shows, so the row never grows
  const row = shownTabs.length <= 5 ? shownTabs : primaryTabs(shownTabs)
  const rest = shownTabs.length <= 5 ? [] : overflowTabs(shownTabs)
  tabs.style.setProperty('--tab-cols', String(row.length))
  tabs.classList.toggle('has-more', rest.length > 0)
  for (const item of row) {
    const tab = el('button', current === item.id ? 'is-on' : '', item.label)
    tab.type = 'button'
    tab.dataset.panelTab = item.id
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-selected', String(current === item.id))
    tab.addEventListener('click', () => {
      showTab(item.id)
      if (item.id !== 'messages') root.querySelector('.call-ins__tabs .is-on')?.focus()
    })
    tabs.append(tab)
  }
  if (rest.length) {
    const inMore = rest.find((item) => item.id === current)
    const more = el('button', 'call-ins__more' + (inMore ? ' is-on' : ''))
    more.type = 'button'
    // while one of its tabs shows, the slot is that tab, so it reads as the open one
    more.dataset.panelTab = inMore ? inMore.id : 'more'
    more.setAttribute('role', 'tab')
    more.setAttribute('aria-selected', String(!!inMore))
    more.setAttribute('aria-haspopup', 'menu')
    const moreLabel = inMore ? t('More tabs: {tab}', { tab: inMore.label }) : t('More tabs')
    more.setAttribute('aria-label', moreLabel)
    more.title = moreLabel
    more.append(icon('more'))
    more.addEventListener('click', () =>
      showMenu(
        more,
        rest.map((item) => ({
          label: item.label,
          on: item.id === current,
          className: 'call-ins__more-tab call-tab__' + item.id,
          run: () => {
            showTab(item.id)
            root.querySelector('.call-ins__tabs .is-on')?.focus()
          }
        })),
        { align: 'end' }
      )
    )
    tabs.append(more)
  }
  const content = el('div', 'call-ins__content')
  panel.append(tabs, content)
  panels.insights = content
  renderPanel()
  return panel
}

export function showTab(id) {
  // another tab starts at its top; the transcript at its newest line
  if (id !== panelTab) scrollFor(id)
  panelTab = id
  setPanelOpen(true)
  render()
  panelTabOf(id).opened?.(panelContext())
}

// The raised hands on top of the side panel, first raised first
function handsList() {
  const list = hands()
  if (list.length === 0) return null
  const section = el('section', 'call-hands')
  section.setAttribute('aria-label', t('Raised hands'))
  const head = el('header', 'call-hands__head')
  const title = el('span', 'call-hands__title')
  title.append(icon('hand'), document.createTextNode(t('Hands raised')))
  head.append(title, el('span', 'call-hands__count', String(list.length)))
  const rows = el('ol', 'call-hands__list')
  for (const person of list) {
    const row = el('li', 'call-hands__row')
    const name = person.name || '#' + (person.tag || tagOf(person.key))
    const label = person.me ? t('{name} (you)', { name }) : name
    row.append(
      el('span', 'call-hands__n', String(person.n)),
      avatar({
        key: person.key,
        name: person.name || tagOf(person.key),
        look: person.look ?? 0,
        size: 24
      }),
      el('span', 'call-hands__name', label)
    )
    if (person.me || runsFor(person.key)) {
      const lower = el('button', 'btn btn--sm btn--quiet call-hands__lower', t('Lower'))
      lower.type = 'button'
      lower.setAttribute(
        'aria-label',
        person.me ? t('Lower your hand') : t('Lower {name}’s hand', { name: label })
      )
      lower.addEventListener('click', () => {
        if (person.me) setHand(false)
        else bus.send('call-control', { roomId, key: person.key, action: 'lower' })
      })
      row.append(lower)
    }
    rows.append(row)
  }
  section.append(head, rows)
  return section
}
