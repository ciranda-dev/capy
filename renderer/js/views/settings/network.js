import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { getMe, onMe } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { fitLabel, maskOf } from '../../ui/fit.js'
import { el, append, hero, pill, panel, button } from './ui.js'
import { guardPane } from './dialog.js'
import { attempt, numberOf, safely, textOf } from '../../safe.js'
import { canCopy, copyButton, copyText } from '../../copy.js'
import { advancedNetwork, cleanNearby, nearbyOf } from './network-advanced.js'

export const id = 'network'
export const label = () => t('Network')
export const blurb = () => t('Connection and peers')
export const navIcon = 'globe'
export const tone = 0

export const render = guardPane(build)

function build(root) {
  root.classList.add('net-panel')
  let net = null
  let mode = null
  let nearby = null
  let testing = false
  let unanswered = false

  const badge = el('span', 'net-status')
  badge.append(icon('globe'))
  const top = hero({ eyebrow: t('Network'), title: '', lede: '', lead: badge })
  top.head.classList.add('net-hero')
  const lede = top.copy.querySelector('.set-hero__lede')
  const statePill = pill('')
  top.metaRow.append(statePill)

  const testLabel = fitLabel([t('Test again'), t('Testing…')])
  const test = button('', 'btn btn--primary')
  test.append(testLabel.element)
  test.title = t('Check the connection again')
  test.addEventListener('click', safely(runTest))
  const peers = stat(t('Peers connected'))
  const port = stat(t('Local port'))
  const result = el('p', 'net-test fit-line')
  const connection = panel(
    {
      title: t('Connection'),
      aside: test
    },
    append(el('div', 'net-stats'), peers.root, port.root),
    result
  )
  connection.classList.add('net-card')
  const advanced = advancedNetwork()

  const shown = new Set()
  const entries = [
    {
      id: 'ip',
      label: t('IP address'),
      about: t('Your public address, as the other DHT nodes see it.'),
      value: () => net?.ip || null
    },
    {
      id: 'key',
      label: t('Public key'),
      about: t('Your identity, from your 24 words: the same on all your devices.'),
      value: () => textOf(getMe()?.key, 200) || null
    },
    {
      id: 'dht',
      label: t('DHT public key'),
      about: t(
        'This device on the DHT, new each time Capy opens. Blind peers and relays see this one.'
      ),
      value: () => net?.dhtKey || null
    },
    {
      id: 'swarm',
      label: t('Swarm public key'),
      about: t(
        'This device in your rooms’ swarm, new each time Capy opens. The peers you connect to see this one.'
      ),
      value: () => net?.swarmKey || null
    }
  ]
  const list = el('div', 'net-keys')
  for (const entry of entries) {
    entry.row = el('div', 'net-key')
    entry.row.dataset.key = entry.id
    const info = el('div', 'net-key__info')
    const name = el('span', 'net-key__label', entry.label)
    name.title = entry.about
    entry.text = el('span', 'net-key__value mono')
    info.append(name, entry.text)
    entry.toggle = button('', 'btn btn--quiet net-key__toggle')
    entry.toggleLabel = fitLabel([t('Show'), t('Hide')])
    entry.toggle.append(icon('eye'), entry.toggleLabel.element)
    entry.toggle.addEventListener(
      'click',
      safely(() => {
        if (shown.has(entry.id)) shown.delete(entry.id)
        else shown.add(entry.id)
        paintEntry(entry)
      })
    )
    entry.copy = copyButton(() => attempt(() => entry.value() ?? '', ''), {
      label: t('Copy {name}', { name: entry.label })
    })
    entry.row.append(info, entry.copy, entry.toggle)
    list.append(entry.row)
  }
  const copyLabel = fitLabel([t('Copy all'), t('Copied'), t("Couldn't copy")])
  let copyGlyph = icon('copy')
  const copy = button('', 'btn copy-btn net-copy-all')
  copy.append(copyGlyph, copyLabel.element)
  copy.setAttribute('aria-live', 'polite')
  let copiedTimer = null
  const copied = (state) => {
    const next = icon(state === 'copied' ? 'check' : state === 'failed' ? 'x' : 'copy')
    copyGlyph.replaceWith(next)
    copyGlyph = next
    copy.classList.toggle('is-copied', state === 'copied')
    copy.classList.toggle('is-failed', state === 'failed')
    copyLabel.show(
      state === 'copied' ? t('Copied') : state === 'failed' ? t("Couldn't copy") : t('Copy all')
    )
  }
  copy.addEventListener(
    'click',
    safely(async () => {
      const ok = await copyText(attempt(details, ''))
      if (!ok && !canCopy()) return
      copied(ok ? 'copied' : 'failed')
      clearTimeout(copiedTimer)
      copiedTimer = setTimeout(
        safely(() => copied(null)),
        1600
      )
    })
  )
  const keys = panel({ title: t('Address and keys'), aside: copy }, list)
  keys.classList.add('net-card')
  const foot = el('p', 'net-foot')
  foot.append(icon('lock'), el('span', '', t('Peer to peer. These details stay on this device.')))

  root.append(top.head, connection, advanced.element, keys, foot)

  bus.on('network', (message) => {
    const next = cleanNet(message)
    if (!next) return
    net = next
    attempt(paint, null)
  })
  bus.on('bootstrap', (message) => {
    const running = message?.active?.mode
    if (!MODES.includes(running)) return
    mode = running
    nearby = cleanNearby(message.nearby)
    attempt(paint, null)
  })
  bus.on('nearby', (message) => {
    nearby = cleanNearby(message)
    attempt(paint, null)
  })
  onMe(safely(() => paintEntry(entries[1])))
  paint()

  function paint() {
    const state = stateOf(net, mode, nearby)
    top.head.dataset.status = state.tone
    top.heading.textContent = state.title
    lede.textContent = state.line
    statePill.textContent = state.pill
    statePill.className = 'chip net-state chip--' + (CHIP_TONES[state.tone] || 'accent')

    peers.value.textContent = net && net.peers !== null ? String(net.peers) : '—'
    port.value.textContent = net?.port ? String(net.port) : '—'
    attempt(paintTest, null)
    for (const entry of entries) attempt(() => paintEntry(entry), null)
  }

  function paintTest() {
    test.disabled = testing
    testLabel.show(testing ? t('Testing…') : t('Test again'))
    const last = net?.test
    const local = mode === 'nearby' || net?.status === 'nearby'
    const silent = local
      ? t('The local network didn’t answer.')
      : t('The network didn’t answer. Check your internet.')
    const done = last && last.asked !== null && last.answered !== null ? last : null
    if (testing) result.textContent = t('Checking the network…')
    else if (!done) {
      result.textContent = unanswered ? silent : ''
    } else if (done.asked === 0) result.textContent = t('Not on the network yet. Try again soon.')
    else if (done.answered === 0) result.textContent = silent
    else {
      result.textContent = local
        ? t('The local network answered.')
        : t('The network answered. You’re connected.')
    }
  }

  function paintEntry(entry) {
    const value = entry.value()
    const open = value !== null && shown.has(entry.id)
    const text = value === null ? null : spaced(entry.id, value)
    entry.text.textContent = value === null ? t('Not known yet') : open ? text : maskOf(text)
    entry.row.classList.toggle('net-key--shown', open)
    entry.text.classList.toggle('net-key__value--none', value === null)
    entry.toggle.disabled = value === null
    entry.copy.disabled = value === null
    entry.toggle.setAttribute('aria-pressed', String(open))
    entry.toggle.setAttribute(
      'aria-label',
      open ? t('Hide {name}', { name: entry.label }) : t('Show {name}', { name: entry.label })
    )
    entry.toggleLabel.show(open ? t('Hide') : t('Show'))
  }

  function runTest() {
    if (testing) return
    testing = true
    unanswered = false
    const before = net?.test?.at ?? null
    let waitTimer = null
    const finish = (late = false) => {
      clearTimeout(waitTimer)
      offNetwork()
      offError()
      testing = false
      if (late) unanswered = true
      attempt(paintTest, null)
    }
    const offNetwork = bus.on('network', (message) => {
      const next = cleanNet(message)
      if (next?.test && next.test.at !== before) finish()
    })
    const offError = bus.on('error', (message) => {
      if (message?.request === 'test-network') finish()
    })
    waitTimer = setTimeout(
      safely(() => finish(true)),
      20000
    )
    paintTest()
    bus.send('test-network')
  }

  function details() {
    const state = stateOf(net, mode, nearby)
    const known = (value) => (value === null || value === undefined ? t('Not known yet') : value)
    const lines = [
      [t('Status'), state.title + ' · ' + state.pill],
      ['DHT', net?.version ? 'v' + net.version : known(null)],
      [t('Peers connected'), net ? String(net.peers) : known(null)],
      [t('Local port'), net?.port ? net.port + ' (UDP)' : known(null)],
      [t('NAT type'), natName(net?.nat)],
      ...entries.map((entry) => [entry.label, known(entry.value())])
    ]
    return ['Capy · ' + t('Network'), ...lines.map(([name, value]) => name + ': ' + value)].join(
      '\n'
    )
  }

  return {
    show() {
      bus.send('watch-network')
      advanced.show()
      attempt(paint, null)
    },
    hide() {
      bus.send('unwatch-network')
      advanced.hide()
      shown.clear()
      for (const entry of entries) attempt(() => paintEntry(entry), null)
    }
  }
}

