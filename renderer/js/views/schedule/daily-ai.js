// The daily written for you, two boxes for the check-in's dialog (checkin.js).
//
// draftBox: a draft of YOUR check-in from what YOU said in the standup. The worker hands over
// only the lines this identity signed (`get-checkin-source`), the LLM on this computer writes
// the draft, and it comes back to this window and no further: it is not a record, nobody else
// sees it, and nothing is saved until you press Save in the form (a draft only fills the form,
// and what you had typed stays). Each point brings the words of yours it comes from, and the
// ones the worker could not find in them are not shown. It is marked as a draft, written here.
//
// weekBox: on a Friday, the week's saved check-ins of that meeting in one place: what each
// person reported (from the check-ins themselves) and, when you ask, a short summary the LLM on
// this computer writes from them. It posts to the room only with your click, as your message.
//
// Both sit in boxes of a fixed size, so nothing moves as they work. Everything a peer
// wrote goes on screen as text (textContent), never as HTML.
import * as bus from '../../bus.js'
import * as ai from '../../ai.js'
import { request } from '../../request.js'
import { copyButton } from '../../copy.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { h } from '../chat/dom.js'
import { t } from '../../i18n.js'
import { attempt, each, listOf, numberOf, report, safely, textOf, within } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { aiNotice } from '../../ui/ai-notice.js'

const FIELDS = [
  ['yesterday', () => t('Yesterday')],
  ['today', () => t('Today')],
  ['blockers', () => t('Blockers')]
]

const sameCheckin = (ref) => (m) => m.meetingId === ref.meetingId && m.occurrence === ref.occurrence

const MAX_POINT = 600 // a point of a draft or a digest, as long as a check-in field
const MAX_POINTS = 50
const MAX_PEOPLE = 200
const ASKED_MS = 30000 // how long the model's readiness may take before it is taken as silent

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)

// The worker's lines of what you said, or a throw: [{ startMs, text }]
function saneLines(source) {
  if (!isObject(source)) throw new TypeError('the check-in source is not an object')
  return each(listOf(source.lines).slice(-200), (line) => {
    if (!isObject(line)) throw new TypeError('a line is not an object')
    return { ...line, startMs: numberOf(line.startMs, 0), text: textOf(line.text, 2000) }
  })
}

// The model's draft as this window shows it: { yesterday, today, blockers, items: [{ field, text,
// quote }], dropped }, every field of the type it should be, or a throw when it is no draft
function saneDraft(raw) {
  if (!isObject(raw)) throw new TypeError('the draft is not an object')
  return {
    ...raw,
    yesterday: textOf(raw.yesterday, 4 * MAX_POINT),
    today: textOf(raw.today, 4 * MAX_POINT),
    blockers: textOf(raw.blockers, 4 * MAX_POINT),
    dropped: Math.max(0, Math.floor(numberOf(raw.dropped, 0))),
    items: each(listOf(raw.items).slice(0, 3 * MAX_POINTS), (item) => {
      if (!isObject(item)) throw new TypeError('a point is not an object')
      return {
        ...item,
        field: textOf(item.field, 20),
        text: textOf(item.text, MAX_POINT),
        quote: textOf(item.quote, MAX_POINT)
      }
    })
  }
}

// The model is here, or it is not: a worker silent for too long is no
function llmReady() {
  return within(ai.ready('llm'), ASKED_MS, t('The AI stopped answering.'))
}

// ---- A draft of your own check-in

