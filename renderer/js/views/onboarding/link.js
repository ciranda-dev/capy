// Signing in on a device when you already use Capy. The usual way is to link: the device that
// keeps your 24 words shows a link (Settings → Devices → Add a device), this one asks with it
// and waits, and only Accept there sends anything of the account. Recovery, the other way, is for
// when no device of yours opens Capy any more: it takes the 24 words, and warns first.
// The waiting card is one card in every state: its title and subtitle keep two lines, the stage
// tile one height, the status row two lines and the main button the width of its widest label,
// so a state change swaps words and nothing moves. No digits to compare anywhere: what a person
// checks is the type this device gives, which the other one shows (never a name; each device is
// its type and a code from its writer key, which it has only once it's in, "Mac · i1hp55",
// device-label.js).
import * as bus from '../../bus.js'
import { getMe } from '../../me.js'
import { t, lang } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import {
  h,
  card,
  stepper,
  actions,
  primaryButton,
  secondaryButton,
  hintLine,
  hintTone,
  pill
} from './dom.js'
import { deviceLinkOf, parseInvite } from '../../invite.js'
import { platformName, deviceIcon, linkView } from './linking.js'
import { deviceLabel, isCode, typeName } from '../../device-label.js'
import { clock } from '../../lock.js'

// What a device of the link is called here: the other one by its label ("Mac · i1hp55"), this one
// by its type ("iPhone"), then its label once it has a writer
export function linkLabelOf(device) {
  if (isCode(device?.code)) return deviceLabel(device)
  return typeof device?.platform === 'string' && device.platform
    ? typeName(device.platform)
    : deviceLabel(device)
}

// "iPhone · iOS": this device's type and its platform, when that says more ("Windows" alone)
export function ownKindOf(device) {
  const type = typeName(device?.platform)
  const platform = platformName(device?.platform)
  return platform && platform !== type ? type + ' · ' + platform : type
}

let rowIds = 0

// A choice that is a button: its title is its name, its line is read after it
export function choiceRow({ name, title, detail, usual = false, tag = null, onclick }) {
  const id = 'ob-choice-' + ++rowIds
  const chevron = icon('chevronRight') // turned in Arabic (icon--dir)
  chevron.classList.add('ob-choice-row__chev')
  return h(
    'button',
    {
      type: 'button',
      class: 'ob-choice-row' + (usual ? ' ob-choice-row--usual' : ''),
      'aria-labelledby': id + '-title',
      'aria-describedby': id + '-line',
      onclick
    },
    h('span', { class: 'ob-row__icon ob-row__icon--' + (usual ? 'accent' : 'quiet') }, icon(name)),
    h(
      'span',
      { class: 'ob-row__copy' },
      h('strong', { id: id + '-title' }, title, tag ? pill(tag, 'now') : null),
      h('span', { id: id + '-line' }, detail)
    ),
    chevron
  )
}

// The two ways in. still: the device was removed, so the other devices are the ones "still"
// signed in, and no way is marked as the usual one
function waysIn(ctx, { still = false } = {}) {
  const link = choiceRow({
    name: 'devices',
    title: t('Link to my account'),
    detail: still
      ? t('Use a device where you’re still signed in. Your 24 words stay where they are.')
      : t('Use a device where you’re already signed in. Your 24 words stay where they are.'),
    usual: true,
    tag: still ? null : t('Usual'),
    onclick: () => ctx.startLink()
  })
  const recovery = choiceRow({
    name: 'key',
    title: t('Recovery'),
    detail: t('Only if you can’t open Capy on any of your devices. You’ll need your 24 words.'),
    onclick: () => ctx.startRecovery()
  })
  return { element: h('div', { class: 'ob-choices' }, link, recovery), first: link }
}

// Back from Link or Recovery: to the screen that offered them
function back(ctx) {
  if (ctx.state.removed && ctx.state.erased) ctx.showRemoved()
  else ctx.startSignIn()
}

// A status row with an icon of the app's set, a title and a detail that keep two lines
function statusRow() {
  const tile = h('span', { class: 'ob-row__icon' })
  const title = h('strong', {})
  const detail = h('span', {})
  const element = h(
    'div',
    { class: 'ob-row ob-row--top', role: 'status' },
    tile,
    h('div', { class: 'ob-row__copy ob-row__copy--2' }, title, detail)
  )
  return {
    element,
    // titleText and detailText: a text, or the parts isolated() makes
    set(name, tone, titleText, detailText) {
      tile.className = 'ob-row__icon ob-row__icon--' + tone
      tile.replaceChildren(icon(name))
      title.replaceChildren(...[].concat(titleText))
      detail.replaceChildren(...[].concat(detailText))
    }
  }
}

