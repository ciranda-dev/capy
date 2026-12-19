// The cards that ask, at the top of the room list: a device that used this device's link waits
// to be added, or another device of yours asks to reset its PIN. The update card's shape, above
// the search box, never over the pane or a call's stage; each comes on an event the person caused
// on their other device and keeps its place until it is answered or dismissed, so the list under
// it doesn't move meanwhile. A device's request shows here only while the Add-a-device dialog is
// closed (it shows there otherwise, never twice). No lock is asked before Accept: the open,
// unlocked app is enough. A window in the back gets a notification (main's says only "Capy"
// while locked).
import { t } from '../../i18n.js'
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { clock } from '../../lock.js'
import { h } from './dom.js'
import { attempt, listOf, numberOf, safely, textOf } from '../../safe.js'
import { onMe } from '../../me.js'
import {
  linkState,
  onLinkState,
  answer,
  isDialogOpen,
  openDeviceLink,
  askLinkState,
  askerOf,
  askerKindOf
} from '../settings/device-link.js'
import { iconOf, phaseOf, agoOf } from '../settings/device-facts.js'
import { deviceLabel, isCode } from '../../device-label.js'

const bridge = window.bridge
const MAX_ASKS = 8 // PIN resets shown at once: more than anyone's devices

// onReveal: opens the sidebar when the rail's dot is clicked
export function mountAskCards({ onReveal = () => {} } = {}) {
  const element = h('div', { class: 'ask-cards' })
  const live = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' })
  const rail = h(
    'button',
    {
      type: 'button',
      class: 'update-chip update-chip--dot rail__ask',
      hidden: true,
      'aria-label': t('A device is waiting to be added')
    },
    h('i', { class: 'update-chip__dot', 'aria-hidden': 'true' })
  )
  rail.addEventListener(
    'click',
    safely(() => {
      onReveal()
      element.querySelector('.btn')?.focus()
    })
  )

  // The device link's card: null, or the state it shows ('asked'; after Accept 'busy', 'adding' or
  // 'stuck': the new device hasn't answered for a while; or how it ended)
  let link = null
  let linkElement = null
  let notifiedLink = 0 // the link (by its end) a notification already said waits
  // The PIN resets: nonce -> { ask, state: 'asked' | 'busy' | 'approved' | 'failed', element, text }
  const resets = new Map()
  const dismissed = new Set() // nonces declined here: Decline only puts the card away
  const notifiedResets = new Set()

  function say(text) {
    if (live.textContent !== text) live.textContent = text
  }

  function away() {
    return attempt(() => document.hidden || !document.hasFocus(), false)
  }

  function notify(title) {
    if (!bridge?.notify) return
    attempt(() => bridge.notify({ title, body: '', silent: false }), null)
  }

  function card({ tile, tone = '', title, sub, from = null, line, actions, status = false }) {
    const id = 'ask-' + Math.random().toString(36).slice(2)
    const head = h(
      'div',
      { class: 'ask-card__head' },
      h('span', { class: 'ask-card__tile' + (tone ? ' ask-card__tile--' + tone : '') }, icon(tile)),
      h(
        'div',
        {},
        h('h3', { class: 'ask-card__title', id }, title),
        h('p', { class: 'ask-card__sub' }, sub)
      )
    )
    return h(
      'div',
      status
        ? { class: 'ask-card', role: 'status' }
        : { class: 'ask-card', role: 'group', 'aria-labelledby': id },
      head,
      from,
      h('p', { class: 'ask-card__line' }, line),
      h('div', { class: 'ask-card__actions' }, actions)
    )
  }

  function cardButton(text, className, onclick) {
    return h(
      'button',
      { type: 'button', class: 'btn ' + className, onclick: safely(onclick) },
      text
    )
  }

  function timeLeft(expires) {
    return clock(Math.max(0, expires - Date.now()))
  }

  // The device that used the link, as it says it is (its type, never a name)
  function saysItIs(state) {
    return h(
      'div',
      { class: 'ask-card__from' },
      icon(iconOf(state.platform)),
      h(
        'div',
        {},
        h('div', { class: 'ask-card__from-label' }, t('Says it is')),
        h('div', { class: 'ask-card__from-name dev-name' }, askerOf(state)),
        h('div', { class: 'ask-card__from-kind' }, askerKindOf(state))
      )
    )
  }

  function linkCard(state) {
    const name = askerOf(state)
    const dismiss = () => {
      link = null
      paint()
    }
    const again = () => {
      link = null
      paint()
      openDeviceLink({ fresh: true })
    }
    if (link === 'stuck') {
      // accepted, and the new device hasn't answered for a while: what to try
      return card({
        tile: 'alert',
        tone: 'warn',
        title: t('{name} hasn’t answered yet.', { name }),
        sub: t('Used your link · {time} left', { time: timeLeft(state.expires) }),
        line: t('Keep Capy open on both devices, on a network. If nothing comes, make a new link.'),
        actions: [
          cardButton(t('Dismiss'), 'btn--quiet', dismiss),
          cardButton(t('Make a new link'), 'btn--primary', again)
        ]
      })
    }
    if (link === 'asked' || link === 'busy' || link === 'adding') {
      const busy = link !== 'asked'
      const decline = cardButton(t('Decline'), 'btn--quiet', () => answer(false))
      const accept = cardButton(t('Accept'), 'btn--primary', () => {
        link = 'busy'
        paint()
        answer(true)
      })
      decline.disabled = accept.disabled = busy
      // after Accept, the step the worker is on
      const line =
        link === 'adding'
          ? t('Adding it to your account…')
          : busy
            ? t('Waiting for {name} to answer…', { name })
            : t(
                'Accept only if this is your device, asking right now. It then gets your rooms and messages.'
              )
      return card({
        tile: 'devices',
        title: t('Add this device?'),
        sub: t('Used your link · {time} left', { time: timeLeft(state.expires) }),
        from: saysItIs(state),
        line,
        actions: [decline, accept]
      })
    }
    if (link === 'added') {
      return card({
        status: true,
        tile: 'check',
        tone: 'ok',
        title: t('{name} is added.', { name }),
        sub: t('Just now'),
        line: t('Your rooms and messages are going over to it. Keep Capy open here a while.'),
        actions: [cardButton(t('Dismiss'), 'btn--quiet', dismiss)]
      })
    }
    if (link === 'two') {
      return card({
        tile: 'alert',
        tone: 'warn',
        title: t('Two devices tried to use this link.'),
        sub: t('Neither was added'),
        line: t(
          'The link doesn’t work any more. Make a new one and send it only to your own device.'
        ),
        actions: [
          cardButton(t('Dismiss'), 'btn--quiet', dismiss),
          cardButton(t('Make a new link'), 'btn--primary', again)
        ]
      })
    }
    if (link === 'declined') {
      return card({
        status: true,
        tile: 'x',
        tone: 'no',
        title: t('Declined. The link doesn’t work any more.'),
        sub: t('Just now'),
        line: t('Nothing of your account went to that device. If it was yours, make a new link.'),
        actions: [
          cardButton(t('Dismiss'), 'btn--quiet', dismiss),
          cardButton(t('Make a new link'), 'btn--primary', again)
        ]
      })
    }
    // expired or failed while the question was here
    return card({
      status: true,
      tile: link === 'expired' ? 'clock' : 'alert',
      tone: link === 'expired' ? '' : 'no',
      title:
        link === 'expired'
          ? t('Expired. This link doesn’t work any more.')
          : t('Something went wrong. Try again.'),
      sub: t('Neither device was added.'),
      line: t('Make a new one and send it only to your own device.'),
      actions: [
        cardButton(t('Dismiss'), 'btn--quiet', dismiss),
        cardButton(t('Make a new link'), 'btn--primary', again)
      ]
    })
  }

  function resetCard(entry) {
    const { ask } = entry
    if (entry.state === 'approved') {
      return card({
        status: true,
        tile: 'check',
        tone: 'ok',
        title: t('{name} can choose a new PIN.', { name: ask.name }),
        sub: t('Just now'),
        line: t('Its PIN is gone. Capy opens there and offers a new one.'),
        actions: [cardButton(t('Dismiss'), 'btn--quiet', () => forget(ask.nonce))]
      })
    }
    if (entry.state === 'failed') {
      return card({
        status: true,
        tile: 'alert',
        tone: 'no',
        title: t('Reset the PIN on {name}?', { name: ask.name }),
        sub: t('Just now'),
        line: entry.text,
        actions: [cardButton(t('Dismiss'), 'btn--quiet', () => forget(ask.nonce))]
      })
    }
    const busy = entry.state === 'busy'
    const decline = cardButton(t('Decline'), 'btn--quiet', () => {
      dismissed.add(ask.nonce)
      forget(ask.nonce)
    })
    const accept = cardButton(t('Accept'), 'btn--primary', () => {
      entry.state = 'busy'
      paint()
      bus.send('pin-reset-approve', { nonce: ask.nonce })
    })
    decline.disabled = accept.disabled = busy
    return card({
      tile: 'lock',
      title: t('Reset the PIN on {name}?', { name: ask.name }),
      sub: t('Asked {ago} · {time} left', { ago: agoOf(ask.at), time: timeLeft(ask.expires) }),
      line: t('Someone at {name} forgot its PIN. Accept only if that someone is you.', {
        name: ask.name
      }),
      actions: [decline, accept]
    })
  }

  function forget(nonce) {
    resets.delete(nonce)
    paint()
  }

  // Draws what there is; a card already there is drawn again in its place only when its state
  // changed, so the list under the cards stays where it is
  function paint() {
    const state = linkState()
    const children = []
    if (link && !isDialogOpen()) {
      const key = link + ':' + state.expires
      if (!linkElement || linkElement.dataset.key !== key) {
        linkElement = linkCard(state)
        linkElement.dataset.key = key
      }
      children.push(linkElement)
    } else {
      linkElement = null
    }
    for (const entry of resets.values()) {
      const key = entry.state + ':' + (entry.text || '')
      if (!entry.element || entry.element.dataset.key !== key) {
        entry.element = resetCard(entry)
        entry.element.dataset.key = key
      }
      children.push(entry.element)
    }
    const same =
      children.length === element.children.length &&
      children.every((child, i) => element.children[i] === child)
    if (!same) element.replaceChildren(...children)
    rail.hidden = children.length === 0
  }

  function onLink(state) {
    const phase = phaseOf(state.state)
    if (isDialogOpen()) {
      // the dialog asks instead; what this card would have said is said there
      link = null
    } else if (phase === 'asked') {
      if (link !== 'asked') say(t('A device is waiting to be added'))
      link = 'asked'
      if (away() && notifiedLink !== state.expires) {
        notifiedLink = state.expires
        notify(t('A device is waiting to be added'))
      }
    } else if (phase === 'busy') {
      if (link) {
        link = state.state === 'adding' ? 'adding' : state.slow ? 'stuck' : 'busy'
      }
    } else if (['added', 'declined', 'two', 'expired', 'failed'].includes(state.state)) {
      // How it ended, said where it was asked; two devices are said even if it wasn't asked yet
      if (link || state.state === 'two') link = state.state
    } else if (['asked', 'busy', 'adding', 'stuck'].includes(link)) {
      link = null // cancelled, or a new link: nothing waits any more
    }
    paint()
  }

  function onResets(message) {
    const asks = listOf(message?.asks)
      .slice(0, MAX_ASKS)
      .map((raw) => ({
        nonce: textOf(raw?.nonce, 64),
        // the asking device by its label (device-label.js)
        name: deviceLabel({
          name: textOf(raw?.name, 100),
          platform: textOf(raw?.platform, 20),
          code: isCode(raw?.code) ? raw.code : '',
          nickname: textOf(raw?.nickname, 40)
        }),
        at: numberOf(raw?.at, Date.now()),
        expires: numberOf(raw?.expires, 0)
      }))
      .filter((ask) => /^[0-9a-f]{64}$/.test(ask.nonce))
    const open = new Set(asks.map((ask) => ask.nonce))
    // an ask that's gone (approved on another device, or its time ran out) goes, but an answer
    // shown here stays until it is dismissed
    for (const [nonce, entry] of resets) {
      if (!open.has(nonce) && (entry.state === 'asked' || entry.state === 'busy')) {
        resets.delete(nonce)
      }
    }
    for (const ask of asks) {
      if (dismissed.has(ask.nonce)) continue
      const entry = resets.get(ask.nonce)
      if (entry) {
        entry.ask = ask
        continue
      }
      resets.set(ask.nonce, { ask, state: 'asked', element: null, text: '' })
      if (!notifiedResets.has(ask.nonce)) {
        notifiedResets.add(ask.nonce)
        say(t('A device asks to reset its PIN'))
        if (away()) notify(t('A device asks to reset its PIN'))
      }
    }
    paint()
  }

  onLinkState(onLink)
  bus.on('pin-resets', onResets)
  bus.on('pin-reset-approved', (message) => {
    const entry = resets.get(textOf(message?.nonce, 64))
    if (!entry) return
    entry.state = 'approved'
    paint()
  })
  bus.on('error', (message) => {
    if (message?.request !== 'pin-reset-approve') return
    for (const entry of resets.values()) {
      if (entry.state !== 'busy') continue
      entry.state = 'failed'
      entry.text = t(textOf(message.message, 300) || 'Something went wrong. Try again.')
    }
    paint()
  })
  // Signed in (or the window loaded again): where the link stands, and the asks open now
  onMe((me) => {
    if (!me) {
      link = null
      resets.clear()
      paint()
      return
    }
    askLinkState()
    bus.send('get-pin-resets')
  })

  // The time left, once a second, in the cards that ask
  const tick = setInterval(
    safely(() => {
      if (['asked', 'busy', 'adding', 'stuck'].includes(link)) {
        const sub = linkElement?.querySelector('.ask-card__sub')
        if (sub) {
          sub.textContent = t('Used your link · {time} left', {
            time: timeLeft(linkState().expires)
          })
        }
      }
      for (const entry of resets.values()) {
        if (entry.state !== 'asked') continue
        const sub = entry.element?.querySelector('.ask-card__sub')
        if (sub) {
          sub.textContent = t('Asked {ago} · {time} left', {
            ago: agoOf(entry.ask.at),
            time: timeLeft(entry.ask.expires)
          })
        }
      }
    }),
    1000
  )
  tick.unref?.()

  return { element, live, rail }
}
