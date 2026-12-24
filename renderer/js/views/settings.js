import * as bus from '../bus.js'
import * as router from '../router.js'
import * as events from '../events.js'
import { getMe, onMe } from '../me.js'
import { t, liveWords, onLanguage, retranslate, keptTexts } from '../i18n.js'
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
import * as calendar from './settings/calendar.js'
import * as media from './settings/media.js'
import * as notes from './settings/notes.js'
import * as devices from './settings/devices.js'
import * as about from './settings/about.js'
import * as organisations from './settings/organisations.js'
import * as feedback from './settings/feedback.js'
import { confirmLogout } from './settings/logout.js'
import { guardPane } from './settings/dialog.js'

const GROUPS = liveWords(() => [
  [t('Account'), [profile, recovery, devices]],
  ['Capy Enterprise', [organisations]],
  [t('Preferences'), [network, privacy, notifications, calendar, media, notes, appearance]],
  ['Capy', [feedback, about]]
])
const TABS = GROUPS.flatMap(([, tabs]) => tabs)

let current = null
const rows = new Map()
const panels = new Map()

export function mount(root) {
  root.classList.add('settings')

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
  const orgs = rows.get(organisations.id).parentElement
  // shown only to someone in an organisation or with a join or a notice pending, as on the phone
  const showOrgs = () => (orgs.hidden = organisations.items().length === 0)
  showOrgs()
  organisations.onItems(() => {
    showOrgs()
    // the last one gone while its page is open, or was last open: Settings starts where it usually does
    if (!orgs.hidden || current !== organisations.id) return
    if (router.currentView() === 'settings') open('profile')
    else current = null
  })
  const help = rows.get(feedback.id)
  help.hidden = true
  bus.on('feedback-reports', (status) => {
    help.hidden = !status.ready
  })

  const me = el('div', 'side__me set-side__me')

  nav.append(top, list, out, me)

  const main = el('main', 'set-main')
  main.tabIndex = -1
  root.append(nav, main)

  renderMe()
  onMe(renderMe)
  myStatus.onChange(renderMe)
  // setLanguage retranslates only the page, so tabs built earlier and off it follow here
  onLanguage((now, before) => {
    const keep = keptTexts()
    for (const { panel } of panels.values()) {
      if (!panel.isConnected) retranslate(panel, before, keep)
    }
  })

  router.register('settings', {
    show(opts = {}) {
      showOrgs()
      open(opts.tab || current || 'profile', opts.intent)
    },
    hide() {
      hideTip()
      if (current) panels.get(current)?.hooks.hide?.()
    }
  })

  events.on('open-settings', (command = {}) =>
    router.go('settings', { tab: command.tab, intent: command.intent })
  )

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
    hideTip()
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
      const hooks = guardPane(tab.render)(panel, { open }) || {}
      panels.set(tab.id, { panel, hooks })
    }
    const { panel, hooks } = panels.get(tab.id)
    main.replaceChildren(panel)
    main.scrollTop = 0
    hooks.show?.(typeof intent === 'string' ? intent : undefined)
  }
}
