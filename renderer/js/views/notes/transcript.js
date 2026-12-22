import { t } from '../../i18n.js'
import { listOf, report } from '../../safe.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { clock } from '../call/insights.js'
import { copyButton } from '../../copy.js'
import * as bus from '../../bus.js'
import { getMe } from '../../me.js'
import { request } from '../../request.js'
import { toast } from '../../ui/toast.js'
import { hintsFor } from '../../glossary.js'
import { TEXT } from '../../limits.js'
import { limitNote } from '../../ui/limit.js'
import { veil } from '../../ui/veil.js'
import { who, nameOf, el } from './state.js'
import { slideId } from './slides-model.js'

const drafts = new Map()
let editing = null
let renaming = null
let renamed = ''
let saving = false

export function transcriptView(
  roomId,
  notes,
  { callId, found, key, mark },
  chapters,
  { comments = [], onComment = null, render = () => {} } = {}
) {
  const list = el('ol', 'notes-transcript')
  const marks = [
    ...(notes.marks || []),
    ...listOf(notes.slides).map((slide) => ({
      ...slide,
      kind: 'slide',
      id: slideId(slide),
      momentMs: slide.startMs
    })),
    ...comments.map((comment) => ({ ...comment, kind: 'comment' }))
  ].sort((a, b) => a.momentMs - b.momentMs)
  const wanted = mark ? marks.find((item) => item.id === mark) : null
  if (notes.segments.length === 0 && marks.length === 0) {
    const empty = el('p', 'notes__empty', t('Nothing was said, or nobody had transcription on.'))
    return empty
  }
  const me = getMe()?.key
  const mayEdit = (segment) =>
    !!me && notes.mayEdit === true && (segment.key === me || notes.mayCorrect === true)
  let last = null
  let body = null
  let fields = null
  let held = null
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
      list.append(markView(roomId, marks[next], marks[next] === wanted, onComment))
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
      if (
        !last ||
        last.key !== segment.key ||
        last.voice !== segment.voice ||
        segment.startMs - last.endMs > 1500
      ) {
        const profile = segment.name
          ? { key: segment.key + ':' + segment.voice, name: segment.name, look: segment.voice }
          : who(roomId, segment.key)
        const turn = el('li', 'notes-turn')
        const head = el('div', 'notes-turn__head')
        head.append(
          avatar({
            key: profile.key,
            name: profile.name || profile.tag,
            look: profile.look ?? 0,
            size: 28
          }),
          segment.name && mayEdit(segment)
            ? voiceName(roomId, callId, segment, render)
            : el(
                'span',
                'notes-turn__name',
                profile.me
                  ? t('{name} (you)', { name: profile.name || '#' + profile.tag })
                  : profile.name || '#' + profile.tag
              ),
          ...(segment.name
            ? [
                el(
                  'span',
                  'notes-turn__via',
                  t('at {name}’s computer', { name: nameOf(roomId, segment.key) })
                )
              ]
            : []),
          el('span', 'notes-turn__time mono', clock(segment.startMs))
        )
        const line = el('p', 'notes-turn__text')
        body = line
        fields = isEditing(callId, segment) ? el('div', 'notes-turn__fields') : null
        held = fields ? limitNote(el('span')) : null
        head.append(
          copyButton(() => wordsOf(line), {
            label: t('Copy line'),
            className: 'notes__copy-line'
          })
        )
        if (mayEdit(segment) && segment.text && !fields) {
          head.append(editButton(callId, segment, render))
        }
        if (onComment) head.append(commentButton(segment.startMs, onComment))
        turn.append(head, fields ? editForm(roomId, callId, fields, held, render) : body)
        list.append(turn)
      }
      if (fields) {
        if (segment.text) fields.append(lineField(callId, segment, held))
        last = segment
        continue
      }
      const text = segment.text || t('(not transcribed)')
      const span = el('span', segment.text ? '' : 'notes-turn__muted', text + ' ')
      if (segment === target) {
        span.classList.add('notes-turn__found')
        body.parentElement.classList.add('is-found')
      }
      body.append(span)
      if (segment.original !== undefined) body.append(editedMark(roomId, segment), ' ')
      last = segment
    } catch (err) {
      report(err)
    }
  }
  drawMarksUntil(Infinity)
  drawChaptersUntil(Infinity)
  return list
}

