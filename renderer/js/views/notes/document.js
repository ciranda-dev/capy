import { getMe } from '../../me.js'
import { t, rtl } from '../../i18n.js'
import { attempt, listOf } from '../../safe.js'
import { clock } from '../call/insights.js'
import { pollExport } from '../call/polls.js'
import { keptQuestions, cleanQuestion } from '../call/questions.js'
import {
  fileName,
  fileNameOf,
  longDay,
  shortDay,
  notesMarkdown,
  notesHtml,
  notesFooter,
  saveText
} from '../../export.js'
import {
  rooms,
  tasks,
  who,
  nameOf,
  ownerName,
  whenOf,
  shownMinutes,
  sourceNow,
  titleOf
} from './state.js'

export function minutesText(open, notes, roomId) {
  const m = shownMinutes(open, notes)
  const lines = ['# ' + m.title, '', whenOf(notes), '', m.summary, '']
  const list = (title, items, format) => {
    if (!items || items.length === 0) return
    lines.push('## ' + title, '')
    for (const entry of items) lines.push(format(entry))
    lines.push('')
  }
  list(t('Attendees'), notes.people, (p) => '- ' + nameOf(roomId, p.key))
  list(
    t('Agenda'),
    m.agenda,
    (a) => '- [' + (a.covered ? 'x' : ' ') + '] ' + a.title + (a.summary ? ': ' + a.summary : '')
  )
  list(t('Decisions'), m.decisions, (text) => '- ' + text)
  list(
    t('Action items'),
    m.actionItems,
    (a) => '- [ ] ' + a.task + (a.owner ? ' — ' + a.owner : '') + (a.due ? ' (' + a.due + ')' : '')
  )
  list(t('Topics'), m.topics, (topic) => '- **' + topic.title + '**: ' + topic.summary)
  list(t('Open questions'), m.openQuestions, (text) => '- ' + text)
  list(t('Next steps'), m.nextSteps, (text) => '- ' + text)
  return lines.join('\n').trim() + '\n'
}

export function transcriptText(open, notes, roomId) {
  const lines = [titleOf(open, notes, roomId), whenOf(notes), '']
  let last = null
  let turn = null
  for (const segment of notes.segments) {
    if (!segment.text) continue
    if (!last || !sameVoice(last, segment) || segment.startMs - last.endMs > 1500) {
      turn = {
        at: clock(segment.startMs),
        name: segment.name || nameOf(roomId, segment.key),
        words: []
      }
      lines.push(turn)
    }
    turn.words.push(segment.text)
    last = segment
  }
  const text = lines.map((line) =>
    typeof line === 'string' ? line : `[${line.at}] ${line.name}: ${line.words.join(' ')}`
  )
  return text.join('\n').trim() + '\n'
}

export function saveTranscript(open, notes, roomId) {
  const title = fileName(titleOf(open, notes, roomId))
  return saveText(
    fileNameOf(t('{title} transcript', { title }), 'txt'),
    transcriptText(open, notes, roomId)
  )
}

export function hasDocument(open, notes, roomId, callId, sharedText) {
  return (
    notes.people.length > 0 ||
    !!shownMinutes(open, notes) ||
    listOf(notes.marks).some((mark) => mark?.kind === 'decision') ||
    (tasks.get(roomId) || []).some((task) => task.callId === callId) ||
    !!sharedText() ||
    listOf(notes.polls).length > 0 ||
    listOf(keptQuestions(callId) ?? notes.questions).some(
      (question) => question && !question.hidden
    ) ||
    notes.segments.some((segment) => segment.text)
  )
}

export function saveMarkdown(docOf) {
  const doc = docOf()
  return saveText(
    fileNameOf(t('{title} notes', { title: fileName(doc.title) }), 'md'),
    notesMarkdown(doc)
  )
}

export async function savePdf(docOf, { busy, ready }) {
  const save = window.bridge?.savePdf
  if (typeof save !== 'function') throw new Error('Saving needs the app')
  const doc = docOf()
  const file = {
    name: fileNameOf(t('{title} notes', { title: fileName(doc.title) }), 'pdf'),
    html: notesHtml(doc, { rtl }),
    footer: notesFooter(doc),
    rtl
  }
  busy()
  const result = await save(file, ready)
  if (result?.ok) return 'saved'
  return result?.reason === 'cancelled' || result?.reason === 'busy' ? 'cancelled' : 'failed'
}

