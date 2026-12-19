// The board's keys: tools by letter, Space to pan, undo, copy and paste, group, lock, order,
// nudge, zoom, the presenter's arrows, and Esc one layer at a time
import { KEYS } from './ui.js'
import { clone, moved } from './view.js'
import { safely } from '../../../safe.js'

const NUDGE = 1

// onClose() closes the canvas
export function createKeys({
  root,
  board,
  help,
  readOnly,
  selection,
  schedule,
  currentTool,
  toolTo,
  setTool,
  boardLocked,
  zoomTo,
  zoomBy,
  fit,
  toggleHelp,
  onClose,
  store,
  editor,
  edits,
  library,
  follow
}) {
  const { live, ordered, drawn, batch, undo, redo } = store
  const { start: startEditing } = editor
  const { duplicate, removeSelected, reorder, setGroup, setLocked } = edits
  const { close: closePicker } = library
  const { presenting, stopPresenting, step, following, looked } = follow
  let clipboard = []
  let pastes = 0
  let spaceDown = false

  root.addEventListener('keydown', safely(keyDown))
  function keyDown(event) {
    if (event.target !== root && event.target !== board) return
    const mod = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()
    if (event.key === ' ') {
      spaceDown = true
      event.preventDefault()
      schedule()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      if (!library.picker.hidden) {
        closePicker()
      } else if (presenting()) {
        stopPresenting()
      } else if (!help.hidden) {
        help.hidden = true
      } else if (following()) {
        looked() // one layer at a time: the view is yours first, the next Esc folds it away
      } else if (selection.size > 0) {
        selection.clear()
      } else if (currentTool() !== 'select') {
        toolTo('select')
      } else {
        onClose()
      }
      schedule()
      return
    }
    if (presenting() && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      return zoomEvent(event, () => step(event.key === 'ArrowRight' ? 1 : -1))
    }
    if (mod && key === '0') return zoomEvent(event, () => zoomTo(1))
    if (mod && (key === '=' || key === '+')) return zoomEvent(event, () => zoomBy(1.2))
    if (mod && key === '-') return zoomEvent(event, () => zoomBy(1 / 1.2))
    if (event.shiftKey && (event.key === '!' || event.code === 'Digit1')) {
      return zoomEvent(event, () => fit())
    }
    if (readOnly || boardLocked()) return
    if (mod && key === 'g') {
      event.preventDefault()
      setGroup(!event.shiftKey)
      return
    }
    if (mod && event.shiftKey && key === 'l') {
      event.preventDefault()
      const lock = [...selection].some((id) => !live(id)?.locked)
      setLocked(lock)
      return
    }
    if (mod && key === 'z') {
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
      return
    }
    if (mod && key === 'y') return zoomEvent(event, redo)
    if (mod && key === 'a') {
      event.preventDefault()
      for (const { id } of ordered()) selection.add(id)
      schedule()
      return
    }
    if (mod && key === 'd') return zoomEvent(event, () => duplicate())
    if (mod && key === 'c') {
      clipboard = [...selection]
        .map((id) => ({ id, data: clone(live(id)) }))
        .filter((item) => item.data)
      pastes = 0
      return
    }
    if (mod && key === 'v') {
      if (clipboard.length === 0) return
      event.preventDefault()
      pastes++
      duplicate(clipboard, 24 * pastes)
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (selection.size === 0) return
      event.preventDefault()
      removeSelected()
      return
    }
    if (event.key === ']') return reorder(1)
    if (event.key === '[') return reorder(-1)
    if (event.key === '?') return toggleHelp()
    if (event.key === 'Enter' && selection.size === 1) {
      event.preventDefault()
      startEditing([...selection][0])
      return
    }
    if (event.key.startsWith('Arrow') && selection.size > 0) {
      event.preventDefault()
      const step = event.shiftKey ? 10 : NUDGE
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
      const all = drawn()
      const moving = new Map([...selection].map((id) => [id, live(id)]))
      batch((set) => {
        for (const [id, data] of moving) if (data) set(id, moved(data, dx, dy, all, moving))
      })
      return
    }
    if (!mod && !event.altKey && KEYS[key]) {
      setTool(KEYS[key])
    }
  }

  root.addEventListener('keyup', (event) => {
    if (event.key === ' ') {
      spaceDown = false
      schedule()
    }
  })

  function zoomEvent(event, fn) {
    event.preventDefault()
    fn()
  }

  return { panning: () => spaceDown }
}
