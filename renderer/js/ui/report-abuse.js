// Report a message or a person to the room's owner and admins (the app stores ask for it of an app where
// people write to each other), the desktop's twin of the phone's ReportScreen. Opened from a message's
// More menu (views/chat/messages.js) or a person's card (ui/trust.js), never in a secure room
// (report-rules.js): one reason of six, a note if you want (TEXT.reportNote, said near it and past it,
// never cut), who can read it, and Send report. The worker seals it in the room for the devices of the
// owner and the admins alone (capy-worker's reports.js), never the reported person's; there is no
// server, and nothing of it is kept or shown here once sent. A native <dialog> in the settings' modal
// style (named report-abuse so it isn't views/feedback/report.js, the bug report to the Capy team), so it
// opens over the person's card, itself a native modal.
import * as bus from '../bus.js'
import { t } from '../i18n.js'
import { icon } from './icons.js'
import { fitLabel } from './fit.js'
import { limitField } from './limit.js'
import { lineParts } from '../code.js'
import { REASONS } from '../report-rules.js'
import { TEXT } from '../limits.js'
import { attempt, report, safely, textOf, within } from '../safe.js'

const WAIT = 15000 // ms for the worker's answer before saying something went wrong
const SHOWN = 1500 // ms "Report sent…" shows before the dialog closes by itself

// The words of each reason the worker takes (reports.REASONS), the phone's words; the Reports
// panel (views/chat/reports.js) reads them here too
export function reasonLabel(reason) {
  if (reason === 'spam') return t('Spam or ads')
  if (reason === 'harassment') return t('Harassment or bullying')
  if (reason === 'hate') return t('Hate speech')
  if (reason === 'violence') return t('Violence or threats')
  if (reason === 'sexual') return t('Sexual content')
  return t('Something else')
}

// room: { id }; key: whom it is about (an identity, hex); name: theirs as the room shows it;
// message: the view of one of theirs, or null for the person; returnFocus: where the focus goes
// once it closes
export function openReportAbuse({ room, key, name, message = null, returnFocus = null }) {
  try {
    build({ room, key, name, message, returnFocus })
  } catch (err) {
    report(err)
  }
}