function markView(roomId, mark, found, onComment) {
  if (mark.kind === 'comment') return commentMark(roomId, mark)
  if (mark.kind === 'slide') return slideMark(roomId, mark, found, onComment)
  const item = el('li', 'notes-mark notes-mark--' + mark.kind + (found ? ' is-found' : ''))
  const [glyph, kind] =
    mark.kind === 'decision'
      ? ['flag', t('Decision')]
      : mark.kind === 'question'
        ? ['checkCircle', t('Question answered')]
        : ['tasks', t('Task')]
  const by =
    mark.kind !== 'question'
      ? t('marked by {name}', { name: nameOf(roomId, mark.by) })
      : mark.by
        ? t('asked by {name}', { name: nameOf(roomId, mark.by) })
        : t('asked anonymously')
  const head = el('div', 'notes-mark__head')
  head.append(
    icon(glyph),
    el('span', 'notes-mark__kind', kind),
    el('span', 'notes-mark__time mono', clock(mark.momentMs)),
    el('span', 'notes-mark__by', by)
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

function slideMark(roomId, slide, found, onComment) {
  const item = el('li', 'notes-mark notes-mark--slide' + (found ? ' is-found' : ''))
  const head = el('div', 'notes-mark__head')
  head.append(
    icon(slide.page > 0 ? 'document' : 'screenShare'),
    el('span', 'notes-mark__kind', slideKind(slide)),
    el('span', 'notes-mark__time mono', clock(slide.startMs)),
    el('span', 'notes-mark__by', t('shown by {name}', { name: nameOf(roomId, slide.key) }))
  )
  if (onComment) head.append(commentButton(slide.startMs, onComment))
  item.append(head)
  const frame = slideFrame(slide)
  if (frame) item.append(frame)
  if (slide.text) {
    const text = el('p', 'notes-mark__text notes-slide__text', slide.text)
    text.dir = 'auto'
    text.translate = false
    item.append(text)
  }
  return item
}

export function slideKind(slide) {
  return slide.page > 0 ? t('Page {page}', { page: slide.page }) : t('Shared screen')
}

export function slideFrame(slide) {
  if (typeof slide.picture !== 'string' || !slide.picture.startsWith('data:image/jpeg;base64,')) {
    return null
  }
  const frame = el('span', 'notes-slide__frame')
  const picture = el('img', 'notes-slide__picture')
  picture.src = slide.picture
  picture.alt = t('{what} at {time}', { what: slideKind(slide), time: clock(slide.startMs) })
  picture.draggable = false
  picture.decoding = 'async'
  picture.loading = 'lazy'
  frame.append(picture, veil('photo'))
  return frame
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

function wordsOf(line) {
  return [...line.children]
    .filter((node) => !node.classList.contains('notes-turn__mark'))
    .map((node) => node.textContent)
    .join('')
    .trim()
}

function placeOf(callId, segment) {
  return callId + '/' + segment.key + '/' + segment.startMs
}

function isEditing(callId, segment) {
  return editing === placeOf(callId, segment)
}

function editButton(callId, segment, render) {
  const button = el('button', 'btn btn--icon btn--quiet notes__edit-line')
  button.type = 'button'
  button.setAttribute('aria-label', t('Correct these lines'))
  button.title = t('Correct these lines')
  button.append(icon('edit'))
  button.addEventListener('click', () => {
    editing = placeOf(callId, segment)
    render()
    document.querySelector('.notes-turn__field')?.focus()
  })
  return button
}

function editForm(roomId, callId, fields, held, render) {
  const form = el('form', 'notes-turn__edit')
  const save = el('button', 'btn btn--primary', t('Save'))
  save.type = 'submit'
  const cancel = el('button', 'btn btn--quiet', t('Cancel'))
  cancel.type = 'button'
  const stop = () => {
    for (const field of fields.querySelectorAll('textarea')) drafts.delete(field.dataset.place)
    editing = null
    render()
  }
  cancel.addEventListener('click', stop)
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      stop()
    } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      form.requestSubmit()
    }
  })
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const changed = [...fields.querySelectorAll('textarea')]
      .map((field) => ({ field, text: field.value.replace(/\s+/g, ' ').trim() }))
      .filter(({ field, text }) => text !== field.dataset.text)
    const empty = changed.find(({ text }) => !text)
    if (empty) return empty.field.focus()
    if (saving) return
    saving = true
    save.disabled = true
    try {
      for (const { field, text } of changed) {
        await request(
          'edit-line',
          {
            roomId,
            callId,
            speaker: field.dataset.key,
            startMs: Number(field.dataset.start),
            text
          },
          'line-edited',
          (message) => message.callId === callId
        )
        field.dataset.text = text
      }
      stop()
    } catch (err) {
      report(err)
      save.disabled = false
      toast(t("Couldn't save the correction: {error}", { error: err.message }))
    } finally {
      saving = false
      bus.send('get-notes', { roomId, callId })
    }
  })
  const row = el('div', 'actions notes-turn__actions')
  row.append(save, cancel)
  form.append(fields, held.note, row)
  return form
}

