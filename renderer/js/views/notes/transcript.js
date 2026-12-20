import { t } from '../../i18n.js'
import { report } from '../../safe.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { clock } from '../call/insights.js'
import { copyButton } from '../../copy.js'
import { who, nameOf, el } from './state.js'

export function transcriptView(
  roomId,
  notes,
  { callId, found, key, mark },
  chapters,
  { comments = [], onComment = null } = {}
) {
  const list = el('ol', 'notes-transcript')
  const marks = [
    ...(notes.marks || []),
    ...comments.map((comment) => ({ ...comment, kind: 'comment' }))
  ].sort((a, b) => a.momentMs - b.momentMs)
  const wanted = mark ? marks.find((item) => item.id === mark) : null
  if (notes.segments.length === 0 && marks.length === 0) {
    const empty = el('p', 'notes__empty', t('Nothing was said, or nobody had transcription on.'))
    return empty
  }
  let last = null
  let body = null
  let next = 0
  const titled = chapters.listOf(callId)
  let nextChapter = 0
  const drawChaptersUntil = (ms) => {
    while (nextChapter < titled.length && titled[nextChapter].startMs <= ms) {
      list.append(chapters.heading(titled[nextChapter]))
      nextChapter++
      last = null
    }
  }
  const drawMarksUntil = (ms) => {
    while (next < marks.length && marks[next].momentMs <= ms) {
      list.append(markView(roomId, marks[next], marks[next] === wanted))
      next++
      last = null
    }
  }
  const away = (segment) => Math.abs(segment.startMs - found)
  const target =
    found === null || wanted
      ? null
      : notes.segments
          .filter((segment) => key && segment.key === key)
          .reduce(
            (best, segment) => (!best || away(segment) < away(best) ? segment : best),
            null
          ) ||
        notes.segments.reduce(
          (best, segment) => (segment.startMs <= found + 500 ? segment : best),
          null
        ) ||
        notes.segments[0]
  for (const segment of notes.segments) {
    try {
      drawChaptersUntil(segment.startMs)
      drawMarksUntil(segment.startMs)
      if (!last || last.key !== segment.key || segment.startMs - last.endMs > 1500) {
        const profile = who(roomId, segment.key)
        const turn = el('li', 'notes-turn')
        const head = el('div', 'notes-turn__head')
        head.append(
          avatar({
            key: profile.key,
            name: profile.name || profile.tag,
            look: profile.look ?? 0,
            size: 28
          }),
          el(
            'span',
            'notes-turn__name',
            profile.me
              ? t('{name} (you)', { name: profile.name || '#' + profile.tag })
              : profile.name || '#' + profile.tag
          ),
          el('span', 'notes-turn__time mono', clock(segment.startMs))
        )
        const line = el('p', 'notes-turn__text')
        body = line
        head.append(
          copyButton(() => line.textContent.trim(), {
            label: t('Copy line'),
            className: 'notes__copy-line'
          })
        )
        if (onComment) head.append(commentButton(segment.startMs, onComment))
        turn.append(head, body)
        list.append(turn)
      }
      const text = segment.text || t('(not transcribed)')
      const span = el('span', segment.text ? '' : 'notes-turn__muted', text + ' ')
      if (segment === target) {
        span.classList.add('notes-turn__found')
        body.parentElement.classList.add('is-found')
      }
      body.append(span)
      last = segment
    } catch (err) {
      report(err)
    }
  }
  drawMarksUntil(Infinity)
  drawChaptersUntil(Infinity)
  return list
}

function markView(roomId, mark, found) {
  if (mark.kind === 'comment') return commentMark(roomId, mark)
  const item = el('li', 'notes-mark notes-mark--' + mark.kind + (found ? ' is-found' : ''))
  const kind = mark.kind === 'decision' ? t('Decision') : t('Task')
  const head = el('div', 'notes-mark__head')
  head.append(
    icon(mark.kind === 'decision' ? 'flag' : 'tasks'),
    el('span', 'notes-mark__kind', kind),
    el('span', 'notes-mark__time mono', clock(mark.momentMs)),
    el('span', 'notes-mark__by', t('marked by {name}', { name: nameOf(roomId, mark.by) }))
  )
  item.append(head)
  if (mark.text) item.append(el('p', 'notes-mark__text', mark.text))
  return item
}

function commentMark(roomId, comment) {
  const item = el('li', 'notes-mark notes-mark--comment')
  const head = el('div', 'notes-mark__head')
  head.append(
    icon('message'),
    el('span', 'notes-mark__kind', t('Comment')),
    el('span', 'notes-mark__time mono', clock(comment.momentMs)),
    el('span', 'notes-mark__by', nameOf(roomId, comment.by))
  )
  const text = el('p', 'notes-mark__text', comment.voice ? t('Voice comment') : comment.text)
  if (!comment.voice) {
    text.dir = 'auto'
    text.translate = false
  }
  item.append(head, text)
  return item
}

function commentButton(ms, onComment) {
  const button = el('button', 'btn btn--icon btn--quiet notes__comment-line')
  button.type = 'button'
  button.setAttribute('aria-label', t('Comment on this moment'))
  button.title = t('Comment on this moment')
  button.append(icon('message'))
  button.addEventListener('click', () => onComment(ms))
  return button
}
