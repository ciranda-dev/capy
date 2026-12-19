// New room, the way chat apps do it: the sidebar's + opens a small menu (Create a room / Join a room), and each opens a compact dialog. A join can take a while (a member's Capy lets you in by itself, once one is online), so it goes on in the background: the sidebar shows a "Joining…" row (where the room will land) until the room comes or the invite fails, and the dialog tucks itself into that row after a few seconds of waiting, or when you pick Wait in the background (Close and Esc put it away too). How it ends then depends on you: if you haven't used the app since, it ends as the dialog would have (the room opens, or the dialog comes back saying why it didn't); if you have, a line at the bottom says so and the room's row lights up, so nothing pulls you out of what you're doing.
// An invite of a room you're in opens that room, saying so. The "Joining…" row's menu (a right-click, or the keyboard's menu key) calls the join off, which leaves nothing behind; one nobody let in for 10 minutes says so on its row, and can still be called off.
import * as bus from '../../bus.js'
import * as router from '../../router.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { lookOf } from '../../ui/avatar.js'
import { select as uiSelect } from '../../ui/select.js'
import { t, rtl } from '../../i18n.js'
import { h, personAvatar } from './dom.js'
import { showMenu } from './popups.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { chat } from './state.js'
import { PROTECTS_SCREEN } from './secure.js'
import { checkInvite } from '../../invite.js'
import { TEXT } from '../../limits.js'
import { limitField, maxLengthOf } from '../../ui/limit.js'

const TUCK_AFTER = 10 * 1000 // ms a join waits with its dialog up before it goes to the background
const TUCK_MS = 240 // the dialog flying into its row
const OUTCOME_MS = 8000 // how long the line that says a join in the background failed stays
const STILL_AFTER = 10 * 60 * 1000 // ms a join waits before its row says it still does

let openRoom = null
let refresh = null
let flash = () => {}
let createDialog = null // { modal, fail(message) } while a create dialog is up
let joinDialog = null // { modal, showForm(invite, error), showWaiting() } while a join dialog is up
let tuckTimer = null
let stopWatching = null // while a join waits in the background: stops noticing you use the app
let stillTimer = null
const joinedWith = new Map() // invite -> the room a join with it ended in

// callbacks: { openRoom(room), refresh(), flash(key) }. refresh redraws the sidebar and the empty state; flash lights a row of it ('pending' or a room id)
export function mountNewRoom(callbacks) {
  openRoom = callbacks.openRoom
  refresh = callbacks.refresh
  flash = callbacks.flash || flash
}

export function openNewRoomMenu(anchor) {
  showMenu(
    anchor,
    [
      {
        icon: 'plus',
        label: t('Create a room'),
        description: t('Name it, then invite people'),
        run: () => openCreate()
      },
      {
        icon: 'shield',
        label: t('Create a secure room'),
        description: t('For 2 to 16 people, erased when its call ends'),
        run: () => openCreate({ secure: true })
      },
      {
        icon: 'link',
        label: chat.joining ? t('Joining a room…') : t('Join a room'),
        description: chat.joining
          ? t('Waiting for a member’s Capy to let you in')
          : t('Paste an invite you got'),
        run: () => openJoin()
      }
    ],
    // In the rail the + sits on the start edge: open beside it, not over the rooms
    anchor.closest('.rail')
      ? {
          rich: true,
          ...(rtl
            ? { endX: anchor.getBoundingClientRect().left - 10 }
            : { x: anchor.getBoundingClientRect().right + 10 }),
          y: anchor.getBoundingClientRect().top
        }
      : { rich: true }
  )
}

// How many people a secure room holds at most (16, workers/lib/secure.js), and at most for an older app
const SECURE_MOST = 16
const SECURE_OLDER = 8

