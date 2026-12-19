// Polls in the room. A poll is a message: Attach → Poll opens the dialog, which says before it is sent that votes are
// open and named (everyone in the room, now and later, sees who voted for what) and what an older app shows; the poll
// then sits in its author's bubble with a row per option, its bar, its count and the faces of who voted for it, and can
// be replied to, put in a thread, pinned, reacted to, reported and deleted like any message. It can't be edited. A click
// on an option votes (the worker writes a signed vote; your newest counts); the counts are the votes that reached this
// device until the poll is closed, by its author, the room's owner or an admin, with a close that lists exactly the
// votes it counts, the same on every device. A close time is the author's: their window writes the close the first time
// it is open after it (js/ballots.js); nothing closes by a clock. None of it in a secure room.
import { t, lang } from '../../i18n.js'
import { getMe } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import { select as uiSelect } from '../../ui/select.js'
import { limitField, limitNote } from '../../ui/limit.js'
import { request } from '../../request.js'
import { attempt, report, safely } from '../../safe.js'
import { TEXT, COUNT } from '../../limits.js'
import { pollState, vote, isPending, closePoll } from '../../ballots.js'
import { dayName, timeOf as clockOf } from '../schedule/state.js'
import { h, personAvatar } from './dom.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { authorOf, nameOf } from './state.js'

const MAX_OPTIONS = COUNT.roomPollOptionsMax
const MIN_OPTIONS = COUNT.roomPollOptionsMin
const FACES = 6 // faces under an option before "+N"
const HOUR = 60 * 60 * 1000
// The close times the dialog offers, from this device's clock at the send (no custom one)
const CLOSES = [
  ['0', 0],
  ['1h', HOUR],
  ['4h', 4 * HOUR],
  ['24h', 24 * HOUR],
  ['3d', 3 * 24 * HOUR],
  ['7d', 7 * 24 * HOUR]
]
let nextRef = 0
let voters = null // the voters' popover on screen: { element, anchor, close }

// A poll in one line: the room list, a quote, the pinned bar, a notification's
export function pollLine(message) {
  return t('Poll · {question}', { question: message.poll.question })
}

// A poll as text, for Copy text: the question, each option with its count, then where it stands
export function pollText(room, message) {
  const poll = message.poll
  const state = pollState(room.id, message.id)
  const lines = [poll.question]
  poll.options.forEach((option, i) => {
    lines.push(t('- {option} ({count})', { option, count: state?.counts[i] ?? 0 }))
  })
  if (state) lines.push(eyebrowOf(state))
  return lines.join('\n')
}

function eyebrowOf(state) {
  if (!state) return t('POLL')
  if (state.closed) {
    return state.voted === 0
      ? t('POLL · nobody voted · closed')
      : t('POLL · {count} voted · closed', { count: state.voted })
  }
  return state.voted === 0
    ? t('POLL · nobody voted yet')
    : t('POLL · {count} voted · open', { count: state.voted })
}

// "Thu, Nov 12, 14:00", "Tomorrow, 09:30": in this device's zone
function whenOf(at) {
  return t('{day}, {time}', { day: dayName(at), time: clockOf(at) })
}

