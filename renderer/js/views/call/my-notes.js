import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { getMe, tagOf } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { limitNote } from '../../ui/limit.js'
import { request } from '../../request.js'
import { TEXT } from '../../limits.js'
import { attempt, report, safely } from '../../safe.js'
import { secureOf } from '../chat/secure.js'
import { h } from '../chat/dom.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'
import { clock } from './insights.js'
import { MAX_OPS, MAX_BLOCKS, SAVE_AFTER, newId, appendOps } from './note-model.js'
import * as model from './my-notes-model.js'

let mine = null

export function startMine(roomId, callId, moment) {
  if (mine?.callId === callId || secureOf(roomId)) return
  closeMine()
  mine = { roomId, callId, view: createMyNotes({ roomId, callId, moment }) }
}

export function closeMine() {
  mine?.view.destroy()
  mine = null
}

export function renderMine(content) {
  const head = el('header', 'call-ins__head')
  head.append(
    el('h2', 'call-ins__title', t('My notes')),
    el('span', 'call-ins__since', t('Only you see these. They stay on this computer.'))
  )
  if (!mine) {
    content.replaceChildren(head, el('p', 'call-ins__empty', t('The call is still starting…')))
    return
  }
  mine.view.attach(content, head)
}

export function createMyNotes({ roomId, callId, moment }) {
  let lines = []
  let expanded = null
  let loaded = false
  let broken = false
  let dirty = false
  let saving = 0
  let failedSave = false
  let timer = null
  let focusNext = null
  let reattaching = false
  let destroyed = false
  const rows = new Map()

  const element = el('section', 'notes-doc my-notes')
  const bar = el('div', 'notes-doc__bar')
  const status = el('span', 'notes-doc__status')
  status.setAttribute('role', 'status')
  const held = limitNote(el('span', 'notes-doc__limit'))
  bar.append(status, held.note)
  const list = el('ol', 'notes-doc__list my-notes__list')
  list.setAttribute('aria-label', t('My notes'))
  const foot = el('div', 'my-notes__foot')
  const adder = el('button', 'btn btn--sm btn--quiet notes-doc__add')
  adder.type = 'button'
  adder.append(icon('plus'), document.createTextNode(t('Add a line')))
  adder.addEventListener(
    'click',
    safely(() => add(lines.length, '', true))
  )
  const share = el('button', 'btn btn--sm btn--quiet my-notes__share')
  share.type = 'button'
  share.append(icon('share'), document.createTextNode(t('Share to shared notes…')))
  share.addEventListener(
    'click',
    safely(() => {
      save()
      shareMyNotes({ roomId, callId, lines, expanded })
    })
  )
  foot.append(adder, share)
  element.append(bar, list, foot)

  request('get-my-notes', { roomId, callId }, 'my-notes', (message) => message.callId === callId)
    .then((kept) => {
      if (destroyed) return
      lines = Array.isArray(kept.lines) ? kept.lines : []
      expanded = kept.expanded || null
      loaded = true
      if (lines.length === 0) lines = [{ id: newId(), text: '', ms: moment() }]
      draw()
    })
    // never a save over notes that weren't read: the tab says it can't show them
    .catch((err) => {
      report(err)
      broken = true
      element.replaceChildren(el('p', 'call-ins__empty', t("This part couldn't be shown.")))
    })

  function edited() {
    dirty = true
    clearTimeout(timer)
    timer = setTimeout(save, SAVE_AFTER)
    paintStatus()
  }

  function save() {
    clearTimeout(timer)
    timer = null
    if (!dirty || !loaded) return
    dirty = false
    saving++
    request(
      'set-my-notes',
      { roomId, callId, lines },
      'my-notes',
      (message) => message.callId === callId
    )
      .then(() => {
        failedSave = false
      })
      .catch((err) => {
        failedSave = true
        dirty = true // the next change, or the call's end, tries again
        toast(t('Couldn’t save your notes: {error}', { error: err.message }))
      })
      .finally(() => {
        saving--
        paintStatus()
      })
    paintStatus()
  }

  function paintStatus() {
    if (destroyed || broken) return
    if (!loaded) status.textContent = t('Opening the notes…')
    else if (dirty || saving > 0) status.textContent = t('Saving…')
    else status.textContent = failedSave ? t('Not saved') : ''
  }

  function add(at, text, focus) {
    if (!loaded) return
    if (lines.length >= MAX_BLOCKS) {
      toast(t('A note holds up to {max} lines', { max: MAX_BLOCKS }))
      return
    }
    const line = { id: newId(), text: '', ms: moment() }
    lines.splice(at, 0, text ? model.typed(line, text, moment) : line)
    if (focus) focusNext = { id: line.id, caret: 0 }
    edited()
    draw()
  }

  function remove(id) {
    const at = lines.findIndex((line) => line.id === id)
    if (at === -1) return
    lines.splice(at, 1)
    const near = lines[at - 1] || lines[at]
    if (near) focusNext = { id: near.id, caret: -1 }
    else lines.push({ id: newId(), text: '', ms: moment() })
    edited()
    draw()
  }

  function draw() {
    if (destroyed) return
    for (const [id, row] of rows) {
      if (lines.some((line) => line.id === id)) continue
      row.li.remove()
      held.forget(row.input)
      rows.delete(id)
    }
    let ref = list.firstChild
    for (const line of lines) {
      const row = rows.get(line.id) || makeRow(line.id)
      attempt(() => paint(row, line))
      if (row.li === ref) ref = ref.nextSibling
      else list.insertBefore(row.li, ref)
    }
    share.disabled = model.written(lines).length === 0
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

  function paint(row, line) {
    const words = line.text.trim() !== ''
    row.time.textContent = words ? clock(line.ms) : ''
    row.time.title = words ? t('Written at {time} in the call', { time: clock(line.ms) }) : ''
    if (row.input.value !== line.text && document.activeElement !== row.input) {
      row.input.value = line.text
    }
  }

  function makeRow(id) {
    const li = el('li', 'my-notes__line')
    const time = el('span', 'my-notes__time mono')
    const input = el('textarea', 'notes-line__text my-notes__text')
    input.rows = 1
    input.placeholder = t('Write a note only you see')
    input.setAttribute('aria-label', t('My note'))
    held.watch(input, TEXT.noteBlock, { hard: true })
    li.append(time, input)
    const row = { li, time, input }
    rows.set(id, row)
    input.addEventListener(
      'input',
      safely(() => typed(id, row))
    )
    input.addEventListener(
      'keydown',
      safely((event) => keys(event, id, row))
    )
    input.addEventListener(
      'blur',
      safely(() => {
        if (!reattaching && input.isConnected) save()
      })
    )
    return row
  }

  function typed(id, row) {
    const value = row.input.value.replace(/[\r\n]+/g, ' ')
    if (value !== row.input.value) row.input.value = value
    const at = lines.findIndex((line) => line.id === id)
    if (at === -1) return
    lines[at] = model.typed(lines[at], value, moment)
    edited()
    paint(row, lines[at])
  }

  function keys(event, id, row) {
    if (event.isComposing) return
    const input = row.input
    const at = lines.findIndex((line) => line.id === id)
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (lines.length >= MAX_BLOCKS) {
        toast(t('A note holds up to {max} lines', { max: MAX_BLOCKS }))
        return
      }
      const caret = input.selectionStart
      const rest = input.value.slice(caret)
      if (rest) {
        input.value = input.value.slice(0, caret)
        typed(id, row)
      }
      add(at + 1, rest, true)
    } else if (event.key === 'Backspace' && input.value === '' && lines.length > 1) {
      event.preventDefault()
      remove(id)
    } else if (event.key === 'ArrowUp' && input.selectionStart === 0 && at > 0) {
      event.preventDefault()
      focusNext = { id: lines[at - 1].id, caret: -1 }
      draw()
    } else if (
      event.key === 'ArrowDown' &&
      input.selectionStart === input.value.length &&
      at < lines.length - 1
    ) {
      event.preventDefault()
      focusNext = { id: lines[at + 1].id, caret: 0 }
      draw()
    }
  }

  paintStatus()

  return {
    element,
    attach(content, ...before) {
      const active = [...rows.values()].find((row) => row.input === document.activeElement)
      const caret = active ? [active.input.selectionStart, active.input.selectionEnd] : null
      reattaching = true
      content.replaceChildren(...before, element)
      reattaching = false
      draw()
      if (active) {
        queueMicrotask(() => {
          active.input.focus()
          active.input.setSelectionRange(caret[0], caret[1])
        })
      }
    },
    lines: () => lines,
    destroy() {
      if (destroyed) return
      save()
      destroyed = true
    }
  }
}