function build({ room, key, name, message, returnFocus }) {
  const named = textOf(name, TEXT.contactName.max) || t('Unnamed')
  const messageId = message ? message.id : null
  const dialog = el('dialog', 'set-modal report-abuse')
  dialog.setAttribute('aria-labelledby', 'report-abuse-title')
  dialog.setAttribute('aria-describedby', 'report-abuse-read')
  const heading = el(
    'h2',
    'set-modal__title report-abuse__title',
    message ? t('Report message') : t('Report {name}', { name: named })
  )
  heading.id = 'report-abuse-title'
  dialog.append(heading)

  // The message, as the phone quotes it: who wrote it, then its words, four lines at most
  const said = message ? textOf(message.text, TEXT.message.max) : ''
  if (said) {
    const words = el('p', 'report-abuse__text')
    words.dir = 'auto'
    if (said.includes('`')) {
      for (const part of lineParts(said)) {
        words.append(part.type === 'text' ? part.text : el('span', 'code', part.text))
      }
    } else words.textContent = said
    const quote = el('blockquote', 'report-abuse__quote')
    quote.append(el('span', 'report-abuse__who', named), words)
    dialog.append(quote)
  }

  const form = el('form', 'set-field report-abuse__form')
  form.noValidate = true
  const why = el('p', 'input-label', t('What’s wrong?'))
  why.id = 'report-abuse-why'
  const list = el('div', 'report-abuse__list')
  list.setAttribute('role', 'radiogroup')
  list.setAttribute('aria-labelledby', why.id)
  let reason = null
  const rows = REASONS.map((id, index) => {
    const row = el('button', 'report-abuse__reason')
    row.type = 'button'
    row.setAttribute('role', 'radio')
    row.setAttribute('aria-checked', 'false')
    row.tabIndex = index === 0 ? 0 : -1
    row.dataset.reason = id
    const mark = el('span', 'report-abuse__mark')
    mark.setAttribute('aria-hidden', 'true')
    mark.append(icon('check'))
    row.append(el('span', 'report-abuse__label', reasonLabel(id)), mark)
    row.addEventListener(
      'click',
      safely(() => pick(index))
    )
    row.addEventListener(
      'keydown',
      safely((event) => {
        const last = rows.length - 1
        const to =
          event.key === 'ArrowDown'
            ? (index + 1) % rows.length
            : event.key === 'ArrowUp'
              ? (index + last) % rows.length
              : event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? last
                  : null
        if (to === null) return
        event.preventDefault()
        pick(to)
        rows[to].focus()
      })
    )
    list.append(row)
    return row
  })

  const box = el('div', 'report-abuse__note')
  const label = el('label', 'input-label', t('Add a note (optional)'))
  label.htmlFor = 'report-abuse-note'
  const note = el('textarea', 'input input--multi')
  note.id = 'report-abuse-note'
  note.rows = 3
  note.dir = 'auto'
  note.autocomplete = 'off'
  const line = el('span')
  box.append(label, note, line)
  const held = limitField(note, TEXT.reportNote, line)

  const read = el(
    'p',
    'set-hint report-abuse__read',
    t(
      'Only the room’s owner and admins can open this report, on their own devices; {name} can’t, and Capy shows nobody else that you sent one.',
      { name: named }
    )
  )
  read.id = 'report-abuse-read'
  // its line is kept until there is something to say, so the dialog doesn't move
  const status = el('p', 'set-hint report-abuse__status fit-line')
  status.setAttribute('role', 'status')
  const cancel = button(t('Cancel'), 'btn btn--quiet')
  const sendLabel = fitLabel([t('Send report'), t('Sent')])
  const send = el('button', 'btn btn--primary report-abuse__send')
  send.type = 'submit'
  send.append(sendLabel.element)
  const actions = el('div', 'actions')
  actions.append(cancel, send)
  form.append(why, list, box, read, status, actions)
  dialog.append(form)

  let sending = false
  let sent = false
  let closer = null
  let offs = []
  const paint = () => {
    send.disabled = sending || sent || !reason || !held.ok()
  }
  function pick(index) {
    if (sending || sent) return
    reason = REASONS[index]
    rows.forEach((row, at) => {
      row.setAttribute('aria-checked', String(at === index))
      row.tabIndex = at === index ? 0 : -1
    })
    paint()
  }
  // Sending, or not: every control goes still while the worker hasn't answered
  const still = (on) => {
    form.setAttribute('aria-busy', String(on))
    for (const row of rows) row.disabled = on
    note.readOnly = on
    cancel.disabled = on
    send.classList.toggle('is-busy', on)
    if (on) send.setAttribute('aria-label', t('Sending…'))
    else send.removeAttribute('aria-label')
  }
  const say = (text, invalid = false) => {
    status.textContent = text
    status.classList.toggle('is-invalid', invalid)
  }

  // The worker's answer to this report: reported, or its error
  const answer = () =>
    new Promise((resolve, reject) => {
      offs.push(
        bus.on('reported', (reply) => {
          if (reply?.roomId !== room.id || reply.key !== key) return
          if ((reply.messageId ?? null) !== messageId) return
          resolve()
        }),
        bus.on('error', (reply) => {
          if (reply?.request !== 'report' || (reply.roomId && reply.roomId !== room.id)) return
          reject(new Error(textOf(reply.message, 300) || 'Something went wrong. Try again.'))
        })
      )
    })
  const stop = () => {
    for (const off of offs) attempt(off, null)
    offs = []
  }

  async function submit() {
    if (sending || sent || !reason || !held.ok()) return
    sending = true
    still(true)
    paint()
    say('')
    try {
      const waiting = answer()
      bus.send('report', {
        roomId: room.id,
        key,
        messageId,
        reason,
        note: note.value.trim()
      })
      await within(waiting, WAIT, 'Something went wrong. Try again.')
      sending = false
      sent = true
      still(false)
      for (const row of rows) row.disabled = true
      note.readOnly = true
      cancel.disabled = true
      sendLabel.show(t('Sent'))
      paint()
      say(t('Report sent to the room’s owner and admins'))
      closer = setTimeout(() => dialog.close(), SHOWN)
    } catch (err) {
      sending = false
      still(false)
      paint()
      say(t(textOf(err?.message, 300) || 'Something went wrong. Try again.'), true)
      send.focus()
    } finally {
      stop()
    }
  }

  note.addEventListener('input', paint)
  note.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        submit()
      }
    })
  )
  form.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      submit()
    })
  )
  cancel.addEventListener('click', () => dialog.close())
  // Escape and a click beside it close it, except while it sends
  dialog.addEventListener('cancel', (event) => {
    if (sending) event.preventDefault()
  })
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && !sending) dialog.close()
  })
  dialog.addEventListener('close', () => {
    clearTimeout(closer)
    stop()
    dialog.remove()
    attempt(() => {
      if (returnFocus?.isConnected) returnFocus.focus()
    }, null)
  })
  paint()
  document.body.append(dialog)
  dialog.showModal()
  rows[0].focus()
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function button(text, className) {
  const element = el('button', className, text)
  element.type = 'button'
  return element
}