// a secure room: how many people it holds, and when it's erased
export function openCreate({ secure = false } = {}) {
  const preview = h('span', { class: 'create__preview', 'aria-hidden': 'true' })
  const input = h('input', {
    class: 'input',
    id: 'create-name',
    type: 'text',
    placeholder: t('e.g. Weekly sync'),
    autocomplete: 'off',
    autofocus: true
  })
  const error = h('p', { class: 'input-hint is-invalid modal__error', role: 'alert' })
  // a room's name is 64 at most, as every device's apply takes it: said near it and past it
  const limitLine = h('span', {})
  const held = limitField(input, TEXT.roomName, limitLine)
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const create = h(
    'button',
    { type: 'submit', class: 'btn btn--primary', disabled: true },
    t('Create room')
  )
  // A secure room's choice: how many people, 2 by default (only you and one other), 16 at most. It is always erased for everyone when its call ends, and in any case after a day (the worker's default); until then it stays on its members' devices, restarts included
  const capacity = uiSelect({
    id: 'create-capacity',
    label: t('Maximum people'),
    className: 'input input--select',
    options: Array.from({ length: SECURE_MOST - 1 }, (_, i) => i + 2).map((n) => ({
      value: String(n),
      label: n === 2 ? t('2 people: you and one other') : t('{count} people', { count: n })
    })),
    value: '2'
  })
  // more than 8 only with a Capy that holds it, on every member's computer (the worker's secure.js mayJoin); the line keeps its place whatever is picked, shown only past 8
  const older = h(
    'p',
    { class: 'input-hint create__older' },
    t('More than 8 people: everyone in it needs Capy 1.0.15 or later. An older Capy is refused.')
  )
  const showOlder = () => {
    older.style.visibility = Number(capacity.value) > SECURE_OLDER ? 'visible' : 'hidden'
  }
  capacity.addEventListener('change', showOlder)
  showOlder()
  const secureFields = secure
    ? h(
        'div',
        { class: 'create__secure' },
        h('label', { class: 'input-label', for: 'create-capacity' }, t('Maximum people')),
        capacity,
        older,
        h(
          'p',
          { class: 'input-hint' },
          // each device erases it on its own: as it hears the call ended, or when it opens again
          // once its day is up; and the system is asked, not made, to keep it out of captures
          t('Each device in it erases it as soon as it hears that its call ended.') +
            ' ' +
            t(
              'Until then it stays on those devices, restarts included; a device that was off erases it when it next opens, once a day has passed. Nothing is kept but the chat: no files, recordings, transcripts or notes.'
            ) +
            ' ' +
            (PROTECTS_SCREEN
              ? t(
                  'Capy asks the system to keep it out of screenshots and recordings; an app that ignores the request can still capture it.'
                )
              : t('This system can’t keep it out of screenshots.')) +
            ' ' +
            t('Someone in it can still photograph their screen.')
        )
      )
    : null
  const form = h(
    'form',
    { class: 'modal__form' },
    modalHead(
      secure ? t('Create a secure room') : t('Create a room'),
      secure
        ? t('For the people you let in and nobody else, erased when its call ends.')
        : t('A private meeting room: only people you invite can join and read it.')
    ),
    h('label', { class: 'input-label', for: 'create-name' }, t('Room name')),
    h('div', { class: 'create__row' }, preview, input),
    limitLine,
    secureFields,
    error,
    modalActions(cancel, create)
  )

  const paint = () => {
    const name = input.value.trim()
    preview.replaceChildren(
      name
        ? personAvatar({ name, look: lookOf(name), size: 44 })
        : personAvatar({ name: '?', size: 44, dark: true })
    )
    create.disabled = !name || chat.creating || !held.ok()
    error.textContent = ''
  }
  input.addEventListener('input', paint)
  paint()

  const modal = new Modal({
    label: t('Create a room'),
    onClose: () => {
      createDialog = null
    }
  })
  cancel.addEventListener('click', () => modal.close())
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const name = input.value.trim()
    if (!name || chat.creating || !held.ok()) return
    chat.creating = true
    input.disabled = true
    create.disabled = true
    create.textContent = t('Creating…')
    if (!secure) {
      bus.send('add-room', { name })
      return
    }
    bus.send('add-room', {
      name,
      secure: true,
      capacity: Number(capacity.value)
    })
  })
  createDialog = {
    modal,
    fail(message) {
      input.disabled = false
      create.textContent = t('Create room')
      paint()
      error.textContent = message
      input.focus()
    }
  }
  modal.open(form)
}