// ref: { roomId, meetingId, occurrence }. `closed()`: the call ended, so it can't be saved.
// `use(draft)`: puts the draft's points in the form (without saving). Returns the element and a
// `repaint()` for when the check-in closes
export function draftBox(ref, { closed, use }) {
  const element = h('section', { class: 'checkin-draft', 'aria-live': 'polite' })
  let phase = 'idle' // idle, reading, writing, ready, used, none, empty, no-model, failed
  let draft = null
  let error = ''
  let running = 0 // which run is current, so a dismissed one does not land

  // The box always shows something: its parts, or a line saying one couldn't be shown
  function paint() {
    try {
      element.dataset.phase = closed() ? 'closed' : phase
      element.replaceChildren(...view())
    } catch (err) {
      report(err)
      element.replaceChildren(brokenItem('p', 'checkin-draft__text is-muted'))
    }
  }

  function view() {
    const title = h(
      'span',
      { class: 'checkin-draft__title' },
      icon('sparkle'),
      t('Draft from what you said')
    )
    if (closed()) {
      return [
        h('div', { class: 'checkin-draft__head' }, title),
        h(
          'p',
          { class: 'checkin-draft__text is-muted' },
          t('The call has ended, so the check-in is closed.')
        )
      ]
    }
    const tag = h('span', { class: 'checkin-draft__tag mono' }, t('NOT SAVED · ONLY YOU SEE IT'))
    if (phase === 'ready' && draft) {
      const body = h('div', { class: 'checkin-draft__body' })
      for (const [field, label] of FIELDS) {
        const items = draft.items.filter((item) => item.field === field)
        if (items.length === 0) continue
        const points = h('div', { class: 'checkin-draft__points' })
        points.append(
          ...each(
            items,
            (item) =>
              h(
                'p',
                {
                  class: 'checkin-draft__point',
                  title: t('You said: “{words}”', { words: item.quote })
                },
                item.text
              ),
            () => brokenItem('p', 'checkin-draft__point')
          )
        )
        const section = h(
          'div',
          { class: 'checkin-draft__field' },
          h('h4', { class: 'checkin-draft__label mono' }, label().toUpperCase()),
          points
        )
        body.append(section)
      }
      const useButton = h(
        'button',
        { type: 'button', class: 'btn btn--primary checkin-draft__use' },
        t('Use this draft')
      )
      useButton.addEventListener(
        'click',
        safely(() => {
          use(draft)
          phase = 'used'
          paint()
        })
      )
      const dismiss = h(
        'button',
        { type: 'button', class: 'btn btn--quiet checkin-draft__dismiss' },
        t('Dismiss')
      )
      dismiss.addEventListener(
        'click',
        safely(() => {
          running++
          phase = 'idle'
          draft = null
          paint()
        })
      )
      const note =
        draft.dropped > 0
          ? t(
              'Written on this computer from your own words. {count} point(s) left out: they are not in what you said.',
              {
                count: draft.dropped
              }
            )
          : t('Written on this computer from your own words.')
      return [
        h('div', { class: 'checkin-draft__head' }, title, tag),
        body,
        h(
          'div',
          { class: 'checkin-draft__foot' },
          useButton,
          dismiss,
          h('span', { class: 'checkin-draft__note' }, note)
        ),
        aiNotice('checkin-draft__notice')
      ]
    }
    const text = {
      idle: () =>
        t(
          'Capy can write your check-in from your own words in this call, on this computer. Nothing is saved until you press Save.'
        ),
      reading: () => t('Reading what you said…'),
      writing: () => t('Writing it on this computer…'),
      used: () => t('Added to your check-in below. Read it, change it, and press Save.'),
      none: () =>
        t(
          'Nothing you said in this call yet. Your voice is written down on this computer while your microphone is on.'
        ),
      empty: () => t('What you said has no yesterday, today or blocker in it.'),
      'no-model': () => t('Download a model in Settings → Notes & AI to write drafts.'),
      failed: () => t("Couldn't write the draft: {error}", { error: t(error) })
    }[phase]()
    const busy = phase === 'reading' || phase === 'writing'
    const go = h(
      'button',
      { type: 'button', class: 'btn checkin-draft__go', disabled: busy },
      icon('sparkle'),
      phase === 'idle'
        ? t('Write a draft')
        : phase === 'failed'
          ? t('Try again')
          : t('Write it again')
    )
    go.addEventListener('click', safely(write))
    return [
      h('div', { class: 'checkin-draft__head' }, title, tag),
      h(
        'p',
        {
          class: 'checkin-draft__text' + (phase === 'idle' || phase === 'used' ? '' : ' is-muted')
        },
        text
      ),
      h('div', { class: 'checkin-draft__foot' }, go)
    ]
  }

  async function write() {
    const run = ++running
    draft = null
    try {
      phase = 'reading'
      paint()
      const source = await request('get-checkin-source', ref, 'checkin-source', sameCheckin(ref))
      if (run !== running) return
      const lines = saneLines(source)
      if (lines.length === 0) phase = 'none'
      else if (!(await llmReady())) {
        if (run !== running) return
        phase = 'no-model'
      } else {
        if (run !== running) return
        phase = 'writing'
        paint()
        // a model that goes quiet rejects ('The AI stopped answering.'): Try again is there
        const done = await ai.draftCheckin(lines)
        if (run !== running) return
        draft = saneDraft(done?.draft)
        phase = draft.items.length > 0 ? 'ready' : 'empty'
      }
    } catch (err) {
      if (run !== running) return
      report(err)
      phase = 'failed'
      error = textOf(err?.message, 300) || t("This part couldn't be shown.")
    }
    paint()
  }

  paint()
  return { element, repaint: paint }
}