export function shareMyNotes({ roomId, callId, lines, expanded }) {
  return new Promise((resolve) => {
    if (secureOf(roomId) || model.written(lines).length === 0) return resolve(false)
    const points = model.pointCount(expanded) > 0 && model.current(lines, expanded)
    let shared = false
    const modal = new Modal({ label: t('Share to shared notes?'), onClose: () => resolve(shared) })
    const tick = points ? h('input', { type: 'checkbox', class: 'check' }) : null
    const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
    const go = h(
      'button',
      { type: 'button', class: 'btn btn--primary', autofocus: true },
      t('Share')
    )
    cancel.addEventListener('click', () => modal.close())
    go.addEventListener(
      'click',
      safely(async () => {
        if (go.disabled) return
        go.disabled = true
        go.classList.add('is-busy')
        try {
          await appendToShared(roomId, callId, lines, expanded, !!tick?.checked)
          toast(t('Shared to this call’s shared notes'))
          shared = true
          modal.close()
        } catch (err) {
          go.disabled = false
          go.classList.remove('is-busy')
          toast(t('Couldn’t share your notes: {error}', { error: err.message }))
        }
      })
    )
    modal.open(
      h(
        'div',
        { class: 'modal__form my-notes-share' },
        modalHead(
          t('Share to shared notes?'),
          t(
            'Your lines go at the end of this call’s shared notes, under your name. Everyone in the room can read them there. Your notes here stay as they are.'
          )
        ),
        tick
          ? h(
              'label',
              { class: 'check-row my-notes-share__tick' },
              tick,
              h('span', {}, t('Also share the AI’s points, marked as the AI’s'))
            )
          : null,
        modalActions(cancel, go)
      )
    )
  })
}

async function appendToShared(roomId, callId, lines, expanded, withPoints) {
  const me = getMe()
  const name = me?.name || '#' + tagOf(me?.key || '')
  const blocks = model.shareBlocks(lines, expanded, {
    withPoints,
    clock,
    say: {
      heading: t('Notes by {name}', { name }),
      disclaimer: t('Lines marked ✦ were added by an AI from the transcript and can be wrong.'),
      point: (text, time) => t('✦ {text} ({time})', { text, time })
    }
  })
  const { blocks: doc } = await request(
    'get-note',
    { roomId, callId },
    'note',
    (message) => message.callId === callId
  )
  const ops = appendOps(Array.isArray(doc) ? doc : [], blocks)
  if (ops === null) throw new Error(t('A note holds up to {max} lines', { max: MAX_BLOCKS }))
  for (let i = 0; i < ops.length; i += MAX_OPS) {
    const ref = newId()
    await request(
      'note-save',
      { roomId, callId, ops: ops.slice(i, i + MAX_OPS), ref },
      'note-saved',
      (message) => message.ref === ref
    )
  }
  bus.send('get-note', { roomId, callId })
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