// prefill: an invite to put in the field; failure: why it didn't work, when it comes back
export function openJoin(prefill = '', failure = '') {
  const modal = new Modal({
    label: t('Join a room'),
    onClose: () => {
      clearTimeout(tuckTimer)
      if (joinDialog?.modal === modal) joinDialog = null
      if (!chat.joining) return
      toBackground()
      // The focus goes back where it was; if that's gone, to the row the join is now
      if (!document.activeElement || document.activeElement === document.body) {
        pendingRow()?.focus({ preventScroll: true })
      }
    }
  })

  function showForm(invite = prefill, failure = '') {
    untuck(modal)
    const input = h('input', {
      class: 'input input--mono',
      id: 'join-invite',
      type: 'text',
      placeholder: t('Paste the invite here'),
      // what the field reads an invite out of (invite.js); longer is no invite, as it says
      maxlength: String(maxLengthOf(TEXT.join)),
      autocomplete: 'off',
      spellcheck: 'false',
      autofocus: true
    })
    input.value = invite
    const hint = h('p', { class: 'input-hint modal__hint' })
    const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
    const join = h(
      'button',
      { type: 'submit', class: 'btn btn--primary', disabled: true },
      t('Join room')
    )
    const form = h(
      'form',
      { class: 'modal__form' },
      modalHead(
        t('Join a room'),
        t('Paste the invite someone sent you. You’re in as soon as a member’s Capy is online.')
      ),
      h('label', { class: 'input-label', for: 'join-invite' }, t('Invite')),
      input,
      hint,
      modalActions(cancel, join)
    )

    // The invite as typed, or in a pasted capy:// link (renderer/js/invite.js)
    const check = (strict = false) => {
      const { invite, state, count, total } = checkInvite(input.value)
      join.disabled = !invite
      input.classList.toggle('is-invalid', state === 'alphabet' || (strict && !invite))
      if (state === 'empty') {
        hint.className = 'input-hint modal__hint'
        hint.textContent = t('Capy invites are 106 letters and digits, or 112 for a secure room.')
      } else if (state === 'alphabet') {
        hint.className = 'input-hint is-invalid modal__hint'
        hint.textContent = t("That isn't a Capy invite: it has characters invites never use.")
      } else if (state === 'length') {
        hint.className = strict ? 'input-hint is-invalid modal__hint' : 'input-hint modal__hint'
        hint.textContent = t('{count} of {total} characters. Check you copied all of it.', {
          count,
          total
        })
      } else {
        hint.className = 'input-hint is-ok modal__hint'
        hint.textContent = t('Looks like an invite.')
      }
      return invite
    }
    input.addEventListener('input', () => check())
    cancel.addEventListener('click', () => modal.close())
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const value = check(true)
      if (!value || chat.joining) return
      startJoin(value)
      showWaiting()
    })
    check()
    if (failure) {
      hint.className = 'input-hint is-invalid modal__hint'
      hint.textContent = failure
      input.classList.add('is-invalid')
    }
    modal.setContent(form)
  }

  function showWaiting() {
    const close = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Close'))
    const background = h(
      'button',
      { type: 'button', class: 'btn btn--primary', autofocus: true },
      t('Wait in the background')
    )
    close.addEventListener('click', () => modal.close())
    background.addEventListener('click', () => tuck(modal))
    modal.setContent(
      h(
        'div',
        { class: 'modal__form' },
        modalHead(t('Join a room')),
        h(
          'div',
          { class: 'join-wait', role: 'status' },
          h('span', { class: 'spinner', 'aria-hidden': 'true' }),
          h(
            'div',
            {},
            h('p', { class: 'join-wait__title' }, t('Waiting for a member’s Capy to let you in…')),
            h(
              'p',
              { class: 'join-wait__text' },
              t(
                'Anyone already in the room can do it, as soon as they’re online. You can close this: the room shows up in your list when you’re in.'
              )
            )
          )
        ),
        modalActions(close, background)
      )
    )
    // Nobody let you in yet: the dialog gets out of the way by itself
    untuck(modal)
    tuckTimer = setTimeout(() => tuck(modal), TUCK_AFTER)
  }

  joinDialog = { modal, showForm, showWaiting }
  modal.open()
  stopWatching?.() // the join, if one waits, is in front again
  if (chat.joining) showWaiting()
  else showForm(prefill, failure)
}

