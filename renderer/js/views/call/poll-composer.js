// Starting a poll: its kind, the question, a poll's options or what a poker round estimates
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { attempt, safely, textOf } from '../../safe.js'
import { TEXT, COUNT } from '../../limits.js'
import { limitNote } from '../../ui/limit.js'
import { KINDS, el } from './poll-result.js'

const MAX_OPTIONS = COUNT.pollOptionsMax

// refsOf() → { tasks, cards }: the room's tasks and the call's board cards a poker round can
// estimate
export function composer(roomId, refsOf) {
  const draft = { kind: 'poll', question: '', options: ['', ''], anon: false, ref: '' }
  const element = el('section', 'poll-new')
  element.setAttribute('aria-label', t('New poll'))
  const title = el('h3', 'polls__title mono')

  // a choice of three, one on: the standard's segmented control
  const kinds = el('div', 'seg poll-kinds')
  kinds.setAttribute('role', 'radiogroup')
  kinds.setAttribute('aria-label', t('Kind of poll'))
  const kindButtons = new Map()
  const names = { poll: t('Poll'), poker: t('Poker'), fist: t('Fist') }
  const full = { poll: t('Poll'), poker: t('Planning poker'), fist: t('Fist of five') }
  for (const kind of KINDS) {
    const button = el('button', 'seg__item poll-kinds__kind', names[kind])
    button.type = 'button'
    button.title = full[kind]
    button.setAttribute('aria-label', full[kind])
    button.setAttribute('role', 'radio')
    button.addEventListener(
      'click',
      safely(() => pick(kind))
    )
    kindButtons.set(kind, button)
    kinds.append(button)
  }
  kinds.addEventListener(
    'keydown',
    safely((event) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(event.key)) return
      event.preventDefault()
      const step = /Left|Up/.test(event.key) ? -1 : 1
      const next = KINDS[(KINDS.indexOf(draft.kind) + step + KINDS.length) % KINDS.length]
      pick(next)
      kindButtons.get(next).focus()
    })
  )

  const questionLabel = el('label', 'poll-field')
  const questionText = el('span', 'poll-field__label')
  const question = el('input', 'input poll-field__input')
  question.type = 'text'
  question.autocomplete = 'off'
  // The question and the options say their limits on one line, under the options
  const held = limitNote(el('span', 'poll-limit'))
  held.watch(question, TEXT.pollQuestion)
  question.addEventListener(
    'input',
    safely(() => {
      draft.question = question.value
      validate()
    })
  )
  question.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key === 'Enter' && !start.disabled) go()
    })
  )
  questionLabel.append(questionText, question)

  // A poll: its options, and whether it hides who voted
  const choices = el('div', 'poll-choices')
  const optionList = el('ul', 'poll-optlist')
  const add = el('button', 'btn btn--sm btn--quiet poll-add')
  add.type = 'button'
  const addText = document.createTextNode(t('Add an option'))
  add.append(icon('plus'), addText)
  add.addEventListener(
    'click',
    safely(() => {
      if (draft.options.length >= MAX_OPTIONS) return
      draft.options.push('')
      drawOptions()
      optionList.lastElementChild?.querySelector('input')?.focus()
    })
  )
  const anonLabel = el('label', 'check-row poll-anon')
  const anon = el('input', 'check')
  anon.type = 'checkbox'
  anon.addEventListener(
    'change',
    safely(() => {
      draft.anon = anon.checked
    })
  )
  anonLabel.append(
    anon,
    el('span', 'poll-anon__text', t('Hide who voted')),
    el(
      'span',
      'poll-anon__hint',
      t('Each vote stays sealed until the poll ends; only the counts are shown and kept.')
    )
  )
  choices.append(optionList, add, anonLabel)

  // Poker: a task of the room or a card of the board to estimate, or any topic
  const pickRef = el('label', 'poll-field poll-ref-pick')
  const pickRefText = el('span', 'poll-field__label', t('A task or a card on the board'))
  const select = el('select', 'input poll-field__input')
  select.addEventListener(
    'change',
    safely(() => {
      const [ref, text] = JSON.parse(select.value)
      draft.ref = ref
      if (ref) {
        // As the task or card says it; past 140 the line under the options says by how much
        draft.question = text
        question.value = draft.question
        held.paint()
      }
      validate()
    })
  )
  pickRef.append(pickRefText, select)
  const note = el('p', 'poll-card__note')

  const start = el('button', 'btn btn--primary poll-new__start')
  start.type = 'button'
  start.append(icon('play'), document.createTextNode(t('Start')))
  start.addEventListener('click', safely(go))
  element.append(title, kinds, questionLabel, choices, held.note, pickRef, note, start)

  function pick(kind) {
    draft.kind = kind
    if (kind !== 'poker') draft.ref = ''
    paint()
  }

  function go() {
    const fields = { kind: draft.kind, question: draft.question.trim(), ref: draft.ref }
    if (draft.kind === 'poll') {
      fields.options = draft.options.map((option) => option.trim()).filter(Boolean)
      fields.anon = draft.anon
    }
    bus.send('poll-start', { roomId, ...fields })
    draft.question = ''
    draft.options = ['', '']
    draft.ref = ''
    draft.anon = false
    paint()
  }

  function ready() {
    if (draft.question.trim().length === 0 || !held.ok()) return false
    if (draft.kind !== 'poll') return true
    const filled = draft.options.map((option) => option.trim()).filter(Boolean)
    return filled.length >= 2 && new Set(filled).size === filled.length
  }

  function validate() {
    start.disabled = !ready()
  }

  let watched = []
  function drawOptions() {
    for (const input of watched) held.forget(input)
    watched = []
    optionList.replaceChildren(
      ...draft.options.map((value, i) => {
        const item = el('li', 'poll-optlist__item')
        const input = el('input', 'input poll-field__input')
        input.type = 'text'
        input.value = value
        input.autocomplete = 'off'
        input.placeholder = t('Option {number}', { number: i + 1 })
        input.setAttribute('aria-label', input.placeholder)
        input.addEventListener(
          'input',
          safely(() => {
            draft.options[i] = input.value
            validate()
          })
        )
        input.addEventListener(
          'keydown',
          safely((event) => {
            if (event.key !== 'Enter') return
            if (!start.disabled) go()
            else if (i === draft.options.length - 1) add.click()
          })
        )
        item.append(input)
        held.watch(input, TEXT.pollOption)
        watched.push(input)
        if (draft.options.length > 2) {
          const remove = el('button', 'btn btn--icon btn--quiet poll-optlist__remove')
          remove.type = 'button'
          remove.setAttribute('aria-label', t('Remove option {number}', { number: i + 1 }))
          remove.append(icon('x'))
          remove.addEventListener(
            'click',
            safely(() => {
              draft.options.splice(i, 1)
              drawOptions()
              validate()
            })
          )
          item.append(remove)
        }
        return item
      })
    )
    // At its sixth option the button says that's the most, in its own place
    add.disabled = draft.options.length >= MAX_OPTIONS
    addText.textContent = add.disabled
      ? t('A poll has up to {count} options', { count: MAX_OPTIONS })
      : t('Add an option')
  }

  let refsSeen = null
  function drawRefs() {
    // the list of tasks and cards is the room's and the board's, which a peer's app writes: when
    // it can't be read the picker keeps what it had
    attempt(drawRefsNow)
  }

  function drawRefsNow() {
    const { tasks, cards } = refsOf()
    const open = tasks
      .filter((task) => !task.done && !task.deleted)
      .map((task) => ({ id: textOf(task.id, 200), title: textOf(task.title, 500) }))
    const seen = JSON.stringify([open.map((task) => [task.id, task.title]), cards, draft.ref])
    if (seen === refsSeen) return
    refsSeen = seen
    const options = [choice(t('Something else'), ['', ''])]
    const group = (label, items) => {
      if (!items.length) return
      const optgroup = document.createElement('optgroup')
      optgroup.label = label
      for (const [ref, text] of items) {
        optgroup.append(choice(text.slice(0, 80), [ref, text]))
      }
      options.push(optgroup)
    }
    group(
      t('Tasks'),
      open.map((task) => ['task:' + task.id, task.title])
    )
    group(
      t('Cards on the board'),
      cards.map((card) => ['card:' + card.id, card.text])
    )
    select.replaceChildren(...options)
    const current = [...select.querySelectorAll('option')].find(
      (option) => JSON.parse(option.value)[0] === draft.ref
    )
    select.value = current ? current.value : options[0].value
  }

  function paint() {
    for (const [kind, button] of kindButtons) {
      button.setAttribute('aria-checked', String(kind === draft.kind))
      button.tabIndex = kind === draft.kind ? 0 : -1
    }
    questionText.textContent =
      draft.kind === 'poll'
        ? t('Question')
        : draft.kind === 'poker'
          ? t('What are you estimating?')
          : t('What do you want to read?')
    question.placeholder =
      draft.kind === 'poll'
        ? t('Ask the call something quick')
        : draft.kind === 'poker'
          ? t('A story, a task or a card')
          : t('Do we ship it?')
    question.value = draft.question
    held.paint()
    choices.hidden = draft.kind !== 'poll'
    pickRef.hidden = draft.kind !== 'poker'
    note.hidden = draft.kind === 'poll'
    note.textContent =
      draft.kind === 'poker'
        ? t('Everyone picks a card; the votes stay hidden until everyone voted or anyone reveals.')
        : t(
            'Everyone shows 0 to 5 fingers at once; the votes stay hidden until everyone voted or anyone reveals.'
          )
    anon.checked = draft.anon
    drawOptions()
    drawRefs()
    validate()
  }

  function update(poll) {
    const open = !!poll && !poll.done
    element.hidden = open
    element.inert = open
    title.textContent = poll ? t('START ANOTHER') : t('NEW POLL')
    // the task and card lists may have changed
    if (!open && draft.kind === 'poker') drawRefs()
  }

  paint()
  return { element, update }
}

// An option of the task and card picker: it carries [ref, words]
function choice(label, value) {
  const option = document.createElement('option')
  option.textContent = label
  option.value = JSON.stringify(value)
  return option
}