// ---- The week's dailies, on a Friday

// 2026-10-23 → true
export function isFriday(occurrence) {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(textOf(occurrence, 20))
  if (!found) return false
  const at = Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3]))
  return Number.isFinite(at) && new Date(at).getUTCDay() === 5
}

// The worker's week as this window draws it, or a throw: days (what the AI reads) and the digest
// of what each person reported
function saneWeek(raw) {
  if (!isObject(raw)) throw new TypeError('the week is not an object')
  return {
    ...raw,
    monday: textOf(raw.monday, 20),
    sunday: textOf(raw.sunday, 20),
    days: each(listOf(raw.days).slice(0, 7), (day) => {
      if (!isObject(day)) throw new TypeError('a day is not an object')
      return { ...day, entries: listOf(day.entries).filter(isObject).slice(0, MAX_PEOPLE) }
    }),
    digest: each(listOf(raw.digest).slice(0, MAX_PEOPLE), (person) => {
      if (!isObject(person)) throw new TypeError('a person is not an object')
      return {
        ...person,
        name: textOf(person.name, 100),
        done: listOf(person.done)
          .map((point) => textOf(point, MAX_POINT))
          .filter(Boolean)
          .slice(0, MAX_POINTS),
        blockers: each(listOf(person.blockers).slice(0, MAX_POINTS), (blocker) => {
          if (!isObject(blocker)) throw new TypeError('a blocker is not an object')
          return {
            ...blocker,
            text: textOf(blocker.text, MAX_POINT),
            state: textOf(blocker.state, 10)
          }
        })
      }
    })
  }
}