function startJoin(invite) {
  chat.joining = { invite, since: Date.now() }
  bus.send('join-room', { invite })
  // Its row says when it has waited long (stillWaiting): drawn again then
  clearTimeout(stillTimer)
  stillTimer = setTimeout(() => refresh(), STILL_AFTER)
  refresh()
}

// An invite card's Join (invitecard.js): the dialog's join, in the background from the start.
// While another join waits, its dialog shows instead
export function joinFromCard(invite) {
  if (chat.joining) return openJoin()
  startJoin(invite)
  toBackground()
}

export function roomJoinedWith(invite) {
  return joinedWith.get(invite)
}

// a capy:// link the system opened Capy with: the Join dialog with its invite in the field, for the person to press Join (a link never joins by itself); one that holds no invite says so there. A join that already waits shows its dialog, as Join a room does then
export function openInviteLink(link) {
  const { invite } = checkInvite(link)
  const prefill = invite || String(link).slice(0, 300)
  const failure = invite ? '' : t("That isn't a Capy invite: it has characters invites never use.")
  if (chat.joining) openJoin()
  else if (joinDialog) joinDialog.showForm(prefill, failure)
  else openJoin(prefill, failure)
}

// The visible "Joining…" row: the room list's, or the rail's when the sidebar is collapsed
function pendingRow() {
  return [...document.querySelectorAll('#sidebar [data-pending]')].find(
    (element) => element.offsetParent !== null
  )
}

