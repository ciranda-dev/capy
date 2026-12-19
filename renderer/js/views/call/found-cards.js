// The cards for what the AI found in a call (decisions and tasks, questions nobody
// answered), in the call's Found view and in the call's notes (js/found.js has the state and the
// worker). A card shows the suggestion as the AI's (an "AI suggestion" label, in the AI's own
// words) and under it what was said, quoted from the transcript with who said it and when: the
// suggestion never passes for something somebody said. The person adds it with a click, or
// sends it away; nothing is added by itself.
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { clock } from './insights.js'
import { report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

// A card's buttons are the standard's small ones: a card in the call's narrow panel
function button(label, className, onClick, glyph) {
  const element = el('button', 'btn btn--sm ' + className)
  element.type = 'button'
  if (glyph) element.append(icon(glyph))
  element.append(document.createTextNode(label))
  element.addEventListener('click', safely(onClick))
  return element
}

// Who said it and when: "Bruno · 12:03 said"
function said(item, verb) {
  return t(verb === 'asked' ? '{name} · {time} asked' : '{name} · {time} said', {
    name: textOf(item.name, 80),
    time: clock(item.momentMs)
  })
}

function quote(item) {
  const box = el('blockquote', 'found-card__quote')
  box.append(
    el('span', 'found-card__who mono', said(item, 'said')),
    el('p', 'found-card__said', '“' + textOf(item.quote, 1000) + '”')
  )
  return box
}

function done(text) {
  const note = el('span', 'found-card__done')
  note.append(icon('check'), document.createTextNode(text))
  return note
}

// A decision or a task the AI found. item: { id, kind, text | title, owner, due, day, quote,
// name, momentMs, status?, pending? }; on: { add(), dismiss() }
export function findingCard(item, on) {
  try {
    return drawFinding(item, on)
  } catch (err) {
    report(err)
    return brokenItem('li', 'found-card')
  }
}

function dayOf(value) {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null
  if (!match) return ''
  const date = Date.UTC(+match[1], +match[2] - 1, +match[3])
  const lang = document.documentElement.lang || undefined
  const options = { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }
  return new Intl.DateTimeFormat(lang, options).format(date)
}

function closedOf(words, status) {
  return typeof status === 'string' && Object.hasOwn(words, status) ? words[status] : ''
}

function drawFinding(item, on) {
  const isTask = item.kind === 'task'
  const kind = isTask ? 'task' : 'decision'
  const card = el('li', 'found-card found-card--' + kind)
  card.dataset.found = kind
  const eyebrow = el('div', 'found-card__eyebrow mono')
  eyebrow.append(
    el('span', 'found-card__kind', isTask ? t('TASK') : t('DECISION')),
    el('span', 'found-card__ai', '· ' + t('AI SUGGESTION'))
  )
  card.append(eyebrow, el('p', 'found-card__title', textOf(isTask ? item.title : item.text, 500)))
  if (isTask && (item.owner || item.due)) {
    const chips = el('div', 'found-card__chips')
    if (item.owner) {
      chips.append(
        el('span', 'chip found-card__chip', t('Owner · {name}', { name: textOf(item.owner, 80) }))
      )
    }
    if (item.due) {
      // the words said, and the day the AI read in them when they name one it could check
      const day = dayOf(item.day)
      chips.append(
        el(
          'span',
          'chip found-card__chip',
          day
            ? t('Due · {when} · {day}', { when: textOf(item.due, 40), day })
            : t('Due · {when}', { when: textOf(item.due, 40) })
        )
      )
    }
    card.append(chips)
  }
  card.append(quote(item))
  const actions = el('div', 'actions found-card__actions')
  const closed = closedOf(
    {
      added: t('Added to decisions'),
      made: t('Task added'),
      present: isTask ? t('Already in the tasks') : t('Already in the decisions')
    },
    item.status
  )
  if (closed) actions.append(done(closed))
  else {
    const busy = !!item.pending
    const no = button(t('Dismiss'), 'btn--quiet found-card__no', on.dismiss)
    no.disabled = busy
    const yes = button(
      isTask ? t('Add as task') : t('Add to decisions'),
      'btn--primary found-card__yes',
      on.add
    )
    yes.disabled = busy
    actions.append(no, yes)
  }
  card.append(actions)
  return card
}

// A question nobody answered. item: { question, quote, name, momentMs, status?, pending? };
// on: { task(), keep() | null, dismiss() } (keep is null when the call wasn't a scheduled
// meeting: there is no next one)
export function questionCard(item, on) {
  try {
    return drawQuestion(item, on)
  } catch (err) {
    report(err)
    return brokenItem('li', 'found-card')
  }
}

function drawQuestion(item, on) {
  const card = el('li', 'found-card found-card--question')
  card.dataset.found = 'question'
  const body = el('div', 'found-card__body')
  body.append(
    el('p', 'found-card__title', textOf(item.question, 500)),
    el('span', 'found-card__who mono', said(item, 'asked'))
  )
  const actions = el('div', 'actions found-card__actions')
  const closed = closedOf(
    { made: t('Task added'), kept: t('Added as a task for the next meeting') },
    item.status
  )
  if (closed) actions.append(done(closed))
  else {
    const busy = !!item.pending
    // the way out first (.actions), then the two that make a task
    const buttons = [button(t('Dismiss'), 'btn--quiet found-card__no', on.dismiss)]
    buttons.push(button(t('Make a task'), 'found-card__task', on.task))
    // a task of the meeting's next one, that everyone in the room sees
    if (on.keep) buttons.push(button(t('Task for next meeting'), 'found-card__keep', on.keep))
    for (const each of buttons) each.disabled = busy
    actions.append(...buttons)
  }
  card.append(body, actions)
  return card
}
