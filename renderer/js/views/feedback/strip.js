import * as bus from '../../bus.js'
import * as errors from '../../errors.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { openReport, sendErrorReport } from './report.js'

const AUTO_EVERY = 10 * 60 * 1000

export function mount(root) {
  root.className = 'report-strip'
  root.hidden = true
  root.setAttribute('role', 'status')
  const mark = document.createElement('span')
  mark.className = 'report-strip__icon'
  mark.append(icon('alert'))
  const text = document.createElement('span')
  text.className = 'report-strip__text'
  const send = button(t('Send'), 'btn btn--sm btn--primary')
  const review = button(t('Review'), 'btn btn--sm')
  const dismiss = button('', 'btn btn--sm btn--icon btn--quiet report-strip__close')
  dismiss.setAttribute('aria-label', t('Dismiss'))
  dismiss.title = t('Dismiss')
  dismiss.append(icon('x'))
  root.append(mark, text, send, review, dismiss)

  let lastAuto = -Infinity
  let ready = false
  bus.on('feedback-reports', (status) => {
    ready = !!status.ready
  })
  const paint = (state) => {
    root.classList.toggle('report-strip--sent', state === 'sent')
    mark.replaceChildren(icon(state === 'sent' ? 'check' : 'alert'))
    send.hidden = state === 'sent'
    review.hidden = state === 'sent'
  }
  const show = (line = t('Something went wrong. Send a report?')) => {
    text.textContent = line
    send.disabled = false
    paint('ask')
    root.hidden = false
  }
  const hide = () => {
    root.hidden = true
  }

  errors.onError(async (entry) => {
    if (!ready || errors.secureOpen()) return
    const auto = settings.get('autoErrorReports') && entry.source !== 'network'
    if (auto && performance.now() - lastAuto > AUTO_EVERY) {
      lastAuto = performance.now()
      if (await sendErrorReport({ auto: true })) return
    }
    show()
  })

  send.addEventListener('click', async () => {
    send.disabled = true
    text.textContent = t('Sending…')
    const sent = await sendErrorReport()
    if (sent) {
      text.textContent = t('Thanks. The report is on its way to the Capy team.')
      paint('sent')
      setTimeout(hide, 2500)
    } else {
      show(t('Couldn’t send it. Review it in Settings → Help & feedback.'))
    }
  })
  review.addEventListener('click', () => {
    hide()
    openReport('error')
  })
  dismiss.addEventListener('click', hide)
}

function button(label, className) {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = className
  element.textContent = label
  return element
}