// room, message (with `poll`) → the card inside the poll's bubble. Painted from the poll's state
// as the worker sent it; until it comes, the options without their counts
export function pollCard(room, message) {
  const poll = message.poll
  const state = pollState(room.id, message.id)
  const busy = isPending(room.id, message.id)
  const closed = !!state?.closed
  const mine = new Set(state?.mine || [])
  const blocked = room.banned
    ? t('You can’t vote: you were removed from this room')
    : room.chatMuted
      ? t('You can’t vote while you’re muted in this room')
      : state && !closed && state.mayVote === false
        ? t('Only people who were in the room when it was posted can vote')
        : null
  const card = h('div', {
    class: 'poll-msg' + (closed ? ' is-closed' : ''),
    role: 'group',
    'aria-label': t('Poll: {question}', { question: poll.question }),
    'aria-busy': busy ? 'true' : null,
    dataset: { copy: attempt(() => pollText(room, message), poll.question) }
  })
  const eyebrow = h(
    'p',
    {
      class: 'poll-msg__eyebrow mono',
      title: state && !closed ? t('Votes that reached this device') : null
    },
    eyebrowOf(state)
  )
  const question = h('h3', { class: 'poll-msg__q', dir: 'auto' }, poll.question)
  const counts = state?.counts || poll.options.map(() => 0)
  const most = Math.max(0, ...counts)
  const voted = state?.voted || 0
  const list = h('ol', { class: 'poll-msg__opts' })
  poll.options.forEach((option, i) => {
    const count = counts[i] ?? 0
    const percent = voted > 0 ? Math.round((count / voted) * 100) : 0
    const picked = mine.has(i)
    const top = closed && most > 0 && count === most
    const off = closed || !!blocked || busy || !state
    const row = h(
      'button',
      {
        type: 'button',
        class: ['btn', 'poll-msg__opt', picked && 'is-mine', top && 'is-top']
          .filter(Boolean)
          .join(' '),
        'aria-pressed': String(picked),
        'aria-disabled': off ? 'true' : null,
        'aria-busy': busy ? 'true' : null,
        'aria-label': state
          ? picked
            ? t('{option}: {count} ({percent}%), your answer', { option, count, percent })
            : t('{option}: {count} ({percent}%)', { option, count, percent })
          : option,
        title: blocked
      },
      h(
        'span',
        { class: 'poll-msg__bar', 'aria-hidden': 'true' },
        h('i', { style: { width: (most > 0 ? Math.round((count / most) * 100) : 0) + '%' } })
      ),
      h('span', { class: 'poll-msg__label', dir: 'auto' }, option),
      state ? h('span', { class: 'poll-msg__count mono' }, String(count)) : null
    )
    row.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        if (off) return
        vote(room.id, message.id, choicesAfter(poll, state, i))
      })
    )
    const people = state?.voters[i] || []
    list.append(
      h(
        'li',
        { class: 'poll-msg__row' },
        row,
        people.length > 0 ? facesButton(room, option, people) : null
      )
    )
  })
  card.append(eyebrow, question, list, footOf(room, message, state))
  const reach = reachOf(state)
  if (reach) card.append(reach)
  if (state?.mayClose && !closed) {
    const close = h(
      'button',
      { type: 'button', class: 'btn btn--sm btn--quiet poll-msg__close' },
      t('Close poll')
    )
    close.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        confirmClosePoll(room, message)
      })
    )
    card.append(close)
  }
  return card
}

// What a click on option `i` makes your vote: one answer moves to it (again takes it back);
// several toggle it in the set
function choicesAfter(poll, state, i) {
  const mine = state?.mine || []
  if (!poll.multiple) return mine.includes(i) ? [] : [i]
  const next = mine.includes(i) ? mine.filter((n) => n !== i) : [...mine, i]
  return next.sort((a, b) => a - b)
}

// One answer or several · when it closes · how to take your vote back
function footOf(room, message, state) {
  const poll = message.poll
  const parts = [poll.multiple ? t('Several answers') : t('One answer')]
  const closed = state?.closed
  const author = message.mine ? null : nameOf(room, message.from)
  if (closed) {
    parts.push(
      closed.by && closed.by === getMe()?.key
        ? t('Closed by you · {when}', { when: whenOf(closed.at) })
        : t('Closed by {name} · {when}', {
            name: closed.by ? nameOf(room, closed.by) : t('Someone'),
            when: whenOf(closed.at)
          })
    )
  } else if (!poll.closesAt) {
    parts.push(t('Open until it’s closed'))
  } else if (poll.closesAt > Date.now()) {
    // the close is written by the author's Capy, the first time it is open after that time
    parts.push(
      author
        ? t('Closes after {when}, when {name}’s Capy is next open', {
            when: whenOf(poll.closesAt),
            name: author
          })
        : t('Closes after {when}, when your Capy is next open', { when: whenOf(poll.closesAt) })
    )
  } else {
    parts.push(
      state?.mayClose || !author
        ? t('Past its close time')
        : t(
            'Past its close time: it closes when {name} opens Capy, or the room’s owner or an admin closes it',
            {
              name: author
            }
          )
    )
  }
  if (!closed && state?.mine?.length > 0) {
    parts.push(
      poll.multiple
        ? t('Click an answer again to take it off')
        : t('Click your answer again to take it back')
    )
  }
  return h(
    'p',
    { class: 'poll-msg__foot' },
    ...parts.flatMap((part, i) => [
      i > 0 ? h('span', { 'aria-hidden': 'true' }, '·') : null,
      h('span', {}, part)
    ])
  )
}

