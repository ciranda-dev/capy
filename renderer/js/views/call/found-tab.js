// The Found view of the call's Transcript tab, next to the transcript and its "so far":
// the decisions and tasks the AI heard in the talk while the call goes on, as suggestions with
// the words they come from. They come from the transcript, read on this computer every minute or
// two (js/found.js); nothing is added until the person clicks Add, and a secure room's call has
// no such tab.
import * as found from '../../found.js'
import { t } from '../../i18n.js'
import { findingCard } from './found-cards.js'
import { report, attempt, safely, each, numberOf, listOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { aiNotice } from '../../ui/ai-notice.js'

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

// Drawn in the transcript tab's Found view: `head` is the tab's header, with its switch
export function renderFound(content, head, panel, context) {
  try {
    drawFound(content, head, panel, context)
  } catch (err) {
    // The tab keeps its header (and so its switch) and says this part couldn't be shown
    report(err)
    const view = el('div', 'found')
    view.append(brokenItem('p', 'call-ins__empty'))
    content.replaceChildren(head, view)
  }
}

function drawFound(content, head, panel, context) {
  const { roomId, callId } = panel
  const state = callId ? found.stateOf(callId) : null
  const view = el('div', 'found')
  view.append(
    el('p', 'found__eyebrow mono', t('AI ON THIS COMPUTER')),
    el(
      'p',
      'found__lede',
      t('Nothing is saved until you add it. Each one shows the words it comes from.')
    )
  )
  const why = found.unavailable()
  const off = !found.enabled('findings')
  const status = el('div', 'found__status')
  const note = el('p', 'found__note mono')
  note.setAttribute('role', 'status')
  note.textContent = why
    ? t('Download a model in Settings → Notes & AI')
    : off
      ? t('Switched off in Settings → Notes & AI')
      : state?.running.findings
        ? t('Reading the talk…')
        : textOf(state?.error, 300) || t('Reads the talk every minute or two')
  status.append(note)
  if (callId && !why) {
    const look = el('button', 'btn btn--sm found__look')
    look.type = 'button'
    // After a failure (the AI stopped answering, say) the same button tries again
    look.textContent = state?.error && !why && !off ? t('Try again') : t('Look now')
    look.disabled = !!state?.running.findings
    look.addEventListener(
      'click',
      safely(() => {
        found.lookNow(roomId, callId, context)
        content.querySelector('.found__look')?.focus()
      })
    )
    status.append(look)
  }
  view.append(status)

  const { decisions, tasks } = callId
    ? attempt(() => found.suggestions(callId, context), null) || { decisions: [], tasks: [] }
    : { decisions: [], tasks: [] }
  const items = [...listOf(decisions), ...listOf(tasks)]
    .filter((item) => item && typeof item === 'object')
    .sort((a, b) => numberOf(a.momentMs) - numberOf(b.momentMs))
  if (items.length === 0) {
    view.append(
      el(
        'p',
        'call-ins__empty',
        t('Nothing yet. Decisions and tasks the AI finds in the transcript show here.')
      )
    )
  } else {
    const list = el('ul', 'found__list')
    list.append(
      ...each(
        items,
        (item) =>
          findingCard(item, {
            add: () =>
              item.kind === 'task'
                ? found.addTask(
                    roomId,
                    callId,
                    state.tasks.find((one) => one.id === item.id)
                  )
                : found.addDecision(
                    roomId,
                    callId,
                    state.decisions.find((one) => one.id === item.id)
                  ),
            dismiss: () =>
              found.dismiss(
                callId,
                (item.kind === 'task' ? state.tasks : state.decisions).find(
                  (one) => one.id === item.id
                )
              )
          }),
        () => brokenItem('li', 'found-card')
      )
    )
    view.append(list, aiNotice('found__notice'))
  }
  content.replaceChildren(head, view)
}