// The seek rings, as the restore's search draws them
function seek() {
  return h(
    'div',
    { class: 'ob-seek', 'aria-hidden': 'true' },
    h('span', { class: 'ob-seek__ring' }),
    h('span', { class: 'ob-seek__ring ob-seek__ring--late' }),
    h('span', { class: 'ob-seek__dot' })
  )
}

// A device's name in a line of another script: isolated, so it never pulls the sentence
function nameOf(text) {
  return h('span', { class: 'dev-name' }, text)
}

// A sentence in the window's language (t(key) with its {placeholders} still in it) with each
// value isolated (nameOf): the parts to put in an element. The values are device names and dates
export function isolated(text, vars) {
  return String(text)
    .split(/\{(\w+)\}/)
    .map((part, i) => {
      if (i % 2 === 0) return part
      return Object.prototype.hasOwnProperty.call(vars, part) ? nameOf(String(vars[part])) : ''
    })
    .filter((part) => part !== '')
}

export function signIn(ctx) {
  const ways = waysIn(ctx)
  return {
    say: t('Already use Capy? Link this device to your account: your words stay where they are.'),
    element: card({
      head: stepper(t('Sign in · Pick a way'), { dots: ctx.dots() }),
      title: t('How do you want to sign in?'),
      subtitle: t('The usual way is to link: you keep your 24 words on one device and on paper.'),
      body: [ways.element],
      actions: actions({ back: secondaryButton(t('Back'), () => ctx.go('welcome')) })
    })
  }
}

// The device was removed from the account: it erased what it kept, and says who and when
export function removedStep(ctx) {
  const { by, at } = ctx.state.removed || {}
  const date = dateOf(at)
  const ways = waysIn(ctx, { still: true })
  return {
    say: t(
      'Another of your devices removed this one, so Capy erased your account here. Nothing else was touched.'
    ),
    element: card({
      head: stepper(t('Removed · Start again')),
      title: t('This device was removed from your account'),
      subtitle: by
        ? isolated(
            t('{name} removed it on {date}. Capy erased what it kept of your account here.'),
            {
              name: by,
              date
            }
          )
        : t(
            'Another of your devices removed it on {date}. Capy erased what it kept of your account here.',
            { date }
          ),
      twoLines: true,
      body: [ways.element],
      actions: actions({
        extras: [secondaryButton(t('Create a new identity'), () => ctx.startCreate())]
      })
    })
  }
}

// "Oct 25, 2026", in the window's language, or a dash when the time isn't one
function dateOf(time) {
  const date = new Date(Number.isFinite(time) ? time : Date.now())
  try {
    return date.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })
  } catch {
    return '—'
  }
}