// The waiting dialog flies into its row in the room list, which lights up
function tuck(modal) {
  clearTimeout(tuckTimer)
  if (!modal.isOpen || !chat.joining) return
  const done = () => {
    modal.close()
    flash('pending')
  }
  const row = pendingRow()
  if (!row || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return done()
  const from = modal.dialog.getBoundingClientRect()
  const to = row.getBoundingClientRect()
  const x = to.left + to.width / 2 - (from.left + from.width / 2)
  const y = to.top + to.height / 2 - (from.top + from.height / 2)
  modal.dialog.style.setProperty('--tuck-x', x + 'px')
  modal.dialog.style.setProperty('--tuck-y', y + 'px')
  modal.overlay.classList.add('modal-overlay--tucking')
  tuckTimer = setTimeout(done, TUCK_MS)
}

// The dialog stays (it shows something new): no tuck on its way
function untuck(modal) {
  clearTimeout(tuckTimer)
  modal.overlay.classList.remove('modal-overlay--tucking')
}

// The join waits in the background: from now on, does the person use the app?
function toBackground() {
  stopWatching?.()
  const joining = chat.joining
  joining.touched = false
  joining.from = chat.current
  const kinds = ['pointerdown', 'keydown', 'wheel']
  const onUse = (event) => {
    if (!event.isTrusted) return
    joining.touched = true
    stop()
  }
  const stop = () => {
    for (const kind of kinds) document.removeEventListener(kind, onUse, true)
    if (stopWatching === stop) stopWatching = null
  }
  for (const kind of kinds) document.addEventListener(kind, onUse, { capture: true, passive: true })
  stopWatching = stop
}

// Nothing happened since the join went to the background: same room, same screen, no click,
// key or scroll. It can end as the dialog would have
function untouched(joining) {
  return !joining.touched && joining.from === chat.current && router.currentView() === 'main'
}

function endJoin() {
  const joining = chat.joining
  chat.joining = null
  stopWatching?.()
  clearTimeout(stillTimer)
  return joining
}

// the join is called off, from its row's menu: the worker stops its pairing and purges what it opened, so nothing of it is left, and the row goes
export function cancelJoin() {
  const joining = endJoin()
  if (!joining) return
  bus.send('cancel-join', { invite: joining.invite })
  joinDialog?.modal.close()
  refresh()
}

// The join has waited 10 minutes and nobody let it in yet
export function stillWaiting() {
  return chat.joining !== null && Date.now() - chat.joining.since >= STILL_AFTER
}

// the invite was of a room you're in (the worker says so instead of joining it again): that room opens, as a join that landed would, and says you're in it already. When the room had refused this device and has let it back in (`rejoined`), it says you're back instead
export function alreadyIn(room, rejoined = false) {
  const joining = endJoin()
  if (joining) joinedWith.set(joining.invite, room.id)
  refresh()
  const notice = rejoined
    ? t('You’re back in {room}', { room: room?.name || t('this room') })
    : t('You’re already in this room')
  if (joinDialog || !joining || untouched(joining)) {
    joinDialog?.modal.close()
    openRoom(room)
    toast(notice)
    return
  }
  flash(room.id)
  toast(notice, { action: { label: t('Open'), run: () => openRoom(room) } })
}

// The worker's 'rooms' list grew: a pending create or join has landed. Returns true when
// it opened the room.
export function roomsAdded(added) {
  if (added.length === 0) return false
  const room = added[added.length - 1]
  if (chat.creating) {
    chat.creating = false
    createDialog?.modal.close()
    openRoom(room)
    return true
  }
  if (chat.joining) {
    const joining = endJoin()
    joinedWith.set(joining.invite, room.id)
    refresh()
    if (joinDialog) {
      joinDialog.modal.close()
      openRoom(room)
    } else if (untouched(joining) || (router.currentView() === 'main' && !chat.current)) {
      openRoom(room) // nothing to pull you out of
    } else {
      flash(room.id)
      toast(t("You're in {room}", { room: room.name }), {
        action: { label: t('Open'), run: () => openRoom(room) }
      })
    }
    return true
  }
  return false
}

// What a secure room says when it won't let you in, as the worker words it
const REFUSALS = ['This room is full', 'This invite has expired', 'The room refused this invite']

// The worker refused a create or a join
export function failed(request, reason = '') {
  if (request === 'add-room' && chat.creating) {
    chat.creating = false
    if (createDialog) createDialog.fail(t("Couldn't create the room. Try again."))
    else toast(t("Couldn't create the room"))
  }
  if (request === 'join-room' && chat.joining) {
    const joining = endJoin()
    const { invite } = joining
    refresh()
    const message = REFUSALS.includes(reason)
      ? t('{reason}. Ask whoever invited you for a new invite.', { reason: t(reason) })
      : t("That invite doesn't work. Ask for a new one, or check you pasted all of it.")
    const retry = { label: t('Try again'), run: () => openJoin(invite) }
    if (joinDialog) joinDialog.showForm(invite, message)
    else if (untouched(joining)) openJoin(invite, message)
    else toast(t("Couldn't join the room"), { action: retry, duration: OUTCOME_MS })
  }
}

// The sidebar's pending row while a join waits. Once it has waited long it says so, in the same one line (it cuts off, it never wraps) and the same mark (a clock where the spinner was), so the row keeps its size
export function pendingJoinRow() {
  if (!chat.joining) return null
  const still = stillWaiting()
  const row = h(
    'button',
    {
      type: 'button',
      class: 'room-row room-row--pending' + (still ? ' room-row--still' : ''),
      dataset: { pending: 'join' }
    },
    h(
      'span',
      { class: 'room-row__pending-mark', 'aria-hidden': 'true' },
      still ? icon('clock') : h('span', { class: 'spinner' })
    ),
    h(
      'span',
      { class: 'room-row__text' },
      h('span', { class: 'room-row__name' }, t('Joining…')),
      h(
        'span',
        { class: 'room-row__preview' },
        still
          ? t('Still waiting for a member to let you in')
          : t('Waiting for a member’s Capy to let you in')
      )
    )
  )
  row.addEventListener('click', () => openJoin())
  return h('li', {}, row)
}

// The empty state's two buttons, also used by the welcome in the pane
export function emptyActions() {
  const create = h(
    'button',
    { type: 'button', class: 'btn btn--primary' },
    icon('plus'),
    t('Create a room')
  )
  const join = h('button', { type: 'button', class: 'btn' }, icon('link'), t('Join with an invite'))
  create.addEventListener('click', () => openCreate())
  join.addEventListener('click', () => openJoin())
  return [create, join]
}
