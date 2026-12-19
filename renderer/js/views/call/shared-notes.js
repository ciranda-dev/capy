import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import * as model from './note-model.js'
import { drawPeople, drawStart, el, lineMenu, paintRow, rowOf } from './note-rows.js'
import { attempt } from '../../safe.js'
import { limitNote } from '../../ui/limit.js'

const MAX_OPS = 50
const IDLE = 4000

export function createNotes({
  roomId,
  callId,
  me,
  who,
  people,
  readOnly = false,
  suggested = null,
  onActivity = () => {},
  onLoad = () => {}
}) {
  const records = new Map()
  const overlay = new Map()
  const mine = new Map()
  const bases = new Map()
  const waiting = new Set()
  const drafts = new Map()
  const taskDone = new Map()
  const rows = new Map()
  const typing = { timer: null, idle: null, id: null, text: '' }
  let loaded = false
  let started = false
  let edited = false
  let saveTimer = null
  let expiry = null
  let active = null
  let menu = null
  let picker = null
  let focusNext = null
  let reattaching = false
  let destroyed = false

  const element = el('section', 'notes-doc')
  const bar = el('div', 'notes-doc__bar')
  const status = el('span', 'notes-doc__status')
  status.setAttribute('role', 'status')
  const held = limitNote(el('span', 'notes-doc__limit'))
  bar.append(status, held.note)
  const list = el('ol', 'notes-doc__list')
  list.setAttribute('aria-label', t('Shared notes'))
  const start = el('div', 'notes-start')
  const adder = el('button', 'btn btn--sm btn--quiet notes-doc__add')
  adder.type = 'button'
  adder.append(icon('plus'), document.createTextNode(t('Add a line')))
  adder.addEventListener('click', () => {
    const all = model.lines(everything())
    add({ after: all[all.length - 1] || null, focus: true })
  })
  adder.hidden = readOnly
  element.append(bar, list, start, adder)

  const offs = [
    bus.on('note', (message) => {
      if (message.roomId === roomId && message.callId === callId) take(message.blocks || [])
    }),
    bus.on('note-live', (message) => {
      if (message.roomId === roomId && message.boardId === callId) heard(message.from, message.note)
    }),
    bus.on('tasks', (message) => {
      if (message.roomId !== roomId || message.open) return
      for (const task of message.tasks || []) taskDone.set(task.id, task.done)
      draw()
    }),
    bus.on('error', ({ request, roomId: id, message }) => {
      if (id !== roomId) return
      if (request === 'note-save' && !readOnly) failed(message)
      if (request === 'note-task') toast(t(message))
    })
  ]
  bus.send('watch-note', { roomId, callId })
  bus.send('get-note', { roomId, callId })
  bus.send('get-tasks', { roomId })

  function take(blocks) {
    let others = false
    for (const block of blocks) {
      if (!block || typeof block.id !== 'string') continue
      const old = records.get(block.id)
      records.set(block.id, block)
      waiting.delete(block.id)
      if (old && old.at === block.at && old.by === block.by) continue
      if (block.by !== me) others = true
      settle(block)
    }
    const first = !loaded
    loaded = true
    for (const [from, draft] of drafts) {
      const block = records.get(draft.id)
      if (block && block.by === from && block.text === draft.text) drafts.delete(from)
    }
    draw()
    if (first) onLoad()
    if (first && !readOnly) begin()
    else if (others) onActivity()
    if ([...overlay.values()].some((entry) => entry.dirty)) flushLater(0)
  }

  function settle(block) {
    const entry = overlay.get(block.id)
    const written = mine.get(block.id)
    if (block.by === me) {
      if (written && written.at === null && block.text === written.text) written.at = block.at
    } else if (written) {
      if (model.lostEdit(written, block, me)) rescue(block, written)
      else if (model.seenBySomeone(written, block, me)) mine.delete(block.id)
    }
    if (entry && !entry.dirty && (block.by !== me || model.covers(block, entry.fields))) {
      overlay.delete(block.id)
    }
    if (block.by === me || !entry?.dirty) bases.set(block.id, block.at)
  }

  function rescue(block, written) {
    mine.delete(block.id)
    if (written.text.trim() === '') return
    const kind = block.kind === 'heading' ? 'text' : block.kind
    if (add({ after: block, kind, text: written.text })) {
      toast(t('Your words were edited at the same time. They are kept in a new line.'))
    }
  }

  function shown(id) {
    const record = records.get(id)
    const entry = overlay.get(id)
    if (!record && !entry) return null
    return { ...(record || {}), ...(entry ? entry.fields : {}), id }
  }

  function everything() {
    return [...new Set([...records.keys(), ...overlay.keys()])].map(shown)
  }

  function doneOf(block) {
    return block.task && taskDone.has(block.task) ? taskDone.get(block.task) : !!block.done
  }

  function heard(from, note) {
    if (from === me) return
    model.takeDraft(drafts, from, note, performance.now())
    if (note && active === note.id && typing.id === note.id && model.yields(me, from)) {
      give(note.id)
    }
    clearTimeout(expiry)
    expiry = drafts.size > 0 ? setTimeout(expire, 500) : null
    draw()
  }

  function expire() {
    const now = performance.now()
    for (const [from, draft] of drafts) if (draft.until <= now) drafts.delete(from)
    expiry = drafts.size > 0 ? setTimeout(expire, 500) : null
    draw()
  }

  function give(id) {
    const block = shown(id)
    overlay.delete(id)
    mine.delete(id)
    stopDraft()
    const kind = block.kind === 'heading' ? 'text' : block.kind
    if ((block.text ?? '').trim() !== '' && add({ after: block, kind, text: block.text })) {
      toast(t('Someone was typing here first. Your words are in a new line below.'))
    }
  }

  function sendDraft(id, text) {
    typing.id = id
    typing.text = text
    if (!typing.timer) {
      typing.timer = setTimeout(() => {
        typing.timer = null
        bus.send('note-live', { roomId, callId, note: { id: typing.id, text: typing.text } })
      }, model.DRAFT_EVERY)
    }
    clearTimeout(typing.idle)
    typing.idle = setTimeout(stopDraft, IDLE)
  }

  function stopDraft() {
    clearTimeout(typing.timer)
    clearTimeout(typing.idle)
    const was = typing.id
    typing.timer = typing.idle = typing.id = null
    if (was !== null) bus.send('note-live', { roomId, callId, note: null })
  }

  function edit(id, fields, { now = false } = {}) {
    let entry = overlay.get(id)
    if (!entry) overlay.set(id, (entry = { fields: {}, dirty: false }))
    Object.assign(entry.fields, fields)
    entry.dirty = true
    edited = true
    if (now) flush()
    else flushLater(model.SAVE_AFTER)
    paintStatus()
  }

  function flushLater(ms) {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => flush(), ms)
  }

  // a block made here waits until the room shows it, so the room never sees two new versions of one id
  function flush(ref = null) {
    clearTimeout(saveTimer)
    saveTimer = null
    const ops = []
    for (const [id, entry] of overlay) {
      if (!entry.dirty) continue
      const exists = records.has(id)
      if (!exists && waiting.has(id)) continue
      const block = shown(id)
      const base = exists ? (bases.get(id) ?? records.get(id).at) : 0
      const text = block.deleted ? '' : (block.text ?? '')
      ops.push({
        id,
        kind: block.kind,
        text,
        done: block.kind === 'check' && !!block.done,
        owner: model.ownerKept(text, block.owner || '', people()),
        task: block.task || '',
        pos: block.pos,
        deleted: !!block.deleted,
        base
      })
      if (!exists) waiting.add(id)
      entry.dirty = false
      mine.set(id, { text, base, at: null })
    }
    for (let i = 0; i < ops.length; i += MAX_OPS) {
      const last = i + MAX_OPS >= ops.length
      bus.send('note-save', {
        roomId,
        callId,
        ops: ops.slice(i, i + MAX_OPS),
        ...(ref && last && { ref })
      })
    }
    paintStatus()
    return ops.length > 0
  }

  function failed(message) {
    overlay.clear()
    waiting.clear()
    toast(t(message) + ' ' + t('Your last changes were not saved.'))
    paintStatus(t('Not saved'))
    draw()
  }

  function add({ after = null, kind = 'text', text = '', focus = false }) {
    const all = model.lines(everything())
    if (all.length >= model.MAX_BLOCKS) {
      toast(t('A note holds up to {max} lines', { max: model.MAX_BLOCKS }))
      return null
    }
    const id = model.newId()
    let pos = model.placeAfter(all, after)
    if (pos === null) {
      const places = model.spread(all.length + 1)
      const index = model.afterIndex(all, after)
      all.forEach((item, i) => edit(item.id, { pos: places[i < index ? i : i + 1] }))
      pos = places[index]
    }
    edit(id, { kind, text, done: false, owner: '', task: '', pos, deleted: false }, { now: true })
    if (focus) focusNext = { id, caret: 0 }
    draw()
    return id
  }

  function begin() {
    if (records.size > 0 || overlay.size > 0 || started) return
    const wanted = typeof suggested === 'function' ? suggested() : suggested
    if (wanted && model.templates(t)[wanted]) startFrom(wanted)
  }

  function startFrom(template) {
    started = true
    edited = true
    const blocks =
      template === 'blank' ? [{ kind: 'text', text: '' }] : model.templates(t)[template].blocks
    const ops = model.startOps(blocks)
    for (const { id, base, ...fields } of ops) {
      overlay.set(id, { fields, dirty: false })
      waiting.add(id)
      mine.set(id, { text: fields.text, base, at: null })
    }
    bus.send('note-save', { roomId, callId, ops })
    focusNext = { id: ops.find((op) => op.kind !== 'heading')?.id ?? ops[0].id, caret: 0 }
    paintStatus()
    draw()
  }

  function toggle(id) {
    const block = shown(id)
    const done = !doneOf(block)
    edit(id, { done }, { now: true })
    if (block.task) {
      taskDone.set(block.task, done)
      bus.send('set-task', { roomId, task: { id: block.task, done } })
    }
    draw()
  }

  function remove(id) {
    const all = model.lines(everything())
    const at = all.findIndex((item) => item.id === id)
    const near = all[at - 1] || all[at + 1]
    if (near) focusNext = { id: near.id, caret: -1 }
    edit(id, { deleted: true, text: '' }, { now: true })
    closeMenu()
    draw()
  }

  function makeTask(id) {
    closeMenu()
    const ask = () => bus.send('note-task', { roomId, callId, id })
    const ref = model.newId()
    if (!flush(ref)) {
      ask()
      return
    }
    bus.once('note-saved', (message) => message.ref === ref).then(ask)
  }

  function paintStatus(text = null) {
    if (text !== null) status.textContent = text
    else if (!loaded) status.textContent = t('Opening the notes…')
    else if ([...overlay.values()].some((entry) => entry.dirty) || waiting.size > 0) {
      status.textContent = t('Saving…')
    } else status.textContent = edited ? t('All changes saved') : ''
  }

  function draw() {
    if (destroyed) return
    const all = model.lines(everything())
    const empty = loaded && records.size === 0 && overlay.size === 0
    start.hidden = !empty
    list.hidden = empty
    adder.hidden = readOnly || empty
    if (empty) drawStart(start, readOnly, startFrom)
    for (const [id, row] of rows) {
      if (all.some((block) => block.id === id)) continue
      row.li.remove()
      held.forget(row.input)
      rows.delete(id)
    }
    let ref = list.firstChild
    for (const block of all) {
      const row = rows.get(block.id) || makeRow(block.id)
      attempt(() => paint(row, block))
      if (row.li === ref) ref = ref.nextSibling
      else list.insertBefore(row.li, ref)
    }
    if (menu && !rows.has(menu.id)) closeMenu()
    paintStatus()
    if (focusNext && element.isConnected) {
      const row = rows.get(focusNext.id)
      if (row) {
        row.input.focus()
        const caret = focusNext.caret < 0 ? row.input.value.length : focusNext.caret
        row.input.setSelectionRange(caret, caret)
        focusNext = null
      }
    }
  }

  function paint(row, block) {
    paintRow(row, block, {
      lock: model.holder(drafts, block.id, performance.now()),
      mineNow: active === block.id && overlay.get(block.id)?.dirty,
      done: block.kind === 'check' && doneOf(block),
      who,
      readOnly
    })
  }

  function makeRow(id) {
    const row = rowOf(held)
    const { mark, input, more } = row
    rows.set(id, row)

    mark.addEventListener('click', () => !readOnly && toggle(id))
    more.addEventListener('click', () => (menu?.id === id ? closeMenu() : openMenu(id, row)))
    input.addEventListener('focus', () => {
      active = id
    })
    input.addEventListener('blur', () => {
      if (reattaching || !input.isConnected) return
      if (active === id) active = null
      closePicker()
      stopDraft()
      flush()
      draw()
    })
    input.addEventListener('input', () => typed(id, row))
    input.addEventListener('keydown', (event) => keys(event, id, row))
    return row
  }

  function typed(id, row) {
    let value = row.input.value.replace(/[\r\n]+/g, ' ')
    const block = shown(id)
    const previous = block.text ?? ''
    const mark = block.kind === 'text' && previous.length <= 3 ? model.shortcut(value) : null
    const fields = {}
    if (mark) {
      value = mark.text
      fields.kind = mark.kind
    }
    if (value !== row.input.value) row.input.value = value
    fields.text = value
    const owner = model.ownerKept(value, block.owner || '', people())
    if (owner !== (block.owner || '')) fields.owner = owner
    edit(id, fields)
    sendDraft(id, value)
    mention(id, row)
  }

  function keys(event, id, row) {
    const input = row.input
    if (picker && picker.id === id && pickerKey(event, id, row)) return
    if (event.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (!input.readOnly) enter(id, input)
    } else if (event.key === 'Backspace' && !input.selectionStart && !input.selectionEnd) {
      if (!input.readOnly) backspace(event, id, input)
    } else if (event.key === 'ArrowUp' && input.selectionStart === 0) {
      neighbour(id, -1, event)
    } else if (event.key === 'ArrowDown' && input.selectionStart === input.value.length) {
      neighbour(id, 1, event)
    } else if (event.key === 'Escape' && menu) {
      event.stopPropagation()
      closeMenu()
    }
  }

  function enter(id, input) {
    const block = shown(id)
    const text = input.value
    if (text.trim() === '' && (block.kind === 'bullet' || block.kind === 'check')) {
      edit(id, { kind: 'text', done: false }, { now: true })
      draw()
      return
    }
    const kind = block.kind === 'heading' ? 'text' : block.kind
    const caret = input.selectionStart
    if (caret > 0 && caret < text.length) {
      edit(id, { text: text.slice(0, caret) }, { now: true })
      add({ after: shown(id), kind, text: text.slice(caret), focus: true })
    } else {
      add({ after: block, kind, focus: true })
    }
  }

  function backspace(event, id, input) {
    const block = shown(id)
    if (block.kind !== 'text') {
      event.preventDefault()
      edit(id, { kind: 'text', done: false }, { now: true })
      draw()
    } else if (input.value === '' && model.lines(everything()).length > 1) {
      event.preventDefault()
      remove(id)
    }
  }

  function neighbour(id, step, event) {
    const all = model.lines(everything())
    const next = all[all.findIndex((item) => item.id === id) + step]
    if (!next) return
    event.preventDefault()
    focusNext = { id: next.id, caret: step < 0 ? -1 : 0 }
    draw()
  }

  function mention(id, row) {
    const input = row.input
    const found = model.mentionAt(input.value, input.selectionStart)
    const items = found ? model.peopleFor(people(), found.query).slice(0, 5) : []
    if (!found || items.length === 0) {
      closePicker()
      return
    }
    if (!picker || picker.id !== id) {
      closePicker()
      picker = { id, element: el('ul', 'notes-people'), items, index: 0, start: found.start }
      picker.element.setAttribute('role', 'listbox')
      picker.element.setAttribute('aria-label', t('People in this room'))
      row.li.append(picker.element)
    }
    picker.items = items
    picker.start = found.start
    picker.index = Math.min(picker.index, items.length - 1)
    drawPicker(id, row)
  }

  function drawPicker(id, row) {
    drawPeople(picker.element, picker.items, picker.index, (person) => pick(id, row, person))
  }

  function pickerKey(event, id, row) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1
      picker.index = (picker.index + step + picker.items.length) % picker.items.length
      drawPicker(id, row)
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      pick(id, row, picker.items[picker.index])
    } else if (event.key === 'Escape') {
      closePicker()
    } else return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }

  function pick(id, row, person) {
    const input = row.input
    const name = '@' + (person.name || person.tag) + ' '
    const text = input.value.slice(0, picker.start) + name + input.value.slice(input.selectionStart)
    const caret = picker.start + name.length
    closePicker()
    if (text.length > model.MAX_TEXT) return
    input.value = text
    input.setSelectionRange(caret, caret)
    const block = shown(id)
    edit(id, { text, owner: block.kind === 'check' ? person.key : block.owner || '' })
    sendDraft(id, text)
  }

  function closePicker() {
    picker?.element.remove()
    picker = null
  }

  function openMenu(id, row) {
    closeMenu()
    const block = shown(id)
    const popup = lineMenu(block, {
      readOnly,
      onKind: (kind) => {
        edit(id, { kind, done: kind === 'check' && !!block.done }, { now: true })
        closeMenu()
        draw()
      },
      onTask: () => makeTask(id),
      onDelete: () => remove(id)
    })
    row.li.append(popup)
    menu = { id, element: popup }
    row.more.setAttribute('aria-expanded', 'true')
    popup.querySelector('button')?.focus()
    popup.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      closeMenu()
      row.more.focus()
    })
    setTimeout(() => document.addEventListener('pointerdown', away, true), 0)
  }

  function away(event) {
    if (menu && !menu.element.contains(event.target)) closeMenu()
  }

  function closeMenu() {
    document.removeEventListener('pointerdown', away, true)
    if (!menu) return
    menu.element.remove()
    rows.get(menu.id)?.more.setAttribute('aria-expanded', 'false')
    menu = null
  }

  function nameOf(key) {
    const person = who(key)
    return person.name || '#' + person.tag
  }

  paintStatus()
  draw()

  return {
    element,
    attach(content, ...before) {
      const holding = active ? rows.get(active) : null
      const caret = holding ? [holding.input.selectionStart, holding.input.selectionEnd] : null
      reattaching = true
      content.replaceChildren(...before, element)
      reattaching = false
      draw()
      if (loaded && !readOnly) begin()
      if (holding) {
        queueMicrotask(() => {
          holding.input.focus()
          holding.input.setSelectionRange(caret[0], caret[1])
        })
      }
    },
    hidden() {
      active = null
      closePicker()
      closeMenu()
      stopDraft()
      flush()
    },
    focus() {
      const row = [...rows.values()].find((item) => !item.input.readOnly)
      row?.input.focus()
    },
    text: () => model.plainText(everything(), nameOf, doneOf),
    blocks: () =>
      model.lines(everything()).map((block) => ({
        kind: block.kind,
        text: block.text ?? '',
        done: block.kind === 'check' && !!doneOf(block),
        owner:
          block.kind === 'check' && block.owner && !String(block.text ?? '').includes('@')
            ? nameOf(block.owner)
            : ''
      })),
    count: () => model.lines(everything()).length,
    destroy() {
      if (destroyed) return
      flush()
      destroyed = true
      stopDraft()
      closeMenu()
      clearTimeout(expiry)
      clearTimeout(saveTimer)
      for (const off of offs) off()
      bus.send('unwatch-note', { roomId, callId })
    }
  }
}
