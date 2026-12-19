import * as ai from '../../ai.js'
import * as found from '../../found.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { findingCard, questionCard } from '../call/found-cards.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { tasks, nameOf, el } from './state.js'

// Nothing is added until a click
export function foundView(roomId, callId, notes) {
  if (!notes.segments.some((segment) => segment.text)) return null
  const state = found.stateOf(callId)
  const context = {
    marks: notes.marks || [],
    tasks: (tasks.get(roomId) || []).filter((task) => task.callId === callId)
  }
  const box = el('section', 'notes-section found-notes')
  const head = el('h2', 'notes-section__title')
  head.append(
    document.createTextNode(t('Found in this call')),
    el('span', 'notes-section__hint', t('AI on this computer · nothing is saved until you add it'))
  )
  box.append(head)
  const why = found.unavailable()
  if (why === 'model') {
    box.append(el('p', 'notes-section__none', t('Download a model in Settings → Notes & AI')))
    return box
  }
  const bar = el('div', 'found-notes__bar')
  const look = el('button', 'btn found-notes__look')
  look.type = 'button'
  look.append(icon('sparkle'))
  look.append(
    document.createTextNode(
      state.scan
        ? t('Reading the call… {percent}%', { percent: state.scan.percentage })
        : state.scanned
          ? t('Look again')
          : t('Look for decisions, tasks and open questions')
    )
  )
  look.disabled = !!state.scan
  look.addEventListener('click', () => scanFound(roomId, callId, notes, ['findings', 'questions']))
  bar.append(look)
  if (state.error) bar.append(el('span', 'found-notes__error', state.error))
  box.append(bar)

  const { decisions, tasks: foundTasks } = found.suggestions(callId, context)
  const items = [...decisions, ...foundTasks].sort((a, b) => a.momentMs - b.momentMs)
  if (items.length > 0) {
    const list = el('ul', 'found__list')
    for (const item of items) {
      const own = (item.kind === 'task' ? state.tasks : state.decisions).find(
        (one) => one.id === item.id
      )
      list.append(
        findingCard(item, {
          add: () =>
            item.kind === 'task'
              ? found.addTask(roomId, callId, own)
              : found.addDecision(roomId, callId, own),
          dismiss: () => found.dismiss(callId, own)
        })
      )
    }
    box.append(list)
  }

  const questions = found.openQuestions(callId, { tasks: tasks.get(roomId) || [] })
  if (questions) {
    box.append(el('h3', 'found-notes__label', t('Questions the AI found no answer to')))
    if (questions.length === 0) {
      box.append(el('p', 'notes-section__none', t('The AI found none.')))
    } else {
      const list = el('ul', 'found__list found__list--questions')
      for (const item of questions) {
        const own = state.questions.find((one) => one.id === item.id)
        list.append(
          questionCard(item, {
            task: () => found.questionToTask(roomId, callId, own),
            keep: notes.meeting ? () => found.keep(roomId, callId, own) : null,
            dismiss: () => found.dismiss(callId, own)
          })
        )
      }
      box.append(list)
    }
  }
  if (box.querySelector('.found-card')) box.append(aiNotice('found__notice'))
  return box
}

async function scanFound(roomId, callId, notes, kinds) {
  const entries = found.entriesOf(notes.segments, (key) => nameOf(roomId, key))
  try {
    await found.scan(roomId, callId, {
      entries,
      people: found.peopleOf(
        entries,
        notes.people.map((person) => nameOf(roomId, person.key))
      ),
      marks: notes.marks || [],
      tasks: (tasks.get(roomId) || []).filter((task) => task.callId === callId),
      kinds
    })
  } finally {
    ai.unload('llm').catch(() => {})
  }
}

export function waitingOf(roomId, callId, notes) {
  const context = {
    marks: notes.marks || [],
    tasks: (tasks.get(roomId) || []).filter((task) => task.callId === callId)
  }
  const questions = found.openQuestions(callId, { tasks: tasks.get(roomId) || [] }) || []
  return found.waiting(callId, context) + questions.filter((item) => !item.status).length
}