// Open: what this device knows of who voted; closed: what the close counts, and yours
function reachOf(state) {
  if (!state) return null
  if (state.closed) {
    const lines = [
      state.closed.counted === 1
        ? t('1 vote counted')
        : t('{count} votes counted', { count: state.closed.counted })
    ]
    if (state.closed.yours === false) lines.push(t('Your vote wasn’t counted in the close'))
    return h(
      'p',
      { class: 'poll-msg__reach' + (state.closed.yours === false ? ' is-left-out' : '') },
      lines.join(' · ')
    )
  }
  const lines = [t('Votes that reached this device')]
  if (state.everyone) lines.push(t('Everyone who can vote has voted, as far as this device knows'))
  else if (state.missing === 1) lines.push(t('1 hasn’t voted yet, as far as this device knows'))
  else if (state.missing > 1) {
    lines.push(
      t('{count} haven’t voted yet, as far as this device knows', { count: state.missing })
    )
  }
  return h('p', { class: 'poll-msg__reach' }, lines.join(' · '))
}

// The faces of who voted for an option (up to six, then +N): a click lists them all
function facesButton(room, option, people) {
  const me = getMe()
  const button = h(
    'button',
    {
      type: 'button',
      class: 'poll-msg__who',
      'aria-label': t('Who voted for {option}: {count}', { option, count: people.length }),
      'aria-haspopup': 'dialog'
    },
    ...people.slice(0, FACES).map((key) => face(room, key, me, 22)),
    people.length > FACES
      ? h('span', { class: 'poll-msg__more mono' }, t('+{count}', { count: people.length - FACES }))
      : null
  )
  button.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      openVoters(button, t('Who voted for {option}', { option }), [{ people }], room)
    })
  )
  return button
}

function face(room, key, me, size) {
  const author = authorOf(room, { from: key, mine: !!me && key === me.key })
  return personAvatar({ key: author.key, name: author.name || author.tag, look: author.look, size })
}

// A small card over the faces, after the reactions' "who reacted": who, by name (votes are
// named), in groups with a heading where there are several (a proposal's Yes, If needed, No). Esc
// or a click elsewhere closes it, and the focus goes back to the faces
export function openVoters(anchor, title, groups, room) {
  closeVoters()
  const me = getMe()
  const body = h('div', { class: 'voters__body', tabindex: '0' })
  for (const group of groups) {
    if (group.people.length === 0) continue
    if (group.heading) body.append(h('p', { class: 'menu__heading' }, group.heading))
    for (const key of group.people) {
      body.append(
        h(
          'div',
          { class: 'menu__item voters__row' },
          face(room, key, me, 24),
          h('span', { class: 'voters__name' }, me && key === me.key ? t('You') : nameOf(room, key))
        )
      )
    }
  }
  const element = h(
    'div',
    { class: 'menu voters', role: 'dialog', 'aria-label': title },
    h('p', { class: 'voters__title' }, title),
    body
  )
  document.body.append(element)
  const box = anchor.getBoundingClientRect()
  const width = element.offsetWidth || 240
  const height = element.offsetHeight || 0
  const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8))
  const below = box.bottom + 6
  const top = below + height > window.innerHeight - 8 ? box.top - height - 6 : below
  element.style.left = left + 'px'
  element.style.top = Math.max(8, top) + 'px'
  const onKey = (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    closeVoters()
    attempt(() => anchor.focus(), null)
  }
  const onClick = safely((event) => {
    if (!element.contains(event.target)) closeVoters()
  })
  window.addEventListener('keydown', onKey, true)
  let open = true
  setTimeout(() => {
    if (open) document.addEventListener('click', onClick)
  }, 0)
  voters = {
    element,
    close() {
      open = false
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('click', onClick)
      element.remove()
    }
  }
  body.focus({ preventScroll: true })
}

export function closeVoters() {
  if (!voters) return
  const open = voters
  voters = null
  attempt(() => open.close(), null)
}

export function confirmClosePoll(room, message) {
  const modal = new Modal({ label: t('Close this poll?') })
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const go = h(
    'button',
    { type: 'button', class: 'btn btn--primary', autofocus: true },
    t('Close poll')
  )
  cancel.addEventListener('click', () => modal.close())
  go.addEventListener(
    'click',
    safely(() => {
      closePoll(room.id, message.id)
      modal.close()
    })
  )
  modal.open(
    h(
      'div',
      { class: 'modal__form' },
      modalHead(
        t('Close this poll?'),
        t(
          'Nobody can vote once it’s closed. The close counts the votes that reached this device, and every device then shows that same count. Who voted for what stays in the room.'
        )
      ),
      modalActions(cancel, go)
    )
  )
}

// The dialog of Attach → Poll, for `room` (never a secure one: Attach has no Poll there)
export function openPollDialog(room) {
  if (!room || room.secure) return
  try {
    drawDialog(room)
  } catch (err) {
    report(err)
  }
}