// Link to my account: the link from the other device, pasted (or opened from a capy://device
// link while nobody is signed in here). Link stays off until the text is a device link
export function linkStep(ctx) {
  const { state } = ctx
  const input = h('input', {
    id: 'ob-link',
    class: 'input__control input--mono',
    type: 'text',
    inputmode: 'url',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    dir: 'ltr',
    placeholder: 'capy://device/…',
    'aria-label': t('Paste the link'),
    value: state.link || ''
  })
  const feedback = hintLine({ 'aria-live': 'polite' })
  // The standard's large field, Paste at its end; the link itself in mono and left to right
  // in every language
  const field = h('div', { class: 'input input--lg', role: 'group' }, input)
  const paste = h(
    'button',
    { class: 'btn btn--sm', type: 'button', onclick: () => pasteLink() },
    t('Paste')
  )
  field.append(paste)
  const send = primaryButton(t('Link'), () => submit())
  let busy = false

  function paint() {
    send.disabled = busy || !deviceLinkOf(input.value)
  }

  // What the text is, said only once it was pasted or Link was pressed, never while it's typed
  function judge() {
    const text = input.value.trim()
    let problem = ''
    if (text && !deviceLinkOf(text)) {
      problem = parseInvite(text)
        ? t('That’s a room invite. Open it once you’re signed in.')
        : t('That isn’t a device link.')
    }
    say(problem)
    return !problem && !!text
  }

  function say(text) {
    hintTone(feedback, text ? 'error' : '')
    field.classList.toggle('is-invalid', !!text)
    feedback.textContent = text
  }

  async function pasteLink() {
    try {
      input.value = (await navigator.clipboard.readText()).trim()
    } catch {
      input.focus()
      return
    }
    state.link = input.value
    paint()
    if (judge()) send.focus()
    else input.focus()
  }

  async function submit() {
    if (busy || !judge()) return
    const link = deviceLinkOf(input.value)
    if (!link) return
    busy = true
    paint()
    const result = await ctx.linkWith(link)
    busy = false
    paint()
    if (result?.error) {
      say(result.error)
      ctx.panel.react('oops')
      input.focus()
    }
  }

  input.addEventListener('input', () => {
    state.link = input.value
    say('')
    paint()
  })
  input.addEventListener('paste', () => {
    setTimeout(() => {
      state.link = input.value
      paint()
      judge()
    }, 0)
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      submit()
    }
  })
  paint()
  // A link the system opened Capy with is in the field already: the next step is Link
  const ready = deviceLinkOf(input.value)
  return {
    say: t(
      'Paste the link from your other device. It works once, and only after you accept it there.'
    ),
    focus: ready ? send : input,
    // A capy://device link opened while this screen is up fills the field (onboarding.js)
    fill(link) {
      input.value = link
      state.link = link
      say('')
      paint()
      send.focus()
    },
    element: card({
      head: stepper(t('Link · Step 1 of 2'), { dots: ['now', ''] }),
      title: t('Link to my account'),
      subtitle: t(
        'On your other device, open Settings → Devices → Add a device. It shows a code and a link.'
      ),
      body: [
        h('p', { class: 'ob-card__label' }, t('Paste the link')),
        field,
        feedback,
        h(
          'div',
          { class: 'ob-row' },
          h('span', { class: 'ob-row__icon ob-row__icon--accent' }, icon('shield')),
          h(
            'div',
            { class: 'ob-row__copy' },
            h('strong', {}, t('Nothing of your account travels yet.')),
            h(
              'span',
              {},
              t('Your other device asks you to accept first. The link works once, for 10 minutes.')
            )
          )
        )
      ],
      actions: actions({
        back: secondaryButton(t('Back'), () => back(ctx)),
        primary: send
      })
    })
  }
}

// What each refusal says on this device: the card's title and subtitle, the stage's icon
// and line, the status row's icon, tone, title and detail, and Capy's line. {name} is the device
// that keeps the words
function refusals(name) {
  return {
    cantreach: {
      title: t('Not linked yet'),
      subtitle: t('Your other device took the link, but the two can’t reach each other.'),
      stage: ['clock', 'off', t('Nothing came for 60 s')],
      row: [
        'alert',
        'warn',
        isolated(t('Can’t reach {name}.'), { name }),
        t('Keep Capy open on both devices, on a network.')
      ],
      say: t('Hmm, the two can’t reach each other. Same network, both open, then try again.'),
      primary: t('Try again')
    },
    declined: {
      title: t('Not linked'),
      subtitle: t('Your other device answered.'),
      stage: ['x', 'no', t('Declined')],
      row: [
        'x',
        'danger',
        isolated(t('{name} didn’t add this device.'), { name }),
        t('Nothing of the account came here. If that was a slip, make a new link there.')
      ],
      say: t('Your other device said no. If that was you by mistake, make a new link there.')
    },
    expired: {
      title: t('Not linked'),
      subtitle: t('The link ran out before it was used.'),
      stage: ['clock', 'off', t('Expired')],
      row: [
        'clock',
        'quiet',
        t('This link has expired. Make a new one on your other device.'),
        t('A link works for 10 minutes.')
      ],
      say: t('That link ran out. Ten minutes go by fast; make a new one on your other device.')
    },
    used: {
      title: t('Not linked'),
      subtitle: t('This link was already used.'),
      stage: ['x', 'off', t('Used')],
      row: [
        'alert',
        'warn',
        t('This link was already used by another device. Make a new one.'),
        t('A link works once.')
      ],
      say: t('That link was already used. Make a new one on your other device.')
    },
    two: {
      title: t('Not linked'),
      subtitle: t('Two devices used the same link, so your other device refused both.'),
      stage: ['alert', 'warn', t('Refused')],
      row: [
        'alert',
        'warn',
        t('Two devices tried to use this link. Make a new one on your other device.'),
        t('Send the new one only to this device.')
      ],
      say: t(
        'Two devices used the same link, so your other device refused both. A fresh one, sent only here, fixes it.'
      )
    },
    cancelled: {
      title: t('Not linked'),
      subtitle: t('Your other device cancelled the link.'),
      stage: ['x', 'off', t('Cancelled')],
      row: [
        'x',
        'quiet',
        t('The link was cancelled on your other device.'),
        t('Make a new one there when you’re ready.')
      ],
      say: t('The link was cancelled on your other device. Make a new one there when you’re ready.')
    },
    failed: {
      title: t('Not linked'),
      subtitle: t('Something went wrong while this device was being added.'),
      stage: ['alert', 'warn', t('Not linked')],
      row: [
        'alert',
        'warn',
        t('Something went wrong. Try again.'),
        t('Nothing of the account came here. Make a new link on your other device.')
      ],
      say: t('Something went wrong on the way. A new link from your other device starts over.')
    }
  }
}