function cleanNet(message) {
  if (!message || typeof message !== 'object') return null
  const peers = numberOf(message.peers, null)
  const port = numberOf(message.port, null)
  const test = message.test
  const done = test && typeof test === 'object'
  return {
    status: textOf(message.status, 20),
    reason: textOf(message.reason, 20),
    relay: message.relay === true,
    version: textOf(message.version, 40),
    peers: peers !== null && peers >= 0 ? Math.floor(peers) : null,
    port: port !== null && port > 0 && port < 65536 ? Math.floor(port) : null,
    ip: textOf(message.ip, 100),
    nat: textOf(message.nat, 20),
    dhtKey: textOf(message.dhtKey, 200),
    swarmKey: textOf(message.swarmKey, 200),
    test: done
      ? {
          at: numberOf(test.at, null),
          asked: numberOf(test.asked, null),
          answered: numberOf(test.answered, null)
        }
      : null
  }
}

export function stateOf(net, mode = null, nearby = null, platform = window.bridge?.platform) {
  switch (net?.status) {
    case 'open':
      return {
        tone: 'ok',
        title: t('Connected to the network'),
        pill: t('Open network'),
        line: t('Nothing is in the way: others reach you directly.')
      }
    case 'good':
      return {
        tone: 'ok',
        title: t('Connected to the network'),
        pill: t('Direct connections'),
        line: t('Your router keeps its port, so direct connections can be punched through it.')
      }
    case 'limited':
      return {
        tone: 'warm',
        title: t('Limited'),
        pill: t('Limited network'),
        line:
          net.reason === 'nat' && !net.relay
            ? t('Some people may not be able to reach you. Rooms still work.')
            : t('Some people may take longer to reach you. Rooms still work.')
      }
    case 'nearby':
      // only the worker's own move while the internet is gone puts the public mode here
      if (mode === 'public') {
        return {
          tone: 'warm',
          title: t('No internet'),
          pill: t('Using the local network'),
          line: t(
            'Devices on this network still reach you. Capy goes back to the internet when it returns.'
          )
        }
      }
      return {
        tone: 'ok',
        title: t('On the local network'),
        pill: t('Local network only'),
        line: t('Devices on this network reach you directly, without the internet.')
      }
    case 'offline': {
      const why = nearby?.blocked || nearby?.failed ? nearbyOf(nearby, platform) : null
      if (mode !== 'nearby' && !why) {
        return {
          tone: 'danger',
          title: t('Offline'),
          pill: t('The network isn’t answering'),
          line: t('Check your internet. Messages sync when you are back.')
        }
      }
      return {
        tone: 'danger',
        title: t('Offline'),
        pill: why ? why.title : t('The local network isn’t answering'),
        line: why ? why.text : t('Check your Wi-Fi or cable. Messages sync when you are back.')
      }
    }
    default:
      return {
        tone: 'checking',
        title: t('Checking'),
        pill:
          mode === 'nearby'
            ? t('Local network only')
            : nearby
              ? t('Using the local network')
              : t('Joining the network'),
        line:
          mode === 'nearby' || nearby
            ? t('Looking for other devices on this network…')
            : t('Capy is finding its way onto the network.')
      }
  }
}

const MODES = ['public', 'private', 'nearby']
const CHIP_TONES = { ok: 'ok', warm: 'warn', danger: 'danger', checking: 'accent' }

function natName(nat) {
  if (nat === 'open') return t('None in the way')
  if (nat === 'consistent') return t('Consistent')
  if (nat === 'random') return t('Random')
  return t('Not known yet')
}

function spaced(id, value) {
  return id === 'ip' ? value : (value.match(/.{1,4}/gs) || []).join(' ')
}

function stat(name) {
  const root = el('div', 'net-stat')
  const value = el('span', 'net-stat__value')
  root.append(el('span', 'net-stat__label', name), value)
  return { root, value }
}
