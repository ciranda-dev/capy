// The canvas of the call you're in: a board wired to the worker. Your edits go to the
// people in the call as they happen (presence) and into the room once they settle (the
// room's Autobase, one signed record per element); theirs come back the same way. It starts
// as soon as the call's id is known, so what others draw before you look is already there.
import * as bus from '../../../bus.js'
import { createBoard } from './board.js'
import * as ai from '../../../ai.js'
import { safely } from '../../../safe.js'

// openCanvas({ roomId, boardId, me, who, people, members, transcript, onActivity, onClose, onLeader, onMinimize })
// → { element, board, show(), hide(), close() }. onActivity: someone drew while the board was out of sight;
// people() the keys of everyone in the call, members() the room's people; onLeader(key) who leads now,
// onMinimize() folds it into the call's header; onPeer(key, here) someone else's cursor moved on the board or drew
// on it (here: true), or left it (false), for the chip that says who is on the canvas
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
  const opening = new Set() // saved boards asked for, to put on this one
  const board = createBoard({
    me,
    who,
    onClose,
    onLeader,
    onMinimize,
    boardId,
    people,
    members,
    // A retro's notes wait on this device until they're shown
    drafts: 'capy:canvas-drafts:' + roomId + ':' + boardId,
    // A card or a sticky as a task of the room, and a card's move told to its task
    onTask: (task) => bus.send('set-task', { roomId, task }),
    // With the model on this computer: nothing is asked of it until someone clicks
    ai: {
      has: () => ai.hasModel('llm'),
      themes: (notes) => ai.boardThemes(notes),
      mindmap: () => ai.boardMindmap(transcript())
    },
    // The room's library of saved boards
    onSaveBoard: (board) => bus.send('save-board', { roomId, from: boardId, ...board }),
    onRemoveBoard: (id) => bus.send('remove-board', { roomId, id }),
    onOpenBoard: (id) => {
      opening.add(id)
      bus.send('get-canvas', { roomId, boardId: id })
    },
    onOps: (ops) => bus.send('canvas-live', { roomId, boardId, ops }),
    onSettle: (elements) => bus.send('canvas-save', { roomId, boardId, elements }),
    // The board locked or unlocked for everyone, a record every device's apply checks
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
    // The board kept in the room: when it opens, and whenever someone's edit lands there
    bus.on(
      'canvas',
      safely((message) => {
        if (message.roomId !== roomId) return
        if (message.boardId === boardId) {
          board.load(message.elements)
          board.setLock(message.lock ?? null) // null from an older worker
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
    // The room's tasks, which cards follow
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
      bus.send('canvas-live', { roomId, boardId, cursor: null }) // your cursor leaves their boards
    },
    close() {
      for (const off of offs) off()
      board.destroy() // what was still settling is kept
      bus.send('unwatch-canvas', { roomId, boardId })
    }
  }
}
