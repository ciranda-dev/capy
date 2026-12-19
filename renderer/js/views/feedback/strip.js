// "Something went wrong. Send a report?": a quiet strip across the top of the window when the
// error log hears something, with Send, Review and Dismiss. It never sends on its own unless
// Settings → Help & feedback → "Send error reports automatically" is on, and then never while a
// secure room is open, nor for a peer the network couldn't reach: that one only asks. Dismiss
// hides it until the next new error.
import * as bus from '../../bus.js'
import * as errors from '../../errors.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { openReport, sendErrorReport } from './report.js'

const AUTO_EVERY = 10 * 60 * 1000 // at most one automatic report every ten minutes

export function mount(root) {
  root.className = 'report-strip'
  root.hidden = true
  root.setAttribute('role', 'status')
  const mark = document.createElement('span')
  mark.className = 'report-strip__icon'
  mark.append(icon('alert'))
  const text = document.createElement('span')
  text.className = 'report-strip__text'
  // the strip's dense row, the sm size: Send its one primary, Review, then Dismiss
  const send = button(t('Send'), 'btn btn--sm btn--primary')
  const review = button(t('Review'), 'btn btn--sm')
  const dismiss = button('', 'btn btn--sm btn--icon btn--quiet report-strip__close')
  dismiss.setAttribute('aria-label', t('Dismiss'))
  dismiss.title = t('Dismiss')
  dismiss.append(icon('x'))
  root.append(mark, text, send, review, dismiss)

  let lastAuto = 0
  // Only once there's an inbox to send to (package.json#capy.feedbackKey, empty until the
  // maintainer runs one): with none, a report would wait forever
  let ready = false
  bus.on('feedback-reports', (status) => {
    ready = !!status.ready
  }) // asked for once the worker is up (app.js)
  // 'ask' (Send, Review, Dismiss) or 'sent' (a thank-you, and Dismiss)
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
    if (auto && Date.now() - lastAuto > AUTO_EVERY) {
      lastAuto = Date.now()
      if (await sendErrorReport({ auto: true })) return // sent; "Your reports" lists it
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