// ref: { roomId, meetingId, occurrence, title }
export function weekBox(ref) {
  const element = h('section', { class: 'checkin-week', 'aria-live': 'polite' })
  let week = null // the worker's week-checkins
  let digest = [] // what each person reported, from the worker (workers/lib/daily.js weekDigest)
  let failure = ''
  // phase: 'idle' | 'writing' | 'done' | 'failed' | 'no-model'
  let summary = { phase: 'idle', text: '', error: '' }

  // The week as the room has it now: read when the box opens, and again when the room's check-ins
  // change while it is open (a person saved theirs)
  let reading = false
  function read() {
    if (reading) return
    reading = true
    request('get-week-checkins', ref, 'week-checkins', sameCheckin(ref))
      .then((found) => {
        let sane
        try {
          sane = saneWeek(found)
        } catch (err) {
          report(err)
          throw new Error(t("This part couldn't be shown."))
        }
        week = sane
        digest = sane.digest
        failure = ''
        paint()
      })
      .catch((err) => {
        report(err)
        failure = textOf(err?.message, 300) || t("This part couldn't be shown.")
        paint()
      })
      .finally(() => {
        reading = false
      })
  }
  const off = bus.on(
    'checkins',
    safely(({ roomId }) => {
      if (roomId !== ref.roomId) return
      if (!element.isConnected) {
        if (week || failure) off() // the dialog closed
        return
      }
      read()
    })
  )
  read()

  // The box always shows something: its parts, or a line saying one couldn't be shown
  function paint() {
    try {
      element.replaceChildren(...view())
    } catch (err) {
      report(err)
      element.replaceChildren(brokenItem('p', 'checkin-week__text is-muted'))
    }
  }

  function count() {
    return week ? week.days.reduce((sum, day) => sum + day.entries.length, 0) : 0
  }

  function view() {
    const head = h(
      'div',
      { class: 'checkin-week__head' },
      h('span', { class: 'checkin-week__title' }, icon('calendar'), t('The week in dailies')),
      summary.phase === 'done'
        ? h('span', { class: 'checkin-week__tag mono' }, t('AI · ON THIS COMPUTER'))
        : null
    )
    if (failure) {
      const again = h(
        'button',
        { type: 'button', class: 'btn checkin-week__go' },
        icon('sparkle'),
        t('Try again')
      )
      again.addEventListener(
        'click',
        safely(() => {
          failure = ''
          week = null
          paint()
          read()
        })
      )
      return [
        head,
        h(
          'p',
          { class: 'checkin-week__text is-muted' },
          t("Couldn't read the week: {error}", { error: failure })
        ),
        h('div', { class: 'checkin-week__foot' }, again)
      ]
    }
    if (!week) {
      return [head, h('p', { class: 'checkin-week__text is-muted' }, t('Reading the week…'))]
    }
    if (count() === 0) {
      return [
        head,
        h('p', { class: 'checkin-week__text is-muted' }, t('Nobody saved a daily this week yet.'))
      ]
    }
    const out = [head]
    const text = {
      idle: () => null,
      writing: () => t('Writing it on this computer…'),
      'no-model': () =>
        t(
          'Download a model in Settings → Notes & AI for a written summary. What each person reported is below.'
        ),
      failed: () => t("Couldn't write the summary: {error}", { error: t(summary.error) }),
      done: () => summary.text
    }[summary.phase]()
    if (text) {
      out.push(
        h(
          'p',
          { class: 'checkin-week__text' + (summary.phase === 'done' ? '' : ' is-muted') },
          text
        )
      )
    }
    if (summary.phase === 'done') out.push(aiNotice('checkin-week__notice'))
    const list = h('div', { class: 'checkin-week__people' })
    list.append(
      ...each(
        digest,
        (person) => {
          const rows = h(
            'div',
            { class: 'checkin-week__person' },
            h('span', { class: 'checkin-week__name' }, person.name)
          )
          if (person.done.length > 0) {
            rows.append(
              h(
                'span',
                { class: 'checkin-week__row' },
                h('b', { class: 'mono' }, t('DONE')),
                person.done.join(' · ')
              )
            )
          }
          for (const blocker of person.blockers) {
            const state =
              blocker.state === 'done'
                ? t('task done')
                : blocker.state === 'open'
                  ? t('task open')
                  : ''
            rows.append(
              h(
                'span',
                { class: 'checkin-week__row is-blocked' },
                h('b', { class: 'mono' }, t('BLOCKER')),
                blocker.text + (state ? ' · ' + state : '')
              )
            )
          }
          return rows
        },
        () => brokenItem('div', 'checkin-week__person')
      )
    )
    out.push(list)
    const foot = h('div', { class: 'checkin-week__foot' })
    const write = h(
      'button',
      { type: 'button', class: 'btn checkin-week__go', disabled: summary.phase === 'writing' },
      icon('sparkle'),
      summary.phase === 'done' ? t('Write it again') : t('Write a summary')
    )
    write.addEventListener('click', safely(summarize))
    foot.append(write)
    if (summary.phase === 'done') {
      const post = h(
        'button',
        { type: 'button', class: 'btn btn--primary checkin-week__post' },
        t('Post to the room')
      )
      post.addEventListener(
        'click',
        safely(() => {
          bus.send('add-message', { roomId: ref.roomId, text: postText() })
          toast(t('Posted to the room'))
        })
      )
      foot.append(post, copyButton(postText, { label: t('Copy') }))
    }
    out.push(
      foot,
      h(
        'p',
        { class: 'checkin-week__note' },
        t('Written from the dailies people saved. Check it before you share it.')
      )
    )
    return out
  }

  async function summarize() {
    summary = { phase: 'writing', text: '', error: '' }
    paint()
    try {
      if (!(await llmReady())) {
        summary = { phase: 'no-model', text: '', error: '' }
        return paint()
      }
      // a model that goes quiet rejects ('The AI stopped answering.'): it is a failure, not a wait
      const done = await ai.summarizeWeek(week.days)
      const text = textOf(done?.summary?.summary, 2000)
      if (!text) throw new Error(t("This part couldn't be shown."))
      summary = { phase: 'done', text, error: '' }
    } catch (err) {
      report(err)
      summary = {
        phase: 'failed',
        text: '',
        error: textOf(err?.message, 300) || t("This part couldn't be shown.")
      }
    }
    paint()
  }

  // What the room gets if you post it: whose AI wrote it first (readers' "this computer" would
  // be their own), then the summary and who reported what. A long week loses its end, never
  // the mark
  function postText() {
    const lines = [
      t('Written by the AI on the computer of whoever posted this, from the week’s dailies.'),
      '',
      t('The week in dailies · {from} to {to}', { from: week.monday, to: week.sunday }),
      '',
      summary.text
    ]
    for (const person of digest) {
      lines.push('', person.name)
      if (person.done.length > 0) {
        lines.push('- ' + t('Done: {points}', { points: person.done.join('; ') }))
      }
      for (const blocker of person.blockers) {
        lines.push('- ' + t('Blocker: {point}', { point: blocker.text }))
      }
    }
    const text = lines.join('\n')
    return text.length <= 4000 ? text : text.slice(0, 3999) + '…'
  }

  paint()
  return element
}