export function documentOf(notes, roomId, callId, { open, shared, chapters }) {
  const room = rooms.get(roomId)
  const meeting = notes.meeting || null
  const minutes = shownMinutes(open, notes)
  const nameOrTag = (key) => attempt(() => nameOf(roomId, key), '')
  return {
    eyebrow:
      (meeting ? t('MEETING NOTES · {title}', { title: meeting.title }) : t('CALL NOTES')) +
      (room?.name ? ' · ' + room.name : ''),
    title: titleOf(open, notes, roomId),
    when: whenOf(notes, { long: true }),
    date: longDay(notes.startedAt),
    people: notes.people.map((person) => nameOrTag(person.key)),
    minutes: minutes && {
      by: who(roomId, minutes.by).me ? null : nameOrTag(minutes.by) || '#',
      summary: typeof minutes.summary === 'string' ? minutes.summary : '',
      agenda: listOf(minutes.agenda),
      decisions: listOf(minutes.decisions),
      actionItems: listOf(minutes.actionItems),
      topics: listOf(minutes.topics),
      openQuestions: listOf(minutes.openQuestions),
      nextSteps: listOf(minutes.nextSteps),
      approved: approvedOf(open, notes, roomId)
    },
    decisions: listOf(notes.marks)
      .filter((mark) => mark?.kind === 'decision')
      .map((mark) => ({
        text: mark.text || t('Decision at {time}', { time: clock(mark.momentMs) }),
        by: nameOrTag(mark.by),
        at: clock(mark.momentMs)
      })),
    tasks: (tasks.get(roomId) || [])
      .filter((task) => task && task.callId === callId)
      .map((task) => ({
        title: task.title,
        owner: ownerName(roomId, task.owner),
        due: task.dueAt ? shortDay(task.dueAt) : task.due || '',
        done: !!task.done
      })),
    shared: shared?.loaded && shared.callId === callId ? shared.view.blocks() : [],
    polls: listOf(notes.polls)
      .map((poll) => attempt(() => pollExport(poll, (key) => who(roomId, key)), null))
      .filter(Boolean),
    questions: questionsOf(listOf(keptQuestions(callId) ?? notes.questions), nameOrTag),
    transcript: { items: transcriptItems(notes, roomId, chapters.listOf(callId)) }
  }
}

function questionsOf(list, nameOrTag) {
  const shown = list.map(cleanQuestion).filter((question) => question && !question.hidden)
  return [
    ...shown.filter((question) => question.answered),
    ...shown.filter((question) => !question.answered)
  ].map((question) => ({
    text: question.text,
    by: question.anon ? t('Anonymous') : nameOrTag(question.by),
    votes: question.votes,
    answered: question.answered,
    at: question.answeredMs ? clock(question.answeredMs) : ''
  }))
}

function approvedOf(open, notes, roomId) {
  const shared = notes.minutes
  if (!shared || !sourceNow(open, notes).roomShown || shownMinutes(open, notes) === null) {
    return null
  }
  if (typeof shared.digest !== 'string' || !/^[0-9a-f]{64}$/.test(shared.digest)) return null
  const me = getMe()?.key
  const keys = listOf(shared.approvedBy)
    .filter((key) => typeof key === 'string')
    .sort((a, b) => (a === me ? -1 : b === me ? 1 : 0))
  if (keys.length === 0) return null
  return { names: keys.map((key) => nameOf(roomId, key)), digest: shared.digest }
}

function transcriptItems(notes, roomId, titled) {
  const items = []
  let last = null
  let turn = null
  let speaker = null
  let next = 0
  for (const segment of notes.segments) {
    if (!segment.text) continue
    while (next < titled.length && titled[next].startMs <= segment.startMs) {
      if (titled[next].title) items.push({ chapter: titled[next].title })
      next++
      last = null
    }
    if (!last || !sameVoice(last, segment) || segment.startMs - last.endMs > 1500) {
      turn = {
        at: clock(segment.startMs),
        name: segment.name || nameOf(roomId, segment.key),
        words: [],
        next: speaker !== null && !sameVoice(speaker, segment)
      }
      items.push(turn)
      speaker = segment
    }
    turn.words.push(segment.text)
    last = segment
  }
  return items.map((item) => (item.words ? { ...item, words: item.words.join(' ') } : item))
}

function sameVoice(a, b) {
  return a.key === b.key && a.voice === b.voice
}
