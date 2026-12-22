import * as ai from '../../ai.js'
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { t } from '../../i18n.js'
import { clock } from './insights.js'
import { report, attempt, safely, each, listOf, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

export function createChapters({ nameOf, space, onChange: changed }) {
  const onChange = (callId) => attempt(() => changed(callId))

  const calls = new Map()

  const stateOf = (callId) => {
    if (!calls.has(callId)) {
      calls.set(callId, {
        phase: 'idle',
        list: [],
        model: '',
        current: true,
        error: '',
        percentage: 0,
        job: null,
        looked: -1
      })
    }
    return calls.get(callId)
  }

  const spokenOf = (notes) =>
    listOf(notes?.segments).filter(
      (segment) =>
        segment && typeof segment === 'object' && typeof segment.text === 'string' && segment.text
    )

  const cleanOf = (chapters) =>
    listOf(chapters)
      .filter((chapter) => chapter && typeof chapter === 'object')
      .map((chapter) => ({
        startMs: numberOf(chapter.startMs),
        title: textOf(chapter.title, 200)
      }))

  const transcriptOf = (roomId, notes) =>
    spokenOf(notes).map((segment) => ({
      name: segment.name || attempt(() => nameOf(roomId, segment.key), ''),
      startMs: numberOf(segment.startMs),
      endMs: numberOf(segment.endMs),
      text: segment.text
    }))

  function ensure(roomId, callId, notes) {
    attempt(() => lookAt(roomId, callId, notes))
  }

  function lookAt(roomId, callId, notes) {
    const state = stateOf(callId)
    const spoken = spokenOf(notes).length
    const where = space(roomId)
    if (!where || spoken === 0 || state.job || state.looked === spoken) return
    state.looked = spoken
    const job = ai.chapters(where, callId, transcriptOf(roomId, notes), { mode: 'cached' })
    state.job = job
    job.promise
      .then(
        safely((answer) => {
          if (state.job !== job) return
          state.job = null
          if (answer?.chapters) {
            Object.assign(state, {
              phase: 'done',
              list: cleanOf(answer.chapters),
              model: textOf(answer.model, 80),
              current: answer.current !== false
            })
          }
          onChange(callId)
        })
      )
      .catch((err) => {
        if (state.job === job) state.job = null
        if (!err?.noModel && !err?.cancelled) report(err)
      })
  }

  async function make(roomId, callId, notes, redo) {
    const state = stateOf(callId)
    const where = space(roomId)
    if (!where || state.phase === 'writing') return
    attempt(() => state.job?.cancel())
    state.phase = 'writing'
    state.percentage = 0
    state.error = ''
    onChange(callId)
    let job = null
    try {
      job = ai.chapters(where, callId, transcriptOf(roomId, notes), {
        mode: redo ? 'redo' : '',
        onProgress: safely((percentage) => {
          state.percentage = numberOf(percentage)
          onChange(callId)
        })
      })
      state.job = job
      const answer = await job.promise
      if (state.job !== job) return
      Object.assign(state, {
        phase: 'done',
        list: cleanOf(answer?.chapters),
        model: textOf(answer?.model, 80),
        current: true
      })
    } catch (err) {
      if (job && state.job !== job) return
      if (err?.noModel) state.phase = 'no-model'
      else if (err?.cancelled) state.phase = state.list.length > 0 ? 'done' : 'idle'
      else {
        report(err)
        state.phase = 'error'
        state.error = textOf(err?.message, 300)
      }
    } finally {
      if (!job || state.job === job) state.job = null
      onChange(callId)
    }
  }

  const chaptersOf = (callId) => calls.get(callId)?.list || []

  function card(roomId, callId, notes, on) {
    try {
      return drawCard(roomId, callId, notes, on)
    } catch (err) {
      report(err)
      return brokenItem('section', 'notes-chapters')
    }
  }

  function drawCard(roomId, callId, notes, { jump, writing = null }) {
    const state = stateOf(callId)
    const box = el('section', 'notes-chapters')
    box.setAttribute('aria-label', t('Chapters'))
    const head = el('header', 'notes-chapters__head')
    const badge = el('span', 'follow-ai')
    badge.append(icon('sparkle'), document.createTextNode(t('AI chapters')))
    head.append(el('h2', 'notes-chapters__title', t('Chapters')), badge)
    box.append(head)

    if (state.list.length > 0) {
      const ol = el('ol', 'notes-chapters__list')
      ol.append(
        ...each(
          state.list,
          (chapter) => {
            const item = el('li', 'notes-chapters__row')
            const button = el('button', 'notes-chapters__item')
            button.type = 'button'
            button.dataset.start = String(numberOf(chapter.startMs))
            button.append(
              el('span', 'notes-chapters__time mono', clock(chapter.startMs)),
              el('span', 'notes-chapters__name', textOf(chapter.title, 200))
            )
            button.addEventListener(
              'click',
              safely(() => jump(numberOf(chapter.startMs)))
            )
            item.append(button)
            return item
          },
          () => brokenItem('li', 'notes-chapters__row')
        )
      )
      box.append(ol)
    }

    const foot = el('div', 'notes-chapters__foot')
    const after = writing?.state === 'running' || writing?.state === 'waiting' ? writing : null
    if (after && state.phase !== 'writing') {
      box.setAttribute('aria-busy', 'true')
      box.append(afterLine(after))
    } else if (state.phase === 'no-model' || (state.list.length === 0 && ai.noModel('llm'))) {
      box.append(
        el(
          'p',
          'notes-chapters__text',
          t('Chapters need a model. Download one in Settings → Notes & AI.')
        )
      )
      const open = el('button', 'btn btn--primary', t('Open Settings'))
      open.type = 'button'
      open.addEventListener(
        'click',
        safely(() => events.emit('open-settings', { tab: 'notes' }))
      )
      foot.append(open)
    } else if (state.phase === 'writing') {
      box.setAttribute('aria-busy', 'true')
      box.append(
        el(
          'p',
          'notes-chapters__text',
          numberOf(state.percentage)
            ? t('Writing the chapters on this computer ({percent}%)', {
                percent: Math.round(numberOf(state.percentage))
              })
            : t('Writing the chapters on this computer…')
        )
      )
    } else {
      if (state.phase === 'error') {
        box.append(
          el(
            'p',
            'notes-chapters__text',
            t("Couldn't write the chapters: {error}", { error: t(state.error) })
          )
        )
      } else if (state.list.length === 0) {
        box.append(
          el(
            'p',
            'notes-chapters__text',
            t(
              'Give each stretch of this call a title. They are written on this computer and stay on it.'
            )
          )
        )
      } else if (!state.current) {
        box.append(
          el('p', 'notes-chapters__text', t('The transcript grew after these were written.'))
        )
      }
      const redo = state.list.length > 0
      const failed = state.phase === 'error'
      const make_ = el('button', 'btn' + (redo && !failed ? ' btn--quiet' : ' btn--primary'))
      make_.type = 'button'
      make_.append(
        icon('sparkle'),
        document.createTextNode(
          failed ? t('Try again') : redo ? t('Write them again') : t('Add chapters')
        )
      )
      make_.addEventListener(
        'click',
        safely(() => make(roomId, callId, notes, redo))
      )
      foot.append(make_)
      if (redo && state.model) {
        foot.append(aiNotice('notes-chapters__note'))
      }
    }
    if (foot.children.length > 0) box.append(foot)
    return box
  }

  function afterLine(row) {
    const line = el('div', 'notes-chapters__after')
    const counted =
      row.state === 'running' &&
      Number.isInteger(row.done) &&
      Number.isInteger(row.total) &&
      row.total > 1 &&
      row.done <= row.total
    line.append(
      el(
        'p',
        'notes-chapters__text',
        row.state === 'waiting'
          ? t('The chapters are written on this computer after the minutes.')
          : counted
            ? t('Writing the chapters on this computer · {done} of {total} parts', {
                done: row.done,
                total: row.total
              })
            : t('Writing the chapters on this computer…')
      )
    )
    const bar = el('span', 'notes-step__bar')
    if (row.state === 'running') {
      const fill = el('i', 'notes-step__fill' + (counted ? '' : ' is-busy'))
      if (counted) fill.style.width = Math.round((row.done / row.total) * 100) + '%'
      bar.append(fill)
    }
    line.append(bar)
    return line
  }

  function heading(chapter) {
    try {
      return drawHeading(chapter)
    } catch (err) {
      report(err)
      return brokenItem('li', 'notes-chapter')
    }
  }

  function drawHeading(chapter) {
    const item = el('li', 'notes-chapter')
    item.tabIndex = -1
    item.dataset.chapter = String(numberOf(chapter.startMs))
    const mark = el('span', 'notes-chapter__mark')
    mark.append(icon('sparkle'), document.createTextNode(t('Chapter')))
    item.append(
      mark,
      el('span', 'notes-chapter__time mono', clock(chapter.startMs)),
      el('h3', 'notes-chapter__title', textOf(chapter.title, 200))
    )
    return item
  }

  function reload(callId) {
    const state = calls.get(callId)
    if (!state || state.phase === 'writing') return
    state.looked = -1
    onChange(callId)
  }

  return { ensure, card, heading, listOf: chaptersOf, reload }
}
