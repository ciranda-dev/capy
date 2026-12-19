// The lobby while the room's Ask to join holds you, or you asked: the heading, the who line and the
// button say where your ask stands, from what this device knows
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { attempt } from '../../safe.js'
import { lobbyState, clockOf } from './ask-model.js'
import { el } from '../call.js'

export function drawAsk({ asking, state, heading, who, faces, join, askLabel }, others) {
  const hosts = attempt(() => asking.hosts(), { inCall: [], online: 0 })
  const said = lobbyState({
    phase: state.ask?.phase || 'before',
    since: state.ask?.since || 0,
    until: state.ask?.until || 0,
    now: Date.now(),
    people: others.length,
    hosts: hosts.inCall.length,
    online: hosts.online,
    heard: attempt(() => asking.heard(), false),
    unlinkedSince: attempt(() => asking.unlinkedSince(), null)
  })
  heading.textContent =
    said.heading === 'denied'
      ? t('You weren’t let in')
      : said.heading === 'waiting'
        ? t('Waiting to be let in')
        : t('Ask to join?')
  const host = hosts.inCall
  const lines = {
    oneInCall: () =>
      t('{names} is in the call. An owner or admin lets you in.', { names: names(others) }),
    inCall: () =>
      t('{names} are in the call. An owner or admin lets you in.', { names: names(others) }),
    nobody: () =>
      t(
        'Nobody is in the call yet. Your ask reaches the owner and admins who have Capy open; one of them lets you in.'
      ),
    nobodyNoHost: () =>
      t(
        'Nobody is in the call yet, and no owner or admin is online right now. You can wait, or try later.'
      ),
    oneHost: () => t('{name} can let you in.', { name: host[0] }),
    twoHosts: () => t('{first} and {second} can let you in.', { first: host[0], second: host[1] }),
    hostsInCall: () => t('An owner or admin in the call can let you in.'),
    waiting: () => t('Waiting for an owner or admin to let you in.'),
    reached: () => t('Waiting for an owner or admin to let you in. Your ask reached them.'),
    noneOnline: () => t('Waiting for an owner or admin to let you in. None is online right now.'),
    unlinked: () =>
      t('You aren’t connected to anyone in the room right now. Your ask goes again when you are.'),
    denied: () =>
      t('An owner or admin didn’t let you into this call. You can ask again in a minute.')
  }
  const words = lines[said.who]()
  if (who.textContent !== words) who.textContent = words
  drawFaces(faces, others)
  const busy = said.button === 'asking' || said.button === 'waiting'
  join.classList.toggle('is-busy', busy)
  if (busy) join.setAttribute('aria-busy', 'true')
  else join.removeAttribute('aria-busy')
  join.removeAttribute('aria-describedby')
  if (said.button === 'againIn') {
    const clock = clockOf(said.left)
    const [before, after = ''] = t('Ask again · {clock}', { clock: '\u0000' }).split('\u0000')
    join.replaceChildren(
      icon('phone'),
      document.createTextNode(before),
      el('span', 'mono lobby__clock', clock),
      document.createTextNode(after)
    )
    join.setAttribute('aria-disabled', 'true')
    join.title = t('You can ask again in {seconds} s', { seconds: said.left })
    return
  }
  const label =
    said.button === 'asking'
      ? t('Asking…')
      : said.button === 'waiting'
        ? t('Waiting…')
        : said.button === 'again'
          ? t('Ask again')
          : t('Ask to join')
  askLabel.show(label)
  if (busy) join.replaceChildren(askLabel.element)
  else join.replaceChildren(icon('phone'), askLabel.element)
  if (busy) join.setAttribute('aria-disabled', 'true')
  else join.removeAttribute('aria-disabled')
  join.removeAttribute('title')
}

export function drawFaces(faces, others) {
  faces.replaceChildren(
    ...others.slice(0, 5).map((person) =>
      avatar({
        key: person.key,
        name: person.name || person.tag,
        look: person.look ?? 0,
        size: 32
      })
    )
  )
}

export function names(people) {
  const list = people.map((person) => person.name || '#' + person.tag)
  if (list.length === 2) return t('{first} and {second}', { first: list[0], second: list[1] })
  if (list.length < 2) return list.join('')
  return t('{names} and {count} more', {
    names: list.slice(0, 2).join(', '),
    count: list.length - 2
  })
}
