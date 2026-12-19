// Help & feedback: write to the Capy team (feedback, or a bug report with an optional
// screenshot), the error log of this device and whether its reports go on their own, and
// "Your reports" with each one's state. Reports go peer to peer to the team's inbox, sealed;
// the dialog that writes them is views/feedback/report.js.
import * as bus from '../../bus.js'
import * as errors from '../../errors.js'
import { t } from '../../i18n.js'
import { openReport } from '../feedback/report.js'
import { el, hero, pill, panel, rows, row, switchRow, button, capyTip, ago } from './ui.js'

export const id = 'feedback'
const bridge = window.bridge

export const label = () => t('Help & feedback')
export const blurb = () => t('Feedback, bugs, errors')
export const navIcon = 'message'
export const tone = 2

const KIND = {
  feedback: () => t('Feedback'),
  bug: () => t('Bug report'),
  error: () => t('Error report')
}
const ICON = { feedback: 'message', bug: 'alert', error: 'info' }

export function render(root) {
  let status = { ready: true, reports: [] }

  const top = hero({
    eyebrow: t('Help & feedback'),
    title: t('Help & feedback'),
    lede: t(
      'Tell the Capy team what you think or what went wrong. Only the team can read it, and nothing is sent without you.'
    ),
    meta: [pill(t('Peer to peer')), pill(t('Sealed for the team'), 'accent')]
  })

  const notReady = capyTip(
    t('This build of Capy has no inbox for reports yet, so nothing can be sent.')
  )

  const write = button(t('Write'))
  write.addEventListener('click', () => openReport('feedback'))
  const report = button(t('Report'))
  report.addEventListener('click', () => openReport('bug'))
  const toTeam = panel(
    {
      title: t('Write to the team'),
      description: t('You see exactly what is sent before it goes.')
    },
    rows(
      row({
        icon: 'message',
        tone: 2,
        title: t('Send feedback'),
        description: t('Ideas, praise, what’s missing'),
        actions: [write]
      }),
      row({
        icon: 'alert',
        tone: 4,
        title: t('Report a bug'),
        description: t('What happened, what you expected, and a screenshot if you like'),
        actions: [report]
      })
    )
  )

  const review = button(t('Review'))
  review.addEventListener('click', () => openReport('error'))
  const clear = button(t('Clear'), 'btn btn--quiet')
  clear.addEventListener('click', () => {
    errors.clear()
    paintErrors()
  })
  const errorRow = row({
    icon: 'info',
    tone: 1,
    title: t('Errors on this device'),
    description: '',
    actions: [review, clear]
  })
  const errorSub = el('div', 'set-item__sub')
  errorRow.querySelector('.set-item__info').append(errorSub)
  // the log on disk (electron/log.js), as "Capy couldn't start" offers it
  const logRows = []
  if (bridge.showLog) {
    const show = button(t('Show the log'))
    show.addEventListener('click', () => Promise.resolve(bridge.showLog()).catch(() => false))
    logRows.push(
      row({
        icon: 'folderOpen',
        tone: 3,
        title: t('The log on this computer'),
        description: t(
          'How Capy started and what went wrong, with links, addresses, paths and keys taken out. It is never sent.'
        ),
        actions: [show]
      })
    )
  }
  const errorsPanel = panel(
    {
      title: t('Error reports'),
      description: t(
        'Kept on this device only, without names, messages or keys, until you send them.'
      )
    },
    rows(
      errorRow,
      ...logRows,
      switchRow({
        key: 'autoErrorReports',
        icon: 'send',
        tone: 0,
        title: t('Send error reports automatically'),
        description: t(
          'When something goes wrong, send a report without asking. Never while a secure room is open.'
        )
      })
    )
  )

  const list = el('div', 'set-rows report-list')
  const yours = panel({ title: t('Your reports'), description: t('Sent from this device') }, list)

  root.append(top.head, notReady, toTeam, yours, errorsPanel)

  bus.on('feedback-reports', (next) => {
    status = next
    paint()
  })
  errors.onError(() => paintErrors())

  paint()
  paintErrors()

  function paintErrors() {
    const count = errors.list().length
    errorSub.textContent =
      count === 0
        ? t('Nothing went wrong lately.')
        : count === 1
          ? t('1 error noticed lately')
          : t('{count} errors noticed lately', { count })
    review.disabled = count === 0 || !status.ready
    clear.disabled = count === 0
  }

  function paint() {
    notReady.hidden = status.ready
    write.disabled = !status.ready
    report.disabled = !status.ready
    paintErrors()
    if (status.reports.length === 0) {
      list.replaceChildren(el('p', 'set-hint report-list__empty', t('Nothing sent yet.')))
      return
    }
    list.replaceChildren(
      ...status.reports.map((entry) => {
        const state =
          entry.status === 'delivered'
            ? pill(t('Delivered'), 'ok')
            : entry.status === 'refused'
              ? pill(t('Not accepted'), 'warm')
              : pill(t('Waiting to send'), 'accent')
        const when = ago(entry.at) + (entry.auto ? ' · ' + t('sent automatically') : '')
        return row({
          icon: ICON[entry.kind] || 'message',
          tone: entry.kind === 'bug' ? 4 : entry.kind === 'error' ? 1 : 2,
          title: (KIND[entry.kind] || KIND.feedback)(),
          description: when,
          actions: [state]
        })
      })
    )
  }

  return {
    show() {
      bus.send('get-feedback')
      paintErrors()
    }
  }
}
