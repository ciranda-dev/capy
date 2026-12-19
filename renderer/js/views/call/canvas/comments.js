// Comments on an element, in a panel beside it while it's open
import { newId } from './model.js'
import { commentsOf } from './boards.js'
import { each, numberOf, textOf } from '../../../safe.js'
import { brokenItem } from '../../../ui/broken.js'
import { t, lang } from '../../../i18n.js'
import { TEXT } from '../../../limits.js'
import { limitField } from '../../../ui/limit.js'
import { ICONS, el, iconButton, iconSvg } from './ui.js'

export function createComments({ me, who, root, live, entries, boardLocked, change, settle }) {
  let commentsFor = null
  let commentsHeld = null // The comment field's limit
  const commentsBox = el('div', 'cv-comments')
  commentsBox.hidden = true
  commentsBox.setAttribute('role', 'dialog')
  commentsBox.setAttribute('aria-label', t('Comments'))

  function openComments(id) {
    commentsFor = id
    commentsBox.dataset.key = ''
    paintComments()
    requestAnimationFrame(() => commentsBox.querySelector('textarea')?.focus())
  }

  function paintComments() {
    const target = commentsFor && live(commentsFor)
    commentsBox.hidden = !target
    if (!target) {
      commentsFor = null
      return
    }
    const list = commentsOf(entries()).get(commentsFor) || []
    const key = JSON.stringify([commentsFor, list, list.map((item) => who(item.by)?.name)])
    if (commentsBox.dataset.key === key) return
    commentsBox.dataset.key = key
    const typed = commentsBox.querySelector('textarea')?.value || ''
    commentsBox.replaceChildren()
    const head = el('div', 'cv-comments__head')
    head.append(el('span', 'cv-comments__title', t('Comments')))
    const close = iconButton('close-comments', t('Close'), ICONS.close)
    close.addEventListener('click', () => {
      commentsFor = null
      paintComments()
      root.focus()
    })
    head.append(close)
    const items = el('div', 'cv-comments__list')
    if (list.length === 0) items.append(el('p', 'cv-comments__empty', t('No comments yet')))
    // a comment that can't be shown is a note in its place, the others still show
    const rows = each(
      list,
      (item) => {
        const row = el('div', 'cv-comments__item')
        row.dataset.id = item.id
        const name = item.by === me.key ? t('You') : textOf(who(item.by)?.name, 120) || t('Someone')
        const when = new Date(numberOf(item.at, 0)).toLocaleTimeString(lang, {
          hour: 'numeric',
          minute: '2-digit'
        })
        const meta = el('div', 'cv-comments__meta')
        meta.append(
          el('span', 'cv-comments__name', name),
          el('span', 'cv-comments__when mono', when)
        )
        if (item.by === me.key && !boardLocked()) {
          const remove = el('button', 'btn btn--sm btn--icon btn--quiet cv-comments__remove')
          remove.type = 'button'
          remove.setAttribute('aria-label', t('Remove your comment'))
          remove.append(iconSvg(ICONS.close))
          remove.addEventListener('click', () => {
            change(item.id, null)
            settle([item.id])
          })
          meta.append(remove)
        }
        row.append(meta, el('p', 'cv-comments__text', item.text))
        return row
      },
      () => brokenItem('div', 'cv-comments__item')
    )
    items.append(...rows)
    const input = el('textarea', 'input input--sm cv-comments__input')
    input.rows = 2
    input.placeholder = t('Add a comment')
    input.value = typed
    input.disabled = boardLocked()
    input.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Escape') {
        commentsFor = null
        paintComments()
        root.focus()
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        addComment(input.value)
      }
    })
    const send = el('button', 'btn btn--sm btn--primary cv-comments__send', t('Comment'))
    send.type = 'button'
    send.disabled = boardLocked()
    send.addEventListener('click', () => addComment(input.value))
    // A comment is 1000 at most, said near it and past it; one past it isn't added
    const limit = el('span', 'cv-comments__limit')
    commentsHeld = limitField(input, TEXT.canvasComment, limit)
    commentsBox.append(head, items, input, limit, send)
    items.scrollTop = items.scrollHeight
  }

  function addComment(text) {
    const words = String(text || '').trim()
    if (!words || !commentsFor || !commentsHeld?.ok()) return
    const id = newId()
    change(id, { type: 'comment', on: commentsFor, text: words, made: Date.now() })
    settle([id])
    commentsBox.dataset.key = ''
    const input = commentsBox.querySelector('textarea')
    if (input) input.value = ''
    paintComments()
    commentsBox.querySelector('textarea')?.focus()
  }

  return { box: commentsBox, open: openComments, paint: paintComments }
}