function lineField(callId, segment, held) {
  const place = placeOf(callId, segment)
  const field = el('textarea', 'input notes-turn__field')
  field.rows = 1
  field.dir = 'auto'
  field.required = true
  field.value = drafts.get(place) ?? segment.text
  field.dataset.place = place
  field.dataset.key = segment.key
  field.dataset.start = String(segment.startMs)
  field.dataset.text = segment.text
  field.setAttribute('aria-label', t('Line at {time}', { time: clock(segment.startMs) }))
  held.watch(field, TEXT.lineEdit, { hard: true })
  field.addEventListener('input', () => drafts.set(place, field.value))
  return field
}

function editedMark(roomId, segment) {
  const said = el('span', 'notes-turn__said', t('Heard: {text}', { text: segment.original }))
  said.dir = 'auto'
  said.translate = false
  said.hidden = true
  const mark = el('button', 'notes-turn__edited', t('edited|line'))
  mark.type = 'button'
  mark.title = t('Corrected by {name}. Show what was heard', {
    name: nameOf(roomId, segment.editedBy)
  })
  mark.setAttribute('aria-expanded', 'false')
  mark.addEventListener('click', () => {
    said.hidden = !said.hidden
    mark.setAttribute('aria-expanded', String(!said.hidden))
  })
  const both = el('span', 'notes-turn__mark')
  both.append(mark, said)
  return both
}

function voiceName(roomId, callId, segment, render) {
  const place = placeOf(callId, segment) + '/' + segment.voice
  if (renaming !== place) {
    const button = el('button', 'notes-turn__name notes-turn__rename', segment.name)
    button.type = 'button'
    button.title = t('Rename this voice')
    button.setAttribute('aria-label', t('Rename {name}', { name: segment.name }))
    button.addEventListener('click', () => {
      renaming = place
      renamed = segment.name
      render()
      document.querySelector('.notes-turn__rename-input')?.select()
    })
    return button
  }
  const form = el('form', 'notes-turn__rename-form')
  const input = el('input', 'input notes-turn__rename-input')
  input.type = 'text'
  input.dir = 'auto'
  input.autocomplete = 'off'
  input.value = renamed
  input.setAttribute('aria-label', t('New name for {name}', { name: segment.name }))
  const names = el('datalist')
  names.id = 'notes-turn-names-' + segment.startMs + '-' + segment.voice
  for (const name of hintsFor(roomId)) {
    const option = el('option')
    option.value = name
    names.append(option)
  }
  input.setAttribute('list', names.id)
  const held = limitNote(el('span'))
  held.watch(input, TEXT.speakerName, { hard: true })
  input.addEventListener('input', () => (renamed = input.value))
  const stop = () => {
    renaming = null
    render()
  }
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      stop()
    }
  })
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const name = input.value.trim()
    if (!name || name === segment.name) return stop()
    input.disabled = true
    try {
      await request(
        'name-speaker',
        { roomId, callId, speaker: segment.key, voice: segment.voice, name },
        'speaker-named',
        (message) => message.callId === callId
      )
      stop()
      bus.send('get-notes', { roomId, callId })
    } catch (err) {
      report(err)
      input.disabled = false
      toast(t("Couldn't rename the voice: {error}", { error: err.message }))
    }
  })
  form.append(input, names, held.note)
  return form
}
