// The daily check-in before a standup: what the worker sends, and the answers one person at a time
import { icon } from '../../ui/icons.js'
import { h } from '../chat/dom.js'
import { Modal } from '../chat/modal.js'
import { t } from '../../i18n.js'
import { attempt, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import {
  MAX_FIELD,
  onCheckins,
  isFilled,
  isClosed,
  progress,
  mineOf,
  ordered,
  AHEAD,
  offers,
  soon,
  entriesOf
} from './checkin-state.js'
import { refOf, summary, reader } from './checkin-reader.js'
import { drawCheckin } from './checkin-dialog.js'

export {
  MAX_FIELD,
  AHEAD,
  onCheckins,
  offers,
  soon,
  entriesOf,
  isFilled,
  isClosed,
  progress,
  mineOf,
  ordered,
  reader
}

export function checkinButton(ctx, { compact = false, brief = false } = {}) {
  ctx = refOf(ctx)
  const button = h('button', {
    type: 'button',
    class: 'btn checkin-btn' + (compact ? ' btn--sm checkin-btn--compact' : ''),
    'aria-haspopup': 'dialog'
  })
  const paint = () => {
    try {
      const found = progress(ctx.roomId, ctx.meetingId, ctx.occurrence)
      const mine = mineOf(ctx.roomId, ctx.meetingId, ctx.occurrence)
      const done = !!mine && isFilled(mine)
      button.classList.toggle('is-done', done)
      button.classList.toggle('is-all', found.complete)
      const label = brief
        ? done
          ? t('Edit yours')
          : t('Fill in yours')
        : done
          ? summary(found, { short: true })
          : t('Fill in your check-in')
      button.replaceChildren(icon(done ? 'check' : 'edit'), h('span', {}, label))
    } catch (err) {
      report(err)
      button.replaceChildren(icon('edit'), h('span', {}, t('Fill in your check-in')))
    }
  }
  paint()
  const off = onCheckins(() => {
    if (button.isConnected) paint()
    else off()
  })
  button.addEventListener(
    'click',
    safely(() => openCheckin(ctx))
  )
  return button
}

export function openCheckin(ctx) {
  const made = { modal: null }
  try {
    return drawCheckin(refOf(ctx), made)
  } catch (err) {
    // A dialog that can't be built leaves no veil with nothing in it
    report(err)
    attempt(() => made.modal?.close())
    return attempt(() => {
      const gone = new Modal({ label: t("This part couldn't be shown.") })
      const close = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Close'))
      close.addEventListener('click', () => gone.close())
      return gone.open(brokenItem('div', 'checkin-card__empty'), close)
    }, null)
  }
}

export function callSection(ctx) {
  const section = h('section', { class: 'checkin-call' })
  try {
    section.append(
      h(
        'header',
        { class: 'checkin-call__head' },
        h('h3', { class: 'checkin-call__title' }, icon('check'), t('Check-in')),
        checkinButton(ctx, { compact: true, brief: true })
      ),
      reader(ctx, { inCall: true })
    )
  } catch (err) {
    report(err)
    section.replaceChildren(brokenItem('p', 'checkin-card__empty'))
  }
  return section
}
