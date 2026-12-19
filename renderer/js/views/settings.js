// Settings: the left column speaks the chat sidebar's language (logo, grouped rows with an
// icon tile, title and one line, Log out on its own and your card at the bottom); the open tab
// speaks the onboarding's (eyebrow, big title, cards). Each tab lives in views/settings/.
import * as bus from '../bus.js'
import * as router from '../router.js'
import * as events from '../events.js'
import { getMe, onMe } from '../me.js'
import { t, liveWords } from '../i18n.js'
import { icon, CAPY_MARK } from '../ui/icons.js'
import { hideTip } from '../ui/soon.js'
import { el, tile } from './settings/ui.js'
import { meStatusButton } from './chat/status.js'
import * as myStatus from '../status.js'
import * as profile from './settings/profile.js'
import * as network from './settings/network.js'
import * as privacy from './settings/privacy.js'
import * as recovery from './settings/recovery.js'
import * as appearance from './settings/appearance.js'
import * as notifications from './settings/notifications.js'
import * as media from './settings/media.js'
import * as notes from './settings/notes.js'
import * as devices from './settings/devices.js'
import * as about from './settings/about.js'
import * as feedback from './settings/feedback.js'
import { confirmLogout } from './settings/logout.js'
import { guardPane } from './settings/dialog.js'

const GROUPS = liveWords(() => [
  [t('Account'), [profile, recovery, devices]],
  [t('Preferences'), [network, privacy, notifications, media, notes, appearance]],
  ['Capy', [feedback, about]]
])
const TABS = GROUPS.flatMap(([, tabs]) => tabs)

let current = null // the tab on screen
const rows = new Map() // tab id -> its row in the menu
const panels = new Map() // tab id -> { panel, hooks }, built the first time it opens

export function mount(root) {
  root.classList.add('settings')

  // The menu, built like the chat's sidebar
  const nav = el('nav', 'set-side')
  nav.setAttribute('aria-label', t('Settings'))

  const top = el('div', 'set-side__top')
  const logo = document.createElement('template')
  logo.innerHTML = CAPY_MARK.replace('sticker__art', 'set-side__logo')
  const back = el('button', 'btn btn--icon btn--quiet set-side__back')
  back.type = 'button'
  back.setAttribute('aria-label', t('Back to rooms'))
  back.title = t('Back to rooms (Esc)')
  back.append(icon('x'))
  back.addEventListener('click', () => router.go('main'))
  // the mark and the Beta tag, no wordmark: named as one for screen readers
  const lockup = el('span', 'lockup')
  lockup.setAttribute('role', 'img')
  lockup.setAttribute('aria-label', 'Capy ' + t('Beta'))
  lockup.append(logo.content.firstElementChild, el('span', 'lockup__beta', t('Beta')))
  top.append(lockup, back)

  const list = el('div', 'set-side__nav')
  const navRow = (tab) => {
    const row = el('button', 'set-nav')
    row.type = 'button'
    const text = el('span', 'set-nav__text')
    text.append(el('span', 'set-nav__name', tab.label()), el('span', 'set-nav__desc', tab.blurb()))
    row.append(tile(tab.navIcon, tab.tone, 'set-nav__tile'), text)
    row.addEventListener('click', () => open(tab.id))
    rows.set(tab.id, row)
    return row
  }
  for (const [label, tabs] of GROUPS) {
    const group = el('div', 'set-side__group')
    group.append(el('p', 'set-side__heading', label))
    for (const tab of tabs) group.append(navRow(tab))
    list.append(group)
  }
  // Log out sits on its own under the groups, plain to see. It opens no page: a click
  // asks "Log out?" and says what happens (settings/logout.js). Erasing lives in Privacy &
  // security, where nobody reaches it by accident
  const out = el('div', 'set-side__out')
  const leave = el('button', 'set-nav')
  leave.type = 'button'
  const leaveText = el('span', 'set-nav__text')
  leaveText.append(
    el('span', 'set-nav__name', t('Log out')),
    el('span', 'set-nav__desc', t('Your rooms stay here'))
  )
  leave.append(tile('logout', 'danger', 'set-nav__tile'), leaveText)
  leave.addEventListener('click', () => confirmLogout())
  out.append(leave)
  // Help & feedback shows once there's an inbox to send to (the maintainer runs one and
  // puts its key in package.json#capy.feedbackKey); without one, a report would wait forever
  const help = rows.get(feedback.id)
  help.hidden = true
  bus.on('feedback-reports', (status) => {
    help.hidden = !status.ready
  }) // asked for once the worker is up (app.js)

  // Your card, as at the bottom of the chat's sidebar, under Log out: the chat's own chip, with
  // the status dot on your avatar and the picker it opens
  const me = el('div', 'side__me set-side__me')

  nav.append(top, list, out, me)

  const main = el('main', 'set-main')
  main.tabIndex = -1
  root.append(nav, main)

  renderMe()
  onMe(renderMe)
  myStatus.onChange(renderMe)

  router.register('settings', {
    show(opts = {}) {
      open(opts.tab || current || 'profile', opts.intent)
    },
    hide() {
      hideTip()
      if (current) panels.get(current)?.hooks.hide?.()
    }
  })

  // ⌘, the menu bar and "Settings" buttons elsewhere. An intent for the tab, from the
  // sidebar's reminders (chat/nudges.js): 'reveal' or 'check' on Recovery words, 'lock' on Privacy
  // & security, 'add' on Devices
  events.on('open-settings', (command = {}) =>
    router.go('settings', { tab: command.tab, intent: command.intent })
  )

  // Escape goes back to the chats, unless a dialog is open (it closes itself)
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (document.querySelector('dialog[open]')) return
    router.go('main')
  })

  function renderMe() {
    const person = getMe()
    if (!person) {
      me.replaceChildren()
      return
    }
    const version = window.bridge.pkg?.().version
    me.replaceChildren(meStatusButton(person, { version }))
  }

  function open(id, intent) {
    hideTip() // a "coming soon" tip belongs to the tab it was shown on
    const tab = TABS.find((candidate) => candidate.id === id) || TABS[0]
    if (current && current !== tab.id) panels.get(current)?.hooks.hide?.()
    current = tab.id

    for (const [tabId, row] of rows) {
      const active = tabId === tab.id
      row.classList.toggle('set-nav--active', active)
      if (active) row.setAttribute('aria-current', 'page')
      else row.removeAttribute('aria-current')
    }

    if (!panels.has(tab.id)) {
      const panel = el('section', 'set-panel')
      panel.setAttribute('aria-label', tab.label())
      // A pane that can't be built says so with Try again; the other panes, and the nav, go on
      const hooks = guardPane(tab.render)(panel, { open }) || {}
      panels.set(tab.id, { panel, hooks })
    }
    const { panel, hooks } = panels.get(tab.id)
    main.replaceChildren(panel)
    main.scrollTop = 0
    hooks.show?.(typeof intent === 'string' ? intent : undefined)
  }
}
