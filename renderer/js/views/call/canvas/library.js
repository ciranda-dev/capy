// Templates and the room's library: the picker over the board (when an empty board opens, and from
// Templates), a template or a saved board put on the board, and the board saved to the library
import { COLORS, PROBLEM, TIMER, cleanElement, cleanId, newId } from './model.js'
import { drawElement, svg } from './draw.js'
import { BOARD, META, RETRO } from './boards.js'
import { extentOf, instantiate, templates } from './templates.js'
import { attempt, each, listOf, numberOf, safely, textOf } from '../../../safe.js'
import { brokenItem } from '../../../ui/broken.js'
import { t, lang } from '../../../i18n.js'
import { TEXT } from '../../../limits.js'
import { limitField } from '../../../ui/limit.js'
import { ICONS, el, iconButton } from './ui.js'
import { besideAll, clone, reachOf } from './view.js'

// paint() draws the board at once; onTemplate(id) and onPlaced() follow a template, or a saved
// board, put on it
export function createLibrary({
  me,
  who,
  readOnly,
  root,
  elements,
  live,
  ordered,
  meta,
  batch,
  selection,
  extraOf,
  flash,
  paint,
  onSaveBoard,
  onOpenBoard,
  onRemoveBoard,
  onTemplate,
  onPlaced
}) {
  const TEMPLATES = templates(t)
  let library = [] // the room's saved boards: [{ id, name, template, count, at, by }]
  let pickerOpen = false
  let pickerDismissed = false
  const picker = el('div', 'cv-picker')
  picker.hidden = true
  picker.setAttribute('role', 'dialog')
  picker.setAttribute('aria-label', t('Start from a template'))

  function toggle() {
    pickerOpen = !pickerOpen
    pickerDismissed = !pickerOpen
    paint()
  }

  function setLibrary(list) {
    library = listOf(list).slice(0, 500)
    picker.dataset.built = ''
  }

  function paintPicker() {
    if (readOnly) return
    const empty = ordered().length === 0 && !meta()
    const show = pickerOpen || (empty && !pickerDismissed)
    picker.hidden = !show
    root.classList.toggle('has-picker', show)
    if (!show && picker.dataset.built) {
      picker.replaceChildren() // its previews are drawn elements too: out of the board's DOM
      picker.dataset.built = ''
    }
    const built =
      (empty ? 'start' : 'add') +
      ':' +
      library.map((item) => (typeof item?.id === 'string' ? item.id : '')).join(',')
    if (!show || picker.dataset.built === built) return
    picker.dataset.built = built
    picker.replaceChildren()
    const head = el('div', 'cv-picker__head')
    head.append(
      el('h3', 'cv-picker__title', empty ? t('Start from a template') : t('Add a template')),
      el(
        'p',
        'cv-picker__sub',
        empty
          ? t('Everyone in the call sees the board you pick. Or just start drawing.')
          : t('It goes next to what is on the board.')
      )
    )
    const close = iconButton('close-picker', t('Close'), ICONS.close, { size: 'md' })
    close.addEventListener('click', () => closePicker())
    head.append(close)
    // Picked the wrong one? A board with things on it can start over from another template:
    // everything on it goes (for everyone, as a removal does) and the new one takes its place
    let fresh = false
    if (!empty) {
      const over = el('label', 'check-row cv-picker__over')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.className = 'check'
      box.addEventListener('change', () => (fresh = box.checked))
      over.append(box, el('span', '', t('Start over: clear the board for everyone first')))
      head.append(over)
    }
    const grid = el('div', 'cv-picker__grid')
    for (const template of TEMPLATES) {
      if (!empty && template.id === 'design') continue
      const card = el('button', 'cv-picker__card')
      card.type = 'button'
      card.dataset.template = template.id
      card.append(preview(template), el('span', 'cv-picker__name', template.label))
      card.append(el('span', 'cv-picker__hint', template.hint))
      card.addEventListener('click', () => useTemplate(template.id, { fresh }))
      grid.append(card)
    }
    picker.append(head, grid)
    if (library.length > 0 && onSaveBoard) {
      picker.append(el('p', 'cv-picker__section', t('From the room’s library')))
      const saved = el('div', 'cv-picker__library')
      // a saved board of a shape this app doesn't expect is a note in its place, the rest draw
      const rows = each(
        library,
        (item) => {
          if (!item || typeof item !== 'object' || typeof item.id !== 'string') {
            throw new Error('A saved board is not one')
          }
          const row = el('div', 'cv-picker__saved')
          const open = el('button', 'cv-picker__open')
          open.type = 'button'
          open.dataset.saved = item.id
          const when = new Date(numberOf(item.at, 0)).toLocaleDateString(lang, {
            month: 'short',
            day: 'numeric'
          })
          const name = textOf(item.name, 120)
          const by =
            item.by === me.key
              ? t('you')
              : textOf(
                  attempt(() => who(item.by)?.name, ''),
                  120
                ) || t('someone')
          open.append(
            el('span', 'cv-picker__name', name),
            el(
              'span',
              'cv-picker__hint',
              t('{n} elements · {when} · by {who}', { n: numberOf(item.count, 0), when, who: by })
            )
          )
          open.addEventListener(
            'click',
            safely(() => onOpenBoard(item.id))
          )
          row.append(open)
          if (item.by === me.key) {
            const remove = iconButton(
              'remove-saved',
              t('Remove “{name}” from the library', { name }),
              ICONS.trash
            )
            remove.addEventListener(
              'click',
              safely(() => onRemoveBoard(item.id))
            )
            row.append(remove)
          }
          return row
        },
        () => brokenItem('div', 'cv-picker__saved')
      )
      saved.append(...rows)
      picker.append(saved)
    }
  }

  function closePicker() {
    pickerOpen = false
    pickerDismissed = true
    picker.dataset.built = ''
    paint()
    root.focus()
  }

  // A small drawing of a template, from its own elements
  function preview(template) {
    const frameBox = el('span', 'cv-picker__art')
    const parts = instantiate(template.build([0, 0]), (key) => key)
    const art = svg('svg', { class: 'cv-picker__svg', 'aria-hidden': 'true' })
    if (parts.length === 0) {
      art.setAttribute('viewBox', '0 0 160 90')
      if (template.id === 'design') {
        art.append(
          svg('rect', {
            x: 20,
            y: 30,
            width: 44,
            height: 26,
            rx: 6,
            fill: 'none',
            stroke: COLORS.sky,
            'stroke-width': 2
          }),
          svg('rect', {
            x: 96,
            y: 30,
            width: 44,
            height: 26,
            rx: 6,
            fill: 'none',
            stroke: COLORS.mint,
            'stroke-width': 2
          }),
          svg('path', { d: 'M66 43h26', stroke: COLORS.gray, 'stroke-width': 2 })
        )
      }
      frameBox.append(art)
      return frameBox
    }
    const all = new Map(parts.map((item) => [item.id, item.data]))
    const size = extentOf(template.build([0, 0]))
    let minX = 0
    let minY = 0
    for (const { data } of parts) {
      if (Number.isFinite(data.x)) {
        minX = Math.min(minX, data.x)
        minY = Math.min(minY, data.y)
      }
    }
    art.setAttribute(
      'viewBox',
      `${minX - 20} ${minY - 20} ${size.w - minX + 40} ${size.h - minY + 40}`
    )
    art.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    for (const { id, data } of parts) {
      if (META.has(data.type)) continue
      art.append(
        drawElement({ ...data, text: data.text, hint: '' }, all, {
          ...extraOf(id, data, parts),
          readOnly: true
        })
      )
    }
    frameBox.append(art)
    return frameBox
  }

  // A template on the board: on an empty board where everyone's would be, with the same ids
  // on every device (two people picking it at once make one board); next to what is there
  // otherwise
  function useTemplate(id, { fresh = false } = {}) {
    const template = TEMPLATES.find((item) => item.id === id)
    if (!template) return
    if (fresh && ordered().length > 0) {
      // Start over: every element goes (the locked ones too: this is the whole board), then the
      // template lands where a first one would, with ids of its own so nothing removed returns
      // one batch, so one undo brings the old board back, and the retro's own element (the same
      // id in every template that has one) is written over rather than removed and written again
      const prefix = newId()
      const parts = instantiate(template.build([0, 0]), (key) => (prefix + '-' + key).slice(0, 40))
      const kept = new Set(parts.map((part) => part.id))
      // everything drawn, and the retro, its Ready marks, votes, comments and reactions with it
      // (they belong to what goes); the board's own settings, the problem and the timer stay
      const gone = []
      for (const [elementId, element] of elements) {
        if (element.deleted || kept.has(elementId)) continue
        if (elementId === BOARD || elementId === PROBLEM || elementId === TIMER) continue
        gone.push(elementId)
      }
      batch((set) => {
        for (const elementId of gone) set(elementId, null)
        for (const { id: elementId, data } of parts) set(elementId, data)
        set(BOARD, { type: 'board', locked: false, dots: false, ...(meta() || {}), template: id })
      })
      closePicker()
      return
    }
    const empty = ordered().length === 0
    let origin = [0, 0]
    let idFor = (key) => (id + '-' + key).slice(0, 40)
    if (!empty) {
      origin = besideAll(ordered())
      const prefix = newId()
      idFor = (key) => (prefix + '-' + key).slice(0, 40)
    }
    const parts = instantiate(template.build(origin), idFor)
    batch((set) => {
      for (const { id: elementId, data } of parts) {
        if (elementId === RETRO && live(RETRO)) continue
        set(elementId, data)
      }
      if (empty || !meta()) {
        set(BOARD, { type: 'board', locked: false, dots: false, ...(meta() || {}), template: id })
      }
    })
    pickerOpen = false
    pickerDismissed = true
    picker.dataset.built = ''
    selection.clear()
    onTemplate(id)
  }

  const saveBox = el('form', 'cv-save')
  saveBox.hidden = true
  saveBox.setAttribute('aria-label', t('Save to the room’s library'))
  const saveName = el('input', 'input input--sm cv-save__name')
  saveName.setAttribute('aria-label', t('Name'))
  // A saved board's name is 80 at most, said near it and past it
  const saveLimit = el('span', 'cv-save__limit')
  const saveHeld = limitField(saveName, TEXT.boardName, saveLimit)
  const saveGo = el('button', 'btn btn--sm btn--primary cv-save__go', t('Save'))
  saveGo.type = 'submit'
  const saveCancel = el('button', 'btn btn--sm btn--quiet cv-save__cancel', t('Cancel'))
  saveCancel.type = 'button'
  saveBox.append(
    el('p', 'cv-save__title', t('Save to the room’s library')),
    saveName,
    saveCancel,
    saveGo,
    saveLimit
  )
  saveBox.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (event.key === 'Escape') closeSave()
  })
  saveCancel.addEventListener('click', () => closeSave())
  saveBox.addEventListener('submit', (event) => {
    event.preventDefault()
    const name = saveName.value.trim()
    if (!name || !saveHeld.ok()) return saveName.focus()
    saveBoard(name)
    closeSave()
  })

  function askName() {
    const template = TEMPLATES.find((item) => item.id === meta()?.template)
    saveName.value = template && template.id !== 'blank' ? template.label : t('Board')
    saveHeld.paint()
    saveBox.hidden = false
    requestAnimationFrame(() => {
      saveName.focus()
      saveName.select()
    })
  }

  function closeSave() {
    saveBox.hidden = true
    root.focus()
  }

  // What a saved board keeps: the drawing, without anyone's dots, marks or tasks, a retro
  // ready to be run again
  function saveBoard(name) {
    const elementsOut = []
    for (const [id, element] of elements) {
      if (element.deleted || element.local) continue
      const data = clone(element.data)
      if (['vote', 'ready', 'react', 'comment'].includes(data.type)) continue
      if (data.type === 'retro') Object.assign(data, { revealed: false, countdown: null })
      if (data.type === 'timer') Object.assign(data, { running: false, elapsedMs: 0 })
      if (data.task) data.task = ''
      delete data.locked
      elementsOut.push({ id, data, at: element.at, deleted: false })
    }
    if (elementsOut.length === 0) return
    onSaveBoard({ name, template: meta()?.template || '', elements: elementsOut.slice(0, 1000) })
    flash(t('Saved to the room’s library'))
  }

  // A saved board on this one: where a template would go, its own ids made new
  function useSaved(savedId, list) {
    // a saved board is someone's elements too: each one cleaned as a live one is, the rest left
    list = each(list, (item) => {
      if (!item || typeof item !== 'object' || !cleanId(item.id)) return null
      const data = cleanElement(item.data, item.id)
      return data ? { ...item, data } : null
    })
    const parts = list.filter((item) => !item.deleted && item.data.type !== 'board')
    if (parts.length === 0) return
    const empty = ordered().length === 0
    const prefix = empty ? 's' + String(savedId).slice(-8) : newId()
    const idOf = (id) => (META.has(id) || id === RETRO ? id : (prefix + '-' + id).slice(0, 40))
    let dx = 0
    let dy = 0
    if (!empty) {
      const { right, top: topY } = reachOf(ordered())
      let left = Infinity
      let top2 = Infinity
      for (const { data } of parts) {
        if (!Number.isFinite(data.x)) continue
        left = Math.min(left, data.x)
        top2 = Math.min(top2, data.y)
      }
      if (Number.isFinite(left)) {
        dx = Math.round(right + 160 - left)
        dy = Math.round(topY - top2)
      }
    }
    const saved = list.find((item) => item.data?.type === 'board')?.data
    batch((set) => {
      for (const { id, data } of parts) {
        if ((id === PROBLEM || id === TIMER || id === RETRO) && live(id)) continue
        const next = clone(data)
        if (Number.isFinite(next.x)) {
          next.x += dx
          next.y += dy
        }
        if (Array.isArray(next.points)) next.points = next.points.map(([x, y]) => [x + dx, y + dy])
        if (next.start?.id) next.start = { id: idOf(next.start.id) }
        if (next.end?.id) next.end = { id: idOf(next.end.id) }
        set([PROBLEM, TIMER, RETRO].includes(id) ? id : idOf(id), next)
      }
      if (empty || !meta()) {
        set(BOARD, { type: 'board', locked: false, dots: false, template: saved?.template || '' })
      }
    })
    pickerOpen = false
    pickerDismissed = true
    picker.dataset.built = ''
    onPlaced()
  }

  return {
    picker,
    saveBox,
    paint: paintPicker,
    close: closePicker,
    toggle,
    setLibrary,
    useSaved,
    askName
  }
}
