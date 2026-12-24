import * as events from '../../events.js'
import * as router from '../../router.js'
import * as settings from '../../settings.js'
import { icon, CAPY_MARK } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { el, append, hero, pill, panel, rows, row, button, keys } from './ui.js'
import { hasLegal, openLegal } from '../../legal.js'
import { state as autoState, sentence, putOff, heldByCall } from '../../auto-update.js'
import { guardPane } from './dialog.js'
import { muteShortcut, shortcutNames } from '../../keys.js'
import { openLicenses } from './licenses.js'
import { attempt, numberOf, report, safely, settle, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import {
  downloading,
  downloadDetail,
  reasonText,
  moveFor,
  nextText,
  clock,
  versionOf,
  stallText,
  stallLast,
  updatedBy
} from '../../update.js'

export const id = 'about'
export const label = () => t('About')
export const blurb = () => t('Version, help, shortcuts')
export const navIcon = 'info'
export const tone = 0

export const render = guardPane(build)

events.on('open-settings', (command) => {
  if (!command?.licenses) return
  setTimeout(
    safely(() => openLicenses()),
    0
  )
})

function build(root, { open } = {}) {
  const bridge = window.bridge
  const version = attempt(() => textOf(bridge.pkg().version, 40), '')
  const mac =
    bridge.platform === 'darwin' || (navigator.platform || '').toLowerCase().startsWith('mac')
  const mod = mac ? '⌘' : 'Ctrl'
  let update = { state: 'current' }
  let auto = null

  const logo = el('span', 'about-logo')
  logo.innerHTML = CAPY_MARK
  const top = hero({
    eyebrow: t('About'),
    title: 'Capy',
    badge: pill('v' + version, 'accent', { mono: true }),
    lede: t('Private meeting rooms, with no accounts. Your 24 words are you.'),
    lead: logo
  })

  const apply = button(t('Restart to update'), 'btn btn--primary')
  apply.addEventListener('click', () => {
    update = { state: 'applying' }
    paint()
    events.emit('apply-update')
  })
  const updateRow = row({
    icon: 'download',
    tone: 1,
    title: t('Updates'),
    description: '',
    actions: [apply]
  })
  const updateSub = el('div', 'set-item__sub')
  updateRow.querySelector('.set-item__info').append(updateSub)

  let status = null
  let inCall = false
  const fact = (label, name) => {
    const value = el('dd', 'update-facts__value')
    value.dataset.fact = name
    return {
      row: append(el('div', 'update-facts__row'), el('dt', 'update-facts__label', label), value),
      value
    }
  }
  const facts = {
    version: fact(t('This version'), 'version'),
    place: fact(t('Where it is'), 'place'),
    auto: fact(t('Restarts by itself'), 'auto'),
    check: fact(t('Last check'), 'check'),
    peers: fact(t('Update’s peers'), 'peers'),
    progress: fact(t('Progress'), 'progress'),
    stall: fact(t('Download stalls'), 'stall'),
    error: fact(t('Last error'), 'error')
  }
  const factList = append(el('dl', 'update-facts'), ...Object.values(facts).map((f) => f.row))
  const placePath = el('span', 'update-facts__path mono')
  const placeSay = el('span', 'update-facts__say')
  const move = button('', 'btn update-facts__move')
  let moving = false
  move.addEventListener('click', async () => {
    if (moving || inCall) return
    moving = true
    paintFacts()
    const result = await settle(
      attempt(() => bridge.moveApp?.(), null),
      null
    )
    moving = false
    attempt(paintFacts, null)
    if (!result?.ok) placeSay.textContent = t('Capy couldn’t move itself. Try again in a moment.')
  })
  facts.place.value.append(placePath, append(el('span', 'update-facts__line'), placeSay, move))
  const autoSay = el('span', 'update-facts__auto')
  facts.auto.value.append(
    autoSay,
    el(
      'span',
      'update-facts__hint',
      t(
        'Only while the computer is idle or Capy’s window is hidden, never in a call, a transfer, a recording or a secure room.'
      )
    )
  )

  const help = el('div', 'help-grid')
  const cards = [
    {
      icon: 'sparkle',
      tone: 0,
      name: t('Show me around again'),
      sub: t('Replay the short tour of your rooms.'),
      run() {
        router.go('main')
        events.emit('start-tour')
      }
    },
    {
      icon: 'shield',
      tone: 1,
      name: t('How Capy keeps you private'),
      sub: t('What your rooms can see, and the lock.'),
      run: () => open('privacy')
    },
    {
      icon: 'key',
      tone: 2,
      name: t('Your 24 words'),
      sub: t('See them, or test your paper backup.'),
      run: () => open('recovery')
    },
    {
      icon: 'laptop',
      tone: 3,
      name: t('Your devices'),
      sub: t('Where this identity is logged in.'),
      run: () => open('devices')
    },
    ...(hasLegal
      ? [
          {
            icon: 'globe',
            tone: 4,
            name: t('Terms of Use'),
            sub: t('On Capy’s website, in your browser.'),
            run: () => openLegal('terms')
          },
          {
            icon: 'lock',
            tone: 5,
            name: t('Privacy Policy'),
            sub: t('What stays on your devices, and what peers can see.'),
            run: () => openLegal('privacy')
          }
        ]
      : []),
    {
      icon: 'document',
      tone: 0,
      name: t('Open-source licenses'),
      sub: t('What Capy includes, and the licenses it comes under.'),
      run: () => openLicenses()
    }
  ]
  for (const card of cards) {
    const item = el('button', 'help-card')
    item.type = 'button'
    const tile = el('span', 'set-tile')
    tile.dataset.tone = String(card.tone)
    tile.setAttribute('aria-hidden', 'true')
    tile.append(icon(card.icon))
    append(
      item,
      tile,
      append(
        el('span', 'help-card__copy'),
        el('span', 'help-card__name', card.name),
        el('span', 'help-card__sub', card.sub)
      ),
      append(el('span', 'help-card__arrow'), icon('chevronRight'))
    )
    item.addEventListener('click', safely(card.run))
    help.append(item)
  }

  const muteRow = shortcut(t('Mute or unmute'), t('In a call, from any app'), [])
  const paintMute = () => {
    muteRow.hidden = !muteShortcut()
    muteRow.querySelector('.set-keys').replaceWith(keys(...shortcutNames(muteShortcut())))
  }
  paintMute()
  settings.onChange('muteShortcut', paintMute)
  const shortcuts = rows(
    shortcut(t('Search rooms'), t('Jump to a room by its name'), [mod, 'K']),
    shortcut(t('Settings'), t('Open this page from anywhere'), [mod, ',']),
    shortcut(t('Back to rooms'), t('Close settings'), ['Esc']),
    shortcut(t('Mark a decision'), t('In a call, at this moment'), [mod, '⇧', 'D']),
    shortcut(t('Mark a task'), t('In a call, at this moment'), [mod, '⇧', 'T']),
    muteRow
  )

  root.append(
    top.head,
    panel({}, rows(updateRow), factList),
    panel({ title: t('Get help') }, help),
    panel({ title: t('Keyboard shortcuts') }, shortcuts),
    el('p', 'set-hint about-made', t('Made by Ciranda')),
    el(
      'p',
      'set-hint about-legal',
      t(
        '© 2026 Ciranda. Capy is open-source software under the AGPL-3.0-only. It uses libraries from the FFmpeg project under the LGPLv2.1, whose source comes with each release: see Open-source licenses.'
      )
    )
  )

  events.on('update', (next) => {
    update = attempt(() => cleanUpdate(next), update)
    attempt(paint, null)
  })
  events.on('update-status', (next) => {
    status = attempt(() => cleanStatus(next), status)
    attempt(paintFacts, null)
  })
  events.on('call-state', (call) => {
    inCall = !!call
    attempt(paintFacts, null)
  })
  events.on('auto-update', (next) => {
    auto = next
    paint()
    paintAuto()
  })
  autoState().then((next) => {
    if (next && !auto) {
      auto = next
      paint()
      paintAuto()
    }
  })
  events.emit('ask-update-status')
  attempt(paint, null)
  attempt(paintFacts, null)
  attempt(paintAuto, null)

  function paintFacts() {
    try {
      drawFacts()
    } catch (err) {
      report(err)
    }
    attempt(paint, null)
  }

  function drawFacts() {
    const s = status
    facts.version.value.textContent = 'v' + version
    const where = s?.place
    placePath.textContent = where?.path
      ? '\u200E' + where.path + '\u200E'
      : where?.kind === 'dev'
        ? t('Development build')
        : '…'
    placePath.title = where?.path || ''
    const fix = where && !where.writable ? moveFor(where.reason, where) : null
    const by = updatedBy(s)
    const store = !!by
    placeSay.textContent = !where
      ? ''
      : where.writable
        ? where.kind === 'appimage'
          ? t('This AppImage updates itself here, over the air.')
          : t('Can update itself here')
        : [reasonText(by || where.reason, { place: where }), fix?.text].filter(Boolean).join(' ')
    placeSay.classList.toggle('update-facts__say--ok', !!where?.writable || store)
    placeSay.classList.toggle('update-facts__say--warn', !!where && !where.writable && !store)
    for (const fact of [facts.check, facts.peers, facts.progress, facts.stall, facts.auto]) {
      if (store) fact.row.hidden = true
    }
    move.hidden = !fix
    move.textContent = moving ? t('Moving…') : fix?.button || ''
    move.disabled = moving || inCall
    move.title = inCall ? t('After your call') : ''
    facts.check.value.textContent = !s?.checkedAt
      ? t('Not yet')
      : s.nextCheckAt && s.nextCheckAt > Date.now()
        ? t('{time} · next at {next}', { time: clock(s.checkedAt), next: clock(s.nextCheckAt) })
        : clock(s.checkedAt)
    facts.peers.value.textContent = !s
      ? '…'
      : s.peers === 1
        ? t('Connected to 1 peer')
        : s.peers > 1
          ? t('Connected to {count} peers', { count: s.peers })
          : s.peersAt
            ? t('None now · last seen at {time}', { time: clock(s.peersAt) })
            : t('Not found yet')
    facts.progress.value.textContent = progressText(s)
    facts.stall.value.textContent = !s ? '…' : stallText(s.stall) || stallLast(s.stall?.last)
    facts.stall.value.classList.toggle('update-facts__value--warn', !!s?.stall?.stalled)
    facts.error.value.textContent = s?.error
      ? s.error.at
        ? t('{time} · {reason}', { time: clock(s.error.at), reason: reasonText(s.error.reason) })
        : reasonText(s.error.reason)
      : t('None')
    facts.error.value.classList.toggle('update-facts__value--warn', !!s?.error)
  }

  function paintAuto() {
    const a = auto
    facts.auto.row.hidden = a?.why === 'windows' || !!updatedBy(status)
    const ago = ['', t('Not before {time} · put off once'), t('Not before {time} · put off twice')]
    const nodes =
      a?.phase === 'countdown'
        ? [t('In {seconds} s', { seconds: Math.ceil((a.left || 0) / 1000) })]
        : a?.phase === 'applying'
          ? [t('Restarting…')]
          : heldByCall(a)
            ? [t('After your call')]
            : putOff(a)
              ? sentence(ago[a.postponed] || t('Not before {time} · put off three times'), {
                  time: clock(a.dueAt)
                })
              : a?.phase === 'due'
                ? [t('Waiting for a quiet moment')]
                : a?.phase === 'waiting' && a.dueAt
                  ? sentence(t('At a quiet moment after {time}'), { time: clock(a.dueAt) })
                  : [t('At a quiet moment, 2 h after an update is ready')]
    autoSay.replaceChildren(...nodes)
  }

  function progressText(s) {
    if (!s) return '…'
    if (s.stall?.stalled) return stallText(s.stall)
    if (s.state === 'updating') {
      return s.progress?.percent > 0
        ? t('Downloading {version} · {percent}%', {
            version: versionOf(s.next) || t('an update'),
            percent: s.progress.percent
          })
        : t('Downloading an update…')
    }
    if (s.state === 'ready') return t('{version} ready to install', { version: versionOf(s.next) })
    if (s.state === 'applying') return t('Installing {version}…', { version: versionOf(s.next) })
    if (s.state === 'installed') {
      return t('{version} installed, restarting', { version: versionOf(s.next) })
    }
    if (s.state === 'failed') {
      return [reasonText(s.error?.reason), nextText(s.error?.reason, s)].filter(Boolean).join(' ')
    }
    if (s.held) return reasonText(s.held.reason, { place: s.place, ...s.held })
    if (s.enabled === false) return t('Updates off')
    if (upToDate(s)) return t('Up to date')
    if (newerOut(s)) return t('{version} is out', { version: versionOf(s.latest.version) })
    return s.checkedAt ? t('No update peers found yet') : t('Not checked yet')
  }

  function paint() {
    const by = updatedBy(status)
    if (by && update.state === 'current') {
      updateSub.textContent = reasonText(by, { place: status.place })
      updateSub.classList.remove('set-item__sub--error')
      apply.hidden = true
      top.metaRow.replaceChildren()
      return
    }
    const shown =
      update.state !== 'current'
        ? update
        : status?.state === 'failed' && status.error
          ? { state: 'failed', reason: status.error.reason, retryAt: status.retryAt }
          : status?.held
            ? { state: 'held', ...status.held }
            : update
    const known = upToDate(status)
    const line = {
      current: currentLine(status),
      updating: [downloading(update), downloadDetail(update, { peers: true })]
        .filter(Boolean)
        .join(' · '),
      ready: t('An update is ready.'),
      applying: t('Updating…'),
      failed: [
        reasonText(shown.reason, { place: status?.place, ...shown }),
        nextText(shown.reason, shown)
      ]
        .filter(Boolean)
        .join(' '),
      held: reasonText(shown.reason, { place: status?.place, ...shown })
    }[shown.state]
    if (shown.state === 'ready' && auto?.phase === 'waiting' && auto.dueAt) {
      updateSub.replaceChildren(
        ...sentence(
          t(
            'An update is ready. Left alone, Capy restarts by itself at a quiet moment after {time}.'
          ),
          { time: clock(auto.dueAt) }
        )
      )
    } else {
      updateSub.textContent = line || ''
    }
    updateSub.classList.toggle(
      'set-item__sub--error',
      shown.state === 'failed' || shown.state === 'held'
    )
    apply.hidden = update.state !== 'ready' && update.state !== 'applying'
    apply.disabled = update.state === 'applying'
    top.metaRow.replaceChildren(
      update.state === 'ready' || update.state === 'applying'
        ? pill(t('Update ready'), 'accent')
        : shown.state === 'failed'
          ? pill(t('Update failed'), 'warm')
          : shown.state === 'held'
            ? pill(t('Update waiting'), 'warm')
            : known
              ? pill(t('Up to date'), 'ok')
              : newerOut(status)
                ? pill(t('{version} is out', { version: versionOf(status.latest.version) }))
                : pill(status?.enabled === false ? t('Updates off') : t('Not checked yet'))
    )
  }
}

export function upToDate(status) {
  return (
    !!status &&
    status.enabled !== false &&
    !!status.latest?.at &&
    !!status.latest.version &&
    status.latest.newer === false
  )
}

function newerOut(status) {
  return !!status && status.enabled !== false && status.latest?.newer === true
}

function currentLine(status) {
  if (status?.enabled === false) return t('Updates are off in this copy of Capy.')
  if (upToDate(status)) return t('Up to date. New versions arrive by themselves.')
  if (newerOut(status)) {
    return t('Version {version} is out. Capy downloads it by itself.', {
      version: versionOf(status.latest.version)
    })
  }
  if (status?.checkedAt) return t('No update peers found yet. Capy keeps looking by itself.')
  return t('Not checked yet. Capy looks for new versions by itself.')
}

function shortcut(name, sub, combo) {
  return row({ title: name, description: sub, actions: [keys(...combo)] })
}

const STATES = new Set(['current', 'updating', 'ready', 'applying', 'installed', 'failed', 'held'])

function timeOf(value) {
  const at = numberOf(value, 0)
  return at > 0 && !Number.isNaN(new Date(at).getTime()) ? at : null
}

function objectOf(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

function cleanPlace(raw) {
  const place = objectOf(raw)
  if (!place) return null
  return {
    kind: textOf(place.kind, 20),
    path: textOf(place.path, 500),
    writable: !!place.writable,
    reason: textOf(place.reason, 40)
  }
}

export function cleanUpdate(raw) {
  const next = objectOf(raw)
  if (!next) return { state: 'current' }
  return {
    state: STATES.has(next.state) ? next.state : 'current',
    percent: Math.min(100, Math.max(0, numberOf(next.percent, 0))),
    bytes: Math.max(0, numberOf(next.bytes, 0)),
    total: Math.max(0, numberOf(next.total, 0)),
    speed: Math.max(0, numberOf(next.speed, 0)),
    reason: textOf(next.reason, 40),
    retryAt: timeOf(next.retryAt),
    version: textOf(next.version, 40)
  }
}

export function cleanStatus(raw) {
  const status = objectOf(raw)
  if (!status) return null
  const progress = objectOf(status.progress)
  const error = objectOf(status.error)
  const held = objectOf(status.held)
  const stall = objectOf(status.stall)
  const last = objectOf(stall?.last)
  const latest = objectOf(status.latest)
  const chain = objectOf(status.chain)
  return {
    enabled: status.enabled !== false,
    state: textOf(status.state, 20),
    version: textOf(status.version, 40),
    next: textOf(status.next, 40),
    latest:
      latest && timeOf(latest.at)
        ? {
            version: textOf(latest.version, 40),
            at: timeOf(latest.at),
            newer: latest.newer === true ? true : latest.newer === false ? false : null
          }
        : null,
    chain: chain
      ? {
          state: textOf(chain.state, 20),
          version: textOf(chain.version, 40),
          why: textOf(chain.why, 20)
        }
      : null,
    place: cleanPlace(status.place),
    progress: progress ? { percent: Math.min(100, numberOf(progress.percent, 0)) } : null,
    checkedAt: timeOf(status.checkedAt),
    nextCheckAt: timeOf(status.nextCheckAt),
    peers: Math.max(0, Math.floor(numberOf(status.peers, 0))),
    peersAt: timeOf(status.peersAt),
    retryAt: timeOf(status.retryAt),
    error: error ? { at: timeOf(error.at), reason: textOf(error.reason, 40) } : null,
    held: held
      ? {
          reason: textOf(held.reason, 40),
          version: textOf(held.version, 40),
          from: textOf(held.from, 40),
          min: textOf(held.min, 20)
        }
      : null,
    stall: stall
      ? {
          stalled: stall.stalled === true,
          retryAt: timeOf(stall.retryAt),
          step: textOf(stall.step, 20),
          last:
            last && timeOf(last.since)
              ? {
                  worked: textOf(last.worked, 20),
                  seconds: Math.max(0, numberOf(last.seconds, 0)),
                  since: timeOf(last.since)
                }
              : null
        }
      : null
  }
}
