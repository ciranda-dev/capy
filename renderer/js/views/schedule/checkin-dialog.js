// Writing your check-in: the dialog
import * as bus from '../../bus.js'
import { getMe } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { h, iconButton } from '../chat/dom.js'
import { Modal } from '../chat/modal.js'
import { t, phrase } from '../../i18n.js'
import { attempt, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { draftBox, weekBox, isFriday } from './daily-ai.js'
import { TEXT } from '../../limits.js'
import { limitState, limitLine } from '../../ui/limit.js'
import {
  MAX_FIELD,
  MAX_LINES,
  MAX_TEXT,
  FIELDS,
  onCheckins,
  isClosed,
  mineOf
} from './checkin-state.js'
import { reader } from './checkin-reader.js'

// as the worker tidies it (rules.checkinOf): blank lines go
function linesOf(text) {
  return String(text)
    .split('\n')
    .filter((line) => line.trim() !== '').length
}

function sameLine(line) {
  return line
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function drawCheckin(ctx, made) {
  const { roomId, meetingId, occurrence } = ctx
  const me = getMe()
  let stop = null // takes the check-ins listener off
  const modal = new Modal({ label: t('Daily check-in'), onClose: () => leave() })
  made.modal = modal
  modal.dialog.classList.add('checkin')
  const mine = mineOf(roomId, meetingId, occurrence)
  const fields = {}
  let dirty = false
  // a draft was put in the form and Save wasn't pressed: closing the dialog doesn't write it
  let draftUnsaved = false
  let saving = false
  const status = h('span', { class: 'checkin-form__status', role: 'status' })

  const form = h('form', { class: 'checkin-form', novalidate: true })
  for (const [field, label] of FIELDS) {
    const id = `checkin-${field}`
    const counter = h('span', { class: 'checkin-form__count mono' })
    const area = h('textarea', {
      id,
      class: 'input checkin-form__input',
      rows: '3',
      placeholder: placeholderOf(field)
    })
    area.value = textOf(mine?.[field], MAX_TEXT)
    // Nothing typed is cut: the corner and the line beside Save say by how much it is over
    const count = () => {
      const { left, over, near } = limitState(area.value, TEXT.checkin)
      counter.textContent = over > 0 ? '−' + over : near ? String(left) : ''
      counter.classList.toggle('is-over', over > 0 || linesOf(area.value) > MAX_LINES)
    }
    count()
    area.addEventListener(
      'input',
      safely(() => {
        dirty = true
        count()
        paintStatus()
      })
    )
    fields[field] = area
    form.append(
      h(
        'div',
        { class: 'checkin-form__field' },
        h('label', { for: id, class: 'input-label checkin-form__label' }, label()),
        area,
        counter
      )
    )
  }
  const save = h(
    'button',
    { type: 'submit', class: 'btn btn--primary checkin-form__save' },
    t('Save')
  )
  form.append(
    h(
      'p',
      { class: 'checkin-form__hint' },
      t('One point to a line. Anyone can turn a blocker into a task.')
    ),
    h('div', { class: 'checkin-form__row' }, status, save)
  )

  const draft = draftBox(
    { roomId, meetingId, occurrence },
    {
      closed: () => isClosed(roomId, meetingId, occurrence),
      use(written) {
        for (const [field, area] of Object.entries(fields)) {
          const lines = area.value.split('\n').filter(Boolean)
          const have = new Set(lines.map(sameLine))
          for (const line of textOf(written?.[field], MAX_TEXT).split('\n').filter(Boolean)) {
            if (have.has(sameLine(line))) continue
            if ([...lines, line].join('\n').length > MAX_FIELD || lines.length >= MAX_LINES) {
              continue
            }
            lines.push(line)
            have.add(sameLine(line))
          }
          if (lines.join('\n') === area.value) continue
          area.value = lines.join('\n')
          area.dispatchEvent(new window.Event('input')) // the counter, and "Not saved yet"
        }
        draftUnsaved = true // only the Save button writes what a draft put here
        fields.yesterday.focus()
      }
    }
  )

  function values() {
    return Object.fromEntries(Object.entries(fields).map(([field, area]) => [field, area.value]))
  }

  function overOf() {
    for (const [field, label] of FIELDS) {
      const value = fields[field].value
      if (limitState(value, TEXT.checkin).over > 0) {
        return phrase(() => label() + ': ' + limitLine(value, TEXT.checkin)) // follows a switch
      }
      if (linesOf(value) > MAX_LINES) {
        return phrase(() => label() + ': ' + t('Up to {count} lines', { count: MAX_LINES }))
      }
    }
    return null
  }

  function paintStatus() {
    const closed = isClosed(roomId, meetingId, occurrence)
    const over = closed ? null : overOf()
    for (const area of Object.values(fields)) area.readOnly = closed
    save.disabled = closed || saving || !dirty || over !== null
    status.classList.toggle('is-closed', closed)
    status.classList.toggle('is-over', over !== null)
    status.textContent = closed
      ? t('The call has ended, so the check-in is closed.')
      : over !== null
        ? over
        : saving
          ? t('Saving…')
          : dirty
            ? t('Not saved yet')
            : mineOf(roomId, meetingId, occurrence)
              ? t('Saved. You can change it until the call ends.')
              : ''
  }

  async function submit() {
    if (!dirty || saving || isClosed(roomId, meetingId, occurrence) || overOf() !== null) return
    saving = true
    attempt(paintStatus)
    const sent = { ...values() }
    const answer = new Promise((resolve) => {
      const offs = [
        bus.on('checkin-set', (m) => m.roomId === roomId && m.meetingId === meetingId && done(m)),
        bus.on('error', (m) => m.request === 'set-checkin' && m.roomId === roomId && done(m))
      ]
      function done(m) {
        clearTimeout(timer)
        for (const stop of offs) stop()
        resolve(m)
      }
      const timer = setTimeout(
        () => done({ type: 'error', message: 'The room did not answer' }),
        15000
      )
    })
    bus.send('set-checkin', { roomId, meetingId, occurrence, ...sent })
    const message = await answer
    saving = false
    if (message.type === 'error') {
      toast(t(textOf(message.message, 300)))
    } else {
      dirty = JSON.stringify(values()) !== JSON.stringify(sent)
      draftUnsaved = false // saved by the click
    }
    if (modal.isOpen) paintStatus()
  }
  const submitSafely = safely(async () => {
    try {
      await submit()
    } finally {
      if (saving) {
        saving = false
        if (modal.isOpen) attempt(paintStatus)
      }
    }
  })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    submitSafely()
  })
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      submitSafely()
    }
  })

  // Your own words come in from another of your devices, unless you are in the middle of some
  stop = onCheckins(
    safely(() => {
      const now = mineOf(roomId, meetingId, occurrence)
      if (now && !dirty && me) {
        for (const [field, area] of Object.entries(fields)) {
          const written = textOf(now[field], MAX_TEXT)
          if (area.value !== written) area.value = written
        }
      }
      if (modal.isOpen) {
        paintStatus()
        draft.repaint()
      }
    })
  )
  function leave() {
    stop?.()
    if (dirty && !draftUnsaved && !isClosed(roomId, meetingId, occurrence)) {
      bus.send('set-checkin', { roomId, meetingId, occurrence, ...values() })
    }
  }

  const close = iconButton('x', t('Close'), { class: 'btn btn--icon btn--quiet checkin__close' })
  close.addEventListener('click', () => modal.close())
  const head = h(
    'header',
    { class: 'checkin__head' },
    h('span', { class: 'checkin__eyebrow mono' }, t('DAILY CHECK-IN')),
    h('h2', { class: 'checkin__title' }, textOf(ctx.title, 300) || t('Standup')),
    h('p', { class: 'checkin__date' }, icon('calendar'), h('span', {}, dateOf(occurrence)))
  )
  modal.open(
    close,
    head,
    h(
      'div',
      { class: 'checkin__columns' },
      h(
        'section',
        { class: 'checkin__yours' },
        h('h3', { class: 'checkin__h' }, t('Yours')),
        draft.element,
        form
      ),
      h(
        'section',
        { class: 'checkin__all' },
        h('h3', { class: 'checkin__h' }, t('Everyone’s')),
        reader(ctx),
        ...(isFriday(occurrence)
          ? [attempt(() => weekBox({ roomId, meetingId, occurrence }), brokenItem('div'))]
          : [])
      )
    )
  )
  attempt(paintStatus)
  return modal
}

function placeholderOf(field) {
  return {
    yesterday: t('What got done'),
    today: t('What you’ll work on'),
    blockers: t('What is in the way, if anything')
  }[field]
}

function dateOf(occurrence) {
  const text = textOf(occurrence, 20)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const [y, m, d] = text.split('-').map(Number)
  const at = new Date(y, m - 1, d)
  if (Number.isNaN(at.getTime())) return text
  return attempt(
    () =>
      new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric'
      }).format(at),
    text
  )
}