function drawDialog(room) {
  const ref = 'poll:' + ++nextRef
  const state = { options: ['', ''], multiple: false, closes: '0', sending: false }
  const modal = new Modal({ label: t('New poll') })
  modal.dialog.classList.add('poll-dialog')

  const questionId = 'poll-question-' + nextRef
  const question = h('input', {
    class: 'input input--lg poll-form__q',
    id: questionId,
    type: 'text',
    placeholder: t('Ask the room something'),
    autocomplete: 'off',
    autofocus: true,
    dir: 'auto'
  })
  const questionHeld = limitField(question, TEXT.roomPollQuestion)
  question.addEventListener('input', () => paint())
  question.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    list.querySelector('input')?.focus()
  })

  const list = h('ol', { class: 'poll-form__opts', 'aria-label': t('Options') })
  const optionsHeld = limitNote(h('span', { class: 'poll-form__limit' }))
  const same = h('p', { class: 'input-hint is-invalid poll-form__same', role: 'alert' })
  let inputs = []
  const addText = h('span', {}, t('Add an option'))
  const add = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--quiet poll-form__add' },
    icon('plus'),
    addText
  )
  add.addEventListener(
    'click',
    safely(() => addRow())
  )
  const counter = h('span', { class: 'poll-form__count mono' })

  // One answer · Several answers (.seg)
  const pick = h('div', {
    class: 'seg poll-form__pick',
    role: 'radiogroup',
    'aria-label': t('People can pick')
  })
  for (const [value, label] of [
    [false, t('One answer')],
    [true, t('Several answers')]
  ]) {
    const button = h('button', { type: 'button', role: 'radio', class: 'seg__item' }, label)
    button.dataset.value = String(value)
    button.addEventListener('click', () => {
      state.multiple = value
      paint()
    })
    button.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      state.multiple = !state.multiple
      paint()
      pick.querySelector('[aria-checked="true"]')?.focus()
    })
    pick.append(button)
  }

  const closes = uiSelect({
    label: t('Closes'),
    className: 'input input--select poll-form__closes',
    options: [
      { value: '0', label: t('When I close it') },
      { value: '1h', label: t('In 1 hour') },
      { value: '4h', label: t('In 4 hours') },
      { value: '24h', label: t('In 24 hours') },
      { value: '3d', label: t('In 3 days') },
      { value: '7d', label: t('In a week') }
    ],
    value: '0'
  })
  const closesHint = h('p', { class: 'poll-form__hint', hidden: true })
  closes.addEventListener('change', () => {
    state.closes = closes.value
    paint()
  })

  const error = h('p', { class: 'input-hint is-invalid modal__error', role: 'alert' })
  const sendLabel = fitLabel([t('Send poll'), t('Sending…')])
  const send = h('button', { type: 'submit', class: 'btn btn--primary poll-form__send' })
  send.append(sendLabel.element)
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  cancel.addEventListener('click', () => modal.close())

  const form = h(
    'form',
    { class: 'modal__form poll-form' },
    modalHead(
      t('New poll'),
      t('Everyone in the room, now and later, will see who voted for what.')
    ),
    h(
      'div',
      { class: 'poll-form__field' },
      h('label', { class: 'input-label', for: questionId }, t('Question')),
      question,
      questionHeld.note
    ),
    h(
      'div',
      { class: 'poll-form__field' },
      h('span', { class: 'input-label' }, t('Options')),
      list,
      optionsHeld.note,
      same,
      h('div', { class: 'poll-form__more' }, add, counter)
    ),
    h(
      'div',
      { class: 'poll-form__row' },
      h('span', { class: 'input-label' }, t('People can pick')),
      pick
    ),
    h('div', { class: 'poll-form__row' }, h('span', { class: 'input-label' }, t('Closes')), closes),
    closesHint,
    h(
      'p',
      { class: 'modal__note poll-form__note' },
      icon('info'),
      h(
        'span',
        {},
        t(
          'One vote per member of the room. Someone can be in a room more than once, with another identity.'
        )
      )
    ),
    h(
      'p',
      { class: 'modal__note poll-form__note' },
      icon('info'),
      h(
        'span',
        {},
        t(
          'People on a Capy before 1.0.21 or a phone before 0.0.11 see the question and its options as a plain message and can’t vote.'
        )
      )
    ),
    error,
    modalActions(cancel, send)
  )
  form.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      submit()
    })
  )
  paintRows()
  paint()
  modal.open(form)

  function addRow() {
    if (state.options.length >= MAX_OPTIONS) return
    state.options.push('')
    paintRows()
    paint()
    inputs[inputs.length - 1]?.focus()
  }

  function paintRows() {
    for (const input of inputs) optionsHeld.forget(input)
    inputs = []
    list.replaceChildren(
      ...state.options.map((value, index) => {
        const input = h('input', {
          class: 'input poll-form__opt-input',
          type: 'text',
          placeholder: t('Option {number}', { number: index + 1 }),
          'aria-label': t('Option {number}', { number: index + 1 }),
          autocomplete: 'off',
          dir: 'auto'
        })
        input.value = value
        optionsHeld.watch(input, TEXT.roomPollOption)
        inputs.push(input)
        input.addEventListener('input', () => {
          state.options[index] = input.value
          paint()
        })
        input.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' || event.isComposing) return
          event.preventDefault()
          // the next row, or a new one after a filled last row; the last empty one does nothing
          if (index < inputs.length - 1) inputs[index + 1].focus()
          else if (input.value.trim() && state.options.length < MAX_OPTIONS) addRow()
        })
        const row = h('li', { class: 'poll-form__opt' }, input)
        // the first two can't be removed, only emptied
        if (index >= MIN_OPTIONS) {
          const remove = h(
            'button',
            {
              type: 'button',
              class: 'btn btn--sm btn--icon btn--quiet poll-form__remove',
              'aria-label': t('Remove option {number}', { number: index + 1 }),
              title: t('Remove option {number}', { number: index + 1 })
            },
            icon('x')
          )
          remove.addEventListener(
            'click',
            safely(() => {
              state.options.splice(index, 1)
              paintRows()
              paint()
              inputs[index - 1]?.focus()
            })
          )
          row.append(remove)
        }
        return row
      })
    )
  }

  // The options as they would go: trimmed, the empty ones left out
  function filled() {
    return state.options.map((option) => option.trim()).filter(Boolean)
  }

  // The first option that says what an earlier one says (trimmed, case-folded), by its row
  function repeated() {
    const seen = new Set()
    for (let i = 0; i < state.options.length; i++) {
      const key = state.options[i].trim().toLocaleLowerCase(lang)
      if (!key) continue
      if (seen.has(key)) return i
      seen.add(key)
    }
    return -1
  }

  function ready() {
    return (
      question.value.trim().length > 0 &&
      filled().length >= MIN_OPTIONS &&
      repeated() === -1 &&
      questionHeld.ok() &&
      optionsHeld.ok()
    )
  }

  function paint() {
    for (const button of pick.children) {
      const on = button.dataset.value === String(state.multiple)
      button.setAttribute('aria-checked', String(on))
      button.tabIndex = on ? 0 : -1
    }
    const twice = repeated()
    inputs.forEach((input, i) => {
      if (i === twice) input.setAttribute('aria-invalid', 'true')
      else if (!optionsHeld.ok(input)) input.setAttribute('aria-invalid', 'true')
      else input.removeAttribute('aria-invalid')
    })
    same.textContent = twice === -1 ? '' : t('Two options say the same thing')
    const full = state.options.length >= MAX_OPTIONS
    add.disabled = full
    addText.textContent = full
      ? t('A poll has up to {count} options', { count: MAX_OPTIONS })
      : t('Add an option')
    counter.textContent = t('{count} of {max}', { count: state.options.length, max: MAX_OPTIONS })
    closesHint.hidden = state.closes === '0'
    closesHint.textContent = t('Closes when your Capy is next open after that time')
    if (ready() && !state.sending) send.removeAttribute('aria-disabled')
    else send.setAttribute('aria-disabled', 'true')
    send.title = ready() ? '' : t('Write a question and at least two options')
  }

  async function submit() {
    if (state.sending || !ready()) return
    const after = CLOSES.find(([value]) => value === state.closes)?.[1] || 0
    const poll = {
      question: question.value.trim(),
      options: filled(),
      multiple: state.multiple,
      closesAt: after ? Date.now() + after : 0
    }
    state.sending = true
    error.textContent = ''
    sendLabel.show(t('Sending…'))
    paint()
    try {
      await request(
        'add-room-poll',
        { roomId: room.id, ref, poll },
        'room-poll-added',
        (message) => message.ref === ref,
        20000
      )
      modal.close()
    } catch (err) {
      state.sending = false
      sendLabel.show(t('Send poll'))
      error.textContent = t('Couldn’t send the poll: {reason}', { reason: err.message })
      paint()
    }
  }
}

// Whether a message is a room's poll this window can draw
export function isPoll(message) {
  const poll = message?.poll
  return (
    !!poll &&
    typeof poll === 'object' &&
    typeof poll.question === 'string' &&
    Array.isArray(poll.options) &&
    poll.options.length >= MIN_OPTIONS &&
    poll.options.every((option) => typeof option === 'string')
  )
}
