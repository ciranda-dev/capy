// HyperDHT fails a holepunch only after the peer answered, so only that blames this side's network
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { t } from '../../i18n.js'
import { rooms, roomPresence } from './state.js'
import { h } from './dom.js'

export const AFTER = 3 * 60 * 1000
const FOUND =
  /^(HOLEPUNCH_[A-Z_]+|CANNOT_HOLEPUNCH|REMOTE_NOT_HOLEPUNCH[A-Z_]*|REMOTE_ABORTED|RELAY_ABORTED)$/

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
  let since = null
  let timer = null
  let asking = false
  let told = false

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

  const later = () => setTimeout(check, 0)
  for (const type of ['peers', 'members', 'rooms']) bus.on(type, later)
  return { card }
}
