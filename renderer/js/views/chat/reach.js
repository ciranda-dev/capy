// The truth when this device reaches nobody. A room's
// presence, its call and "online" all ride the direct links between devices, so a device whose
// network keeps every link from forming shows only you online, which reads as if everyone else
// were away. After AFTER with no connection to any device of your rooms ('peers', anyone's, an
// Invisible one's and your other devices' too) while a room has other people, the window asks the
// worker what its DHT node measured (get-network: network.js) and, only when that says something
// on this side is in the way, a quiet card in the sidebar says so once, with the one thing that
// would help, and Got it. It goes by itself as soon as a link opens. What it can say:
// - the network gives no answer (offline, or still not on the DHT): UDP is likely blocked here
// - the network loses most of what Capy sends
// - Capy found other devices and no connection to them opened since: a dial that ended in a
//   failed hole-punch or relay, which HyperDHT reaches only once the other device answered its
//   handshake (hyperdht lib/connect.js), so it was there. PEER_NOT_FOUND and the like say only that
//   nobody was (a member's device that is off, an old key), never that this side is in the way.
//   On Windows the card names the firewall; elsewhere a VPN or the network
// With the network answering and no dial failing, the people of your rooms are most likely not
// online, there's nothing to fix, and it says nothing. A secure room runs on its own network
// and is left out. Nothing here is sent anywhere, and no number on it is one nothing measured
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { t } from '../../i18n.js'
import { rooms, roomPresence } from './state.js'
import { h } from './dom.js'

export const AFTER = 3 * 60 * 1000 // ms without a link to anyone while a room has others
// HyperDHT's codes for a dial that found the other device and still didn't connect (lib/errors.js)
const FOUND =
  /^(HOLEPUNCH_[A-Z_]+|CANNOT_HOLEPUNCH|REMOTE_NOT_HOLEPUNCH[A-Z_]*|REMOTE_ABORTED|RELAY_ABORTED)$/

// The other people of the open rooms, and the connections open now to their devices
export function reachOf(list) {
  let others = 0
  let linked = 0
  for (const room of list) {
    if (!room || room.secure || room.syncing || room.refused) continue
    others += roomPresence(room).others
    linked += Number.isFinite(room.peers) && room.peers > 0 ? room.peers : 0
  }
  return { others, linked }
}

// What the card says, from the worker's network status (network.js status()), or null when
// nothing on this device is in the way. `since`: when this device last had a link. platform:
// window.bridge.platform
export function noteOf(net, since, platform) {
  if (!net || typeof net !== 'object') return null
  if (net.status === 'offline' || net.status === 'checking') {
    return {
      title: t('Capy can’t reach anyone from this network'),
      body: t(
        'This network gives Capy no answer, so nobody in your rooms can be reached from here. Some offices and hotels block the kind of traffic Capy uses.'
      ),
      help: t('Try another network, such as your phone’s hotspot.')
    }
  }
  if (net.status === 'limited' && net.reason === 'loss') {
    return {
      title: t('Capy can’t reach anyone from this network'),
      body: t(
        'This network loses most of what Capy sends, so nobody in your rooms can be reached.'
      ),
      help: t('Move closer to the Wi-Fi, or try another network.')
    }
  }
  const failures = Array.isArray(net.connections?.failures) ? net.connections.failures : []
  const failed = failures.filter(
    (one) => one && FOUND.test(one.code) && Number.isFinite(one.at) && one.at >= since
  )
  if (failed.length === 0) return null
  // a dial a relay stood by for, or the swarm's retry through one, that didn't open
  const relayed = failed.some((one) => one.relay === true || one.retry?.relay === true)
  return {
    title: t('Capy can’t connect to the people in your rooms'),
    body: relayed
      ? t('It finds other devices, but no connection to them opens, not even through the relay.')
      : t('It finds other devices, but no connection to them opens.'),
    help:
      platform === 'win32'
        ? t(
            'Check that Windows’ firewall lets Capy in: Windows Security → Firewall & network protection → Allow an app through firewall.'
          )
        : t('If a VPN is on, turn it off, or try another network.')
  }
}

export function mountReach({
  after = AFTER,
  now = Date.now,
  platform = window.bridge?.platform
} = {}) {
  const card = h('div', { class: 'side__update side__update--reach', role: 'status' })
  card.hidden = true
  let since = null // when this device last had a link, while it has none and a room has others
  let timer = null
  let asking = false
  let told = false // once in the app's run: Got it, or a link that came, puts it away for good

  function check() {
    const { others, linked } = reachOf(rooms.values())
    if (others === 0 || linked > 0) {
      since = null
      clearTimeout(timer)
      timer = null
      if (!card.hidden) {
        card.hidden = true
        told = true
      }
      return
    }
    if (since !== null || told) return
    since = now()
    timer = setTimeout(ask, after)
  }

  function ask() {
    timer = null
    if (since === null || told || asking) return
    asking = true
    const answer = bus.once('network')
    bus.send('get-network')
    answer.then((net) => {
      asking = false
      if (since === null || told) return
      const note = noteOf(net, since, platform)
      if (note) show(note)
    })
  }

  function show({ title, body, help }) {
    told = true
    const ok = h('button', { type: 'button', class: 'btn side__update-later' }, t('Got it'))
    ok.addEventListener('click', () => {
      card.hidden = true
    })
    const details = h('button', { type: 'button', class: 'btn side__update-later' }, t('Network'))
    details.addEventListener('click', () => events.emit('open-settings', { tab: 'network' }))
    card.replaceChildren(
      h('span', { class: 'side__update-title' }, title),
      h('p', { class: 'side__update-body' }, body),
      h('p', { class: 'side__update-body' }, help),
      h('div', { class: 'actions actions--fill side__update-actions' }, details, ok)
    )
    card.hidden = false
  }

  // after the chat's own listeners took the change in (the order they were added in doesn't say)
  const later = () => setTimeout(check, 0)
  for (const type of ['peers', 'members', 'rooms']) bus.on(type, later)
  return { card }
}