// One card for waiting, in and not linked. status: the last link-status. Each step of the
// worker's link says itself (looking for the other device, found it, waiting for Accept there
// with the time the link has left, accepted and the account on its way, in with the rooms that
// came so far), and a wait that lasts (the worker's `slow`) what to try
export function linkWait(ctx) {
  const { state } = ctx
  // The way out sits at the start, quiet, as Skip does: the primary's place at the end stays
  // reserved while it waits (nothing moves when it shows), so Cancel isn't left floating mid-row
  const back = h('button', { class: 'btn btn--lg btn--quiet', type: 'button' })
  const backLabel = fitLabel([t('Cancel'), t('Back')])
  back.append(backLabel.element)
  const primaryLabel = fitLabel([t('Try again'), t('Paste a new link'), t('Open Capy')])
  const primary = primaryButton(primaryLabel.element, () => act())
  const stage = h('div', { class: 'stage' })
  const status = statusRow()
  const element = card({
    head: stepper(t('Link · Step 2 of 2'), { dots: ['past', 'now'] }),
    title: '',
    twoLines: true,
    body: [stage, status.element],
    actions: actions({ aside: [back], primary })
  })
  const title = element.querySelector('.ob-card__title')
  const subtitle = element.querySelector('.ob-card__subtitle')
  let shown = null // what the card shows now: 'look', 'found', 'asked', 'accepted', 'in' or a refusal
  let said = false // …and whether it says a wait is slow
  let rooms = null // the rooms on this device's list so far, once it's in (the worker's)

  back.addEventListener('click', () => {
    ctx.stopLinking()
    ctx.go('link')
  })

  function act() {
    if (shown === 'in') return ctx.enterLinked()
    if (shown === 'cantreach') {
      bus.send('retry-link')
      return
    }
    ctx.stopLinking()
    state.link = ''
    ctx.go('link')
  }

  function other() {
    const device = state.linkStatus?.other
    return device && (device.name || device.code) ? linkLabelOf(device) : t('your other device')
  }

  function setHead(label, tone = '', dots = ['past', 'now']) {
    element.firstElementChild.replaceWith(stepper(label, { dots, tone }))
  }

  // How long the link has left, as the invite says ('' for one with no end)
  function left() {
    const expires = state.linkStatus?.expires || 0
    return expires ? clock(Math.max(0, expires - Date.now())) : ''
  }

  // In: where the rooms are, with how many came so far (the worker's list as it fills)
  function inStatus(name) {
    status.set(
      'devices',
      'ok',
      isolated(t('Your rooms and messages are coming over from {name}.'), { name }),
      rooms === 1
        ? t('1 room here so far. Keep both open: they need to be open at the same time.')
        : rooms
          ? t('{count} rooms here so far. Keep both open: they need to be open at the same time.', {
              count: rooms
            })
          : t('Keep both open for a while: they need to be open at the same time.')
    )
  }

  function paint() {
    const me = getMe()
    // (on this card the account opens only through the link: an identity is it)
    const next = me ? 'in' : linkView(state.linkStatus?.state) || 'look'
    const slow = !me && state.linkStatus?.slow === true
    const changed = next !== shown || slow !== said
    shown = next
    said = slow
    const name = other()
    const own = state.linkStatus?.device || {}
    const waiting = ['look', 'found', 'asked', 'accepted'].includes(next)
    // Accepted: no way out while the account comes, unless it is slow to (then Cancel, a new link)
    back.style.visibility = next === 'in' || (next === 'accepted' && !slow) ? 'hidden' : ''
    backLabel.show(waiting ? t('Cancel') : t('Back'))
    primary.style.visibility = waiting ? 'hidden' : ''
    if (next === 'look') {
      setHead(t('Link · Step 2 of 2'))
      title.textContent = t('Looking for your other device…')
      subtitle.textContent = t('Keep Capy open on it, with Add a device on screen.')
      stage.className = 'stage'
      stage.replaceChildren(seek())
      if (slow) {
        status.set(
          'alert',
          'warn',
          t('Not found yet.'),
          t('Both need to be online, and Add a device open there. A link works for 10 minutes.')
        )
        ctx.say(t('Still looking. Is Add a device open on your other device?'))
      } else {
        status.set(
          'shield',
          'accent',
          t('Nothing of your account travels yet.'),
          t('Only Accept on your other device sends it. Capy on it asks: Add this device?')
        )
        ctx.say(
          t('I sent your request. Your other device decides: nothing comes over until it says yes.')
        )
      }
    } else if (next === 'found') {
      setHead(t('Link · Step 2 of 2'))
      title.replaceChildren(...isolated(t('Found {name}'), { name }))
      subtitle.textContent = t('Connecting to it, end to end. This takes a moment.')
      stage.className = 'stage stage--asked'
      stage.replaceChildren(
        seek(),
        h(
          'div',
          { class: 'stage__who' },
          icon(deviceIcon(state.linkStatus?.other?.platform)),
          nameOf(name)
        ),
        h('p', { class: 'stage__line' }, t('Connecting…'))
      )
      status.set(
        'shield',
        'accent',
        t('Nothing of your account travels yet.'),
        t('Only Accept on your other device sends it. Capy on it asks: Add this device?')
      )
      ctx.say(t('Found it! Connecting to {name}…', { name }))
    } else if (next === 'accepted') {
      setHead(t('Link · Step 2 of 2'), slow ? 'warn' : '')
      title.replaceChildren(...isolated(t('Accepted on {name}'), { name }))
      subtitle.textContent =
        state.linkStatus?.state === 'done'
          ? t('Your account is here. Opening it…')
          : t('Your account is coming over to this device…')
      stage.className = 'stage stage--asked'
      stage.replaceChildren(
        seek(),
        h(
          'div',
          { class: 'stage__who' },
          icon(deviceIcon(state.linkStatus?.other?.platform)),
          nameOf(name)
        ),
        h('p', { class: 'stage__line' }, t('said yes'))
      )
      if (slow) {
        status.set(
          'alert',
          'warn',
          t('This is taking longer than it should.'),
          isolated(
            t(
              'Keep Capy open on both, on a network. If nothing comes, cancel and make a new link on {name}.'
            ),
            { name }
          )
        )
        ctx.say(t('Hmm, your account is slow to come. Both open, on a network?'))
      } else {
        status.set(
          'devices',
          'accent',
          t('Keep Capy open on both devices.'),
          t('Your rooms and messages come over once this device is in.')
        )
        ctx.say(t('{name} said yes! Bringing your account over…', { name }))
      }
    } else if (next === 'asked') {
      setHead(t('Link · Step 2 of 2'))
      title.replaceChildren(...isolated(t('Accept it on {name}'), { name }))
      subtitle.textContent = t(
        'Capy there shows “Add this device?” at the top of its rooms, with what this device is.'
      )
      stage.className = 'stage stage--asked'
      stage.replaceChildren(
        seek(),
        h(
          'div',
          { class: 'stage__who' },
          icon(deviceIcon(state.linkStatus?.other?.platform)),
          nameOf(name)
        ),
        h(
          'p',
          { class: 'stage__line' },
          t('has your request'),
          // the time the link has left to be accepted there, as the invite says it
          left() ? ' · ' : '',
          left() ? h('span', { class: 'stage__time' }, t('{time} left', { time: left() })) : ''
        )
      )
      status.set(
        deviceIcon(own.platform),
        'accent',
        isolated(t('This device says it is “{device}”.'), { device: ownKindOf(own) }),
        t('That is what your other device shows. Decline there if it isn’t yours.')
      )
      ctx.say(t('{name} has it. Look for “Add this device?” at the top of its rooms.', { name }))
    } else if (next === 'in') {
      setHead(t('Link · Done'), 'ok', ['past', 'past'])
      title.textContent = me.name ? t('You’re in, {name}', { name: me.name }) : t('You’re in')
      subtitle.replaceChildren(
        ...isolated(t('This device is linked to your account. Your 24 words stayed on {name}.'), {
          name
        })
      )
      stage.className = 'stage stage--ok'
      stage.replaceChildren(
        icon('check'),
        h(
          'div',
          { class: 'stage__who' },
          nameOf(isCode(own.code) ? linkLabelOf(own) : t('This device'))
        ),
        h('p', { class: 'stage__line' }, ...isolated(t('added from {name}'), { name }))
      )
      inStatus(name)
      primaryLabel.show(t('Open Capy'))
      ctx.say(t('You’re in! Your rooms are on their way from {name}.', { name }))
      if (changed) {
        ctx.quest(1, 'done')
        ctx.quest(2, 'now')
        ctx.panel.react('happy')
      }
    } else {
      const refusal = refusals(name)[next]
      setHead(t('Link · Step 2 of 2'), 'warn')
      title.textContent = refusal.title
      subtitle.textContent = refusal.subtitle
      const [stageIcon, tone, line] = refusal.stage
      stage.className = 'stage stage--' + tone
      stage.replaceChildren(icon(stageIcon), h('p', { class: 'stage__line' }, line))
      status.set(...refusal.row)
      primaryLabel.show(refusal.primary || t('Paste a new link'))
      ctx.say(refusal.say)
      if (changed) ctx.panel.react('oops')
    }
    // A screen reader starts on the new state (its title), as each step's card does
    if (changed && shown !== null) {
      requestAnimationFrame(() => {
        if (title.isConnected) title.focus({ preventScroll: true })
      })
    }
  }

  const offStatus = bus.on('link-status', (message) => {
    if (!message || typeof message.state !== 'string') return
    state.linkStatus = message
    paint()
  })
  // the rooms on this device's list as they come over, counted, never guessed
  const offRooms = bus.on('rooms', (message) => {
    if (!Array.isArray(message?.rooms)) return
    rooms = message.rooms.filter((room) => room && typeof room === 'object' && !room.secure).length
    if (shown === 'in') inStatus(other())
  })
  // The time the link has left, while it waits for Accept there
  const ticker = setInterval(() => {
    const time = shown === 'asked' ? stage.querySelector('.stage__time') : null
    if (time && left()) time.textContent = t('{time} left', { time: left() })
  }, 1000)
  paint()
  return {
    say: '',
    // The account came: once the identity says ready, the card says you're in
    onIdentity() {
      paint()
    },
    cleanup() {
      offStatus()
      offRooms()
      clearInterval(ticker)
    },
    element
  }
}

