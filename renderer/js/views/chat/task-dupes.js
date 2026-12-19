// Find duplicates: the embedding model on this computer proposes pairs of open tasks of one call
// that may be the same, and a person keeps one of the two or says they aren't the same.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { h } from './dom.js'
import { each, listOf, numberOf, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import * as ai from '../../ai.js'
import { fromLink, plainMeta } from './task-meta.js'

// { roomId, state: 'looking' | 'found' | 'none' | 'model' | 'error', pairs: [{ a, b }] (task ids),
// error } while duplicates are looked for or offered
export let dupes = null
const notSame = new Set() // 'id|id': two tasks a person said are not the same, this session

export function forgetDupes() {
  dupes = null
}

// The open tasks of a call, the only ones compared: two of one call may be the same
export function comparable(room) {
  const open = listOf(room?.tasks).filter(
    (task) =>
      task &&
      !task.done &&
      typeof task.callId === 'string' &&
      task.callId !== '' &&
      typeof task.title === 'string' &&
      task.title.trim() !== ''
  )
  const calls = new Map()
  for (const task of open) calls.set(task.callId, (calls.get(task.callId) || 0) + 1)
  return open.filter((task) => calls.get(task.callId) > 1)
}

// Asks the embedding model on this computer which of them may be the same; nothing changes until
// a person keeps one of a pair
export async function lookForDupes(room, draw) {
  if (!room || room.secure || dupes?.state === 'looking') return
  const roomId = room.id
  const tasks = comparable(room).slice(0, 200) // as many titles as the AI worker takes at once
  if (tasks.length < 2) return
  dupes = { roomId, state: 'looking', pairs: [] }
  draw()
  let next
  try {
    // what is on this computer: the last the AI worker said (it says again after a download),
    // asked only the first time
    if (!ai.lastKnownStatus()) await ai.status()
    if (!ai.hasEmbedModel()) {
      next = { roomId, state: 'model', pairs: [] }
    } else {
      const pairs = await ai.similar(
        tasks.map((task) => task.title.trim().slice(0, 300)),
        tasks.map((task) => task.callId)
      )
      const found = pairs
        .map(({ a, b }) => ({ a: tasks[a].id, b: tasks[b].id }))
        .filter((pair) => !notSame.has(pair.a + '|' + pair.b))
      next = { roomId, state: found.length ? 'found' : 'none', pairs: found }
    }
  } catch (err) {
    next = /No model on this computer/.test(err?.message || '')
      ? { roomId, state: 'model', pairs: [] }
      : { roomId, state: 'error', pairs: [], error: textOf(err?.message, 300) }
  }
  if (dupes?.roomId !== roomId) return // another room since
  dupes = next
  draw()
}

export function dupesView(room, draw) {
  if (!dupes || dupes.roomId !== room.id) return null
  const ai = () => h('span', { class: 'follow-ai' }, icon('sparkle'), t('AI on this computer'))
  const close = () => {
    const button = h(
      'button',
      { type: 'button', class: 'btn btn--sm btn--quiet found-waiting__review' },
      t('Close')
    )
    button.addEventListener(
      'click',
      safely(() => {
        dupes = null
        draw()
      })
    )
    return button
  }
  const line = (text, closing = true) =>
    h(
      'p',
      { class: 'found-waiting task-dupes__line', role: 'status' },
      ai(),
      h('span', { class: 'found-waiting__text' }, text),
      closing ? close() : null
    )
  if (dupes.state === 'looking') return line(t('Looking for duplicates…'), false)
  if (dupes.state === 'none') return line(t('No duplicates found.'))
  if (dupes.state === 'model') {
    return line(
      t(
        'Finding duplicates needs the model Search & ask uses, on this computer. Open Search & ask once to get it.'
      )
    )
  }
  if (dupes.state === 'error') {
    return line(t('Couldn’t look for duplicates: {error}', { error: t(dupes.error) }))
  }
  // the pairs whose two tasks are both still open here
  const byId = new Map(listOf(room.tasks).map((task) => [task?.id, task]))
  dupes.pairs = dupes.pairs.filter(
    (pair) =>
      byId.get(pair.a) && byId.get(pair.b) && !byId.get(pair.a).done && !byId.get(pair.b).done
  )
  if (dupes.pairs.length === 0) return line(t('No duplicates left.'))
  return h(
    'div',
    { class: 'task-dupes' },
    ...each(
      dupes.pairs,
      (pair) => dupeCard(room, byId.get(pair.a), byId.get(pair.b), ai, draw),
      () => brokenItem('div', 'task-dupe')
    )
  )
}

function dupeCard(room, first, second, ai, draw) {
  const side = (kept, dropped) => {
    const button = h(
      'button',
      { type: 'button', class: 'btn btn--sm task-dupe__keep' },
      t('Keep this one')
    )
    button.addEventListener(
      'click',
      safely(() => keepOne(room, kept, dropped, draw))
    )
    return h(
      'div',
      { class: 'task-dupe__row' },
      h(
        'div',
        { class: 'task-dupe__body' },
        h('span', { class: 'task-dupe__title' }, textOf(kept.title, 300)),
        h('div', { class: 'task__meta' }, ...plainMeta(room, kept), fromLink(room, kept))
      ),
      button
    )
  }
  const no = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--quiet task-dupe__no' },
    t('Not the same')
  )
  no.addEventListener(
    'click',
    safely(() => {
      notSame.add(first.id + '|' + second.id)
      dupes.pairs = dupes.pairs.filter((pair) => !(pair.a === first.id && pair.b === second.id))
      draw()
    })
  )
  return h(
    'div',
    { class: 'task-dupe' },
    h('p', { class: 'task-dupe__head' }, ai(), t('These may be the same task')),
    side(first, second),
    side(second, first),
    h(
      'p',
      { class: 'task-dupe__foot' },
      h('span', {}, t('Keeping one removes the other for everyone in the room.')),
      no
    )
  )
}

// One of the two stays, with what only the other had (who it's for, when it's due); the other is
// removed for everyone
function keepOne(room, kept, dropped, draw) {
  const fields = {}
  if (!kept.owner && dropped.owner) fields.owner = dropped.owner
  if (!kept.dueAt && !kept.due && (dropped.dueAt || dropped.due)) {
    fields.due = textOf(dropped.due, 60)
    fields.dueAt = numberOf(dropped.dueAt, 0)
  }
  const change = (task, changes) =>
    bus.send('set-task', { roomId: room.id, task: { id: task.id, ...changes } })
  if (Object.keys(fields).length > 0) change(kept, fields)
  change(dropped, { deleted: true })
  dupes.pairs = dupes.pairs.filter((pair) => pair.a !== dropped.id && pair.b !== dropped.id)
  draw()
}
