import * as bus from '../../../bus.js'
import { createBoard } from './board.js'
import * as ai from '../../../ai.js'
import { safely } from '../../../safe.js'

export function openCanvas({
  roomId,
  boardId,
  me,
  who,
  people = () => [],
  members = () => [],
  transcript = () => [],
  onActivity = () => {},
  onClose,
  onLeader = () => {},
  onMinimize = null,
  onPeer = () => {}
}) {
  let visible = false
  const opening = new Set()
  const board = createBoard({
    me,
    who,
    onClose,
    onLeader,
    onMinimize,
    boardId,
    people,
    members,
    drafts: 'capy:canvas-drafts:' + roomId + ':' + boardId,
    onTask: (task) => bus.send('set-task', { roomId, task }),
    ai: {
      has: () => ai.hasModel('llm'),
      themes: (notes) => ai.boardThemes(notes),
      mindmap: () => ai.boardMindmap(transcript())
    },
    onSaveBoard: (board) => bus.send('save-board', { roomId, from: boardId, ...board }),
    onRemoveBoard: (id) => bus.send('remove-board', { roomId, id }),
    onOpenBoard: (id) => {
      opening.add(id)
      bus.send('get-canvas', { roomId, boardId: id })
    },
    onOps: (ops) => bus.send('canvas-live', { roomId, boardId, ops }),
    onSettle: (elements) => bus.send('canvas-save', { roomId, boardId, elements }),
    onLock: (locked) => bus.send('canvas-lock', { roomId, boardId, locked }),
    onCursor: (cursor) => {
      if (visible) bus.send('canvas-live', { roomId, boardId, cursor })
    }
  })
  const offs = [
    bus.on(
      'canvas-live',
      safely((message) => {
        if (message.roomId !== roomId || message.boardId !== boardId) return
        if (message.ops) {
          if (board.applyRemote(message.from, message.ops) && !visible) onActivity()
          onPeer(message.from, true)
        } else if (message.cursor !== undefined) {
          board.cursor(message.from, message.cursor)
          onPeer(message.from, message.cursor !== null)
        }
      })
    ),
    bus.on(
      'canvas',
      safely((message) => {
        if (message.roomId !== roomId) return
        if (message.boardId === boardId) {
          board.load(message.elements)
          board.setLock(message.lock ?? null)
        } else if (opening.delete(message.boardId)) {
          board.useSaved(message.boardId, message.elements)
        }
      })
    ),
    bus.on(
      'boards',
      safely((message) => {
        if (message.roomId === roomId) board.setLibrary(message.boards)
      })
    ),
    bus.on(
      'tasks',
      safely((message) => {
        if (message.roomId === roomId && message.open !== true) board.setTasks(message.tasks)
      })
    )
  ]
  bus.send('watch-canvas', { roomId, boardId })
  bus.send('get-canvas', { roomId, boardId })
  bus.send('get-tasks', { roomId })
  bus.send('get-boards', { roomId })

  return {
    element: board.element,
    board,
    show() {
      visible = true
      requestAnimationFrame(() => board.focus())
    },
    hide() {
      visible = false
      bus.send('canvas-live', { roomId, boardId, cursor: null })
    },
    close() {
      for (const off of offs) off()
      board.destroy()
      bus.send('unwatch-canvas', { roomId, boardId })
    }
  }
}