// Recovery, the warning before any word is asked: Keet's rule, and what Capy really does
export function recoveryWarning(ctx) {
  const row = (name, tone, title, detail) =>
    h(
      'div',
      { class: 'ob-row ob-row--top' },
      h('span', { class: 'ob-row__icon ob-row__icon--' + tone }, icon(name)),
      h('div', { class: 'ob-row__copy' }, h('strong', {}, title), h('span', {}, detail))
    )
  return {
    say: t('Recovery is for when no device of yours can open Capy. Read this first; no rush.'),
    element: card({
      size: 'wide',
      head: stepper(t('Recovery · Before you start'), { dots: ctx.dots() }),
      title: t('Recovery'),
      subtitle: t(
        'Use Recovery only if you can’t open Capy on any of your devices. If you can, go back and choose Link to my account: your 24 words then stay on paper.'
      ),
      body: [
        row(
          'key',
          'accent',
          t('What it does'),
          t(
            'It signs this device in with your 24 words and keeps them here. It doesn’t sign out your other devices and doesn’t replace anything.'
          )
        ),
        row(
          'devices',
          'ok',
          t('Where your rooms come from'),
          t(
            'Another device of yours that still has your account, as soon as one is open. If none is left, you start with no rooms, and their people would have to invite you again.'
          )
        )
      ],
      actions: actions({
        aside: [secondaryButton(t('Link instead'), () => ctx.startLink())],
        back: secondaryButton(t('Back'), () => back(ctx)),
        primary: primaryButton(t('Continue to my 24 words'), () => {
          ctx.quest(0, 'done')
          ctx.go('restore')
        })
      })
    })
  }
}
