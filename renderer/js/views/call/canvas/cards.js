// Lanes, cards and the room's tasks: a card's change keeps its lane tidy and tells its task, a card
// or a sticky becomes a task, and a card follows its task when that changes elsewhere
import { LINES, cardHeight, defaults, lineEnds, newId } from './model.js'
import {
  CARD_GAP,
  CONTAINERS,
  LANE_HEAD,
  cardsIn,
  doneLane,
  insideOf,
  isDone,
  laneOf,
  laneState,
  nextInColumn,
  stack,
  syncTasks,
  taskIdOf,
  taskOfCard,
  taskTitle
} from './boards.js'
import { t, lang } from '../../../i18n.js'
import { clone } from './view.js'

// tasks: the room's tasks by id; onTask(task) makes or changes one; boardId names the call, and
// the tasks its cards become
export function createCards({
  me,
  who,
  boardLocked,
  boardId,
  readOnly,
  tasks,
  onTask,
  flash,
  selection,
  live,
  ordered,
  entries,
  topZ,
  change,
  settle,
  record,
  batch,
  frozen,
  retroHidden,
  startEditing,
  toolTo
}) {
  function updateLane(id, props) {
    const data = live(id)
    if (!data || frozen(id)) return
    batch((set) => set(id, { ...data, ...props }))
  }

  // A card's change, its height to fit, its lane tidied, and its task told
  function updateCard(id, props) {
    const data = live(id)
    if (!data || frozen(id)) return
    const next = { ...data, ...props }
    next.h = cardHeight(next)
    batch((set) => {
      set(id, next)
      const lane = laneOf(next, ordered())
      if (lane) restack([lane.id], set)
    })
    if (next.task && ('owner' in props || 'due' in props || 'text' in props)) {
      const task = taskOfCard(next, isDone(next, ordered()), endOfDay)
      onTask({
        id: next.task,
        title: task.title,
        owner: task.owner,
        due: task.due,
        dueAt: task.dueAt
      })
    }
  }

  // A card or a sticky becomes a task of the room's, named after it so it's made once
  function makeTask(id) {
    const data = live(id)
    if (!data || !boardId || data.task) return
    const title = taskTitle(data.text)
    if (!title) {
      flash(t('Write something on it first'))
      return
    }
    const taskId = taskIdOf(boardId, id)
    const fields =
      data.type === 'card'
        ? taskOfCard(data, isDone(data, ordered()), endOfDay)
        : { title, owner: '', done: false }
    onTask({ id: taskId, ...fields, callId: boardId })
    tasks.set(taskId, { id: taskId, done: !!fields.done, at: Date.now() })
    const next = { ...data, task: taskId }
    if (next.type === 'card') next.h = cardHeight(next)
    batch((set) => set(id, next))
    flash(t('Added to the room’s Tasks'))
  }

  // Lanes' cards one under another, the lane growing to hold them; set(id, data) of a batch
  function restack(laneIds, set) {
    const list = ordered()
    for (const laneId of new Set(laneIds)) {
      const lane = list.find((item) => item.id === laneId)
      if (!lane) continue
      const cards = cardsIn(lane, list).map((card) => ({ ...card, data: live(card.id) }))
      const { places, h } = stack(lane, cards)
      for (const place of places) {
        const data = live(place.id)
        const x = place.x
        const w = lane.data.w - 32
        if (data.x !== x || data.y !== place.y || data.w !== w) {
          const next = { ...data, x, y: place.y, w }
          next.h = cardHeight(next)
          set(place.id, next)
        }
      }
      if (h !== lane.data.h) set(laneId, { ...live(laneId), h })
    }
  }

  // The rest of an element's group, and what a frame or a lane holds, go with it
  function withMembers(ids) {
    const out = new Set(ids)
    const list = ordered()
    for (const id of ids) {
      const data = live(id)
      if (data?.group) {
        for (const item of list) if (item.data.group === data.group) out.add(item.id)
      }
    }
    for (const id of [...out]) {
      const data = live(id)
      if (data && CONTAINERS.has(data.type)) {
        for (const item of insideOf({ id, data }, list)) out.add(item.id)
      }
    }
    return [...out].filter((id) => !live(id)?.locked)
  }

  // How a due date reads on a card: "Oct 24", red once it's past
  function dueLabel(date) {
    const [y, m, d] = String(date).split('-').map(Number)
    if (!y || !m || !d) return { text: String(date), late: false }
    const day = new Date(y, m - 1, d)
    const text = day.toLocaleDateString(lang, { month: 'short', day: 'numeric' })
    return { text, late: endOfDay(date) < Date.now() }
  }

  // Cards dropped in a lane line up in it (and the lane they left closes up); a card's task is
  // checked off when it lands in Done, and opened again when it leaves
  function afterMove(before) {
    const list = ordered()
    const lanes = []
    const done = []
    for (const [id, old] of before) {
      const data = live(id)
      if (!data || !old || data.type !== 'card' || before.has(laneOf(old, list)?.id)) continue
      const from = laneOf(old, list)
      const to = laneOf(data, list)
      if (from) lanes.push(from.id)
      if (to) lanes.push(to.id)
      if (data.task && !!from?.data.done !== !!to?.data.done) {
        done.push({ id: data.task, done: !!to?.data.done })
      }
    }
    if (lanes.length) batch((set) => restack(lanes, set))
    for (const item of done) {
      onTask(item)
      const task = tasks.get(item.id)
      if (task) tasks.set(item.id, { ...task, done: item.done, at: Date.now() })
    }
  }

  // A card at the end of a lane, its title to type
  function addCard(laneId) {
    const lane = laneId && live(laneId)
    if (!lane || lane.type !== 'lane') return
    const cards = cardsIn({ id: laneId, data: lane }, ordered())
    const last = cards[cards.length - 1]
    const y = last ? last.data.y + last.data.h + CARD_GAP : lane.y + LANE_HEAD
    const id = newId()
    const data = defaults('card', { x: lane.x + 16, y, w: lane.w - 32, z: topZ() + 1 })
    data.h = cardHeight(data)
    batch((set) => {
      set(id, data)
      restack([laneId], set)
    })
    selection.clear()
    selection.add(id)
    toolTo('select')
    startEditing(id)
  }

  // A sticky in a column, under the ones there; a retro's stays yours until the notes show
  function addNote(frameId) {
    const frameData = frameId && live(frameId)
    if (!frameData) return
    const spot = nextInColumn({ id: frameId, data: frameData }, ordered())
    const id = newId()
    const data = defaults('sticky', { ...spot, z: topZ() + 1, stroke: frameData.stroke || 'honey' })
    const local = retroHidden()
    change(id, data, { local })
    record([{ id, before: null, after: clone(data) }])
    if (!local) settle([id])
    selection.clear()
    selection.add(id)
    toolTo('select')
    startEditing(id)
  }

  // What drawing an element takes besides its data: a lane's count, a card's owner,
  // due date and task
  function extraOf(id, data, list) {
    const extra = {
      who,
      due: dueLabel,
      task: (taskId) => (tasks.has(taskId) ? tasks.get(taskId).done : null),
      taskWord: t('Task'),
      untitled: t('Untitled card'),
      addWord: t('+ Add a card'),
      noteWord: t('+ Note'),
      pointsWord: t('{n} pts'),
      readOnly: readOnly || boardLocked()
    }
    if (data.type === 'lane') extra.lane = laneState({ id, data }, list)
    return extra
  }

  function keyOf(id, data, all, list) {
    if (LINES.has(data.type)) return JSON.stringify([data, lineEnds(data, all)])
    const parts = [data, readOnly || boardLocked()]
    if (data.type === 'lane') parts.push(laneState({ id, data }, list))
    if (data.owner) parts.push(who(data.owner)?.name, who(data.owner)?.look)
    if (data.task) parts.push(tasks.get(data.task)?.done ?? null)
    return JSON.stringify(parts)
  }

  // A card whose task was checked off elsewhere goes to Done (unchecked: out of it); a card
  // you moved tells its task, if that hadn't reached the room yet
  function syncWithTasks() {
    if (readOnly || tasks.size === 0) return
    const list = entries().filter((item) => !item.local)
    const { toTasks, toCards } = syncTasks(list, [...tasks.values()], me.key)
    for (const item of toTasks) onTask(item)
    if (toCards.length === 0) return
    const drawnList = ordered()
    const lanes = []
    for (const { id, done } of toCards) {
      const data = live(id)
      const target = doneLane(drawnList, done)
      if (!data || !target) continue
      const from = laneOf(data, drawnList)
      const cards = cardsIn(target, drawnList)
      const last = cards[cards.length - 1]
      const y = last ? last.data.y + last.data.h + CARD_GAP : target.data.y + LANE_HEAD
      change(id, { ...data, x: target.data.x + 16, y })
      if (from) lanes.push(from.id)
      lanes.push(target.id)
    }
    const moved = []
    restack(lanes, (id, data) => {
      change(id, data)
      moved.push(id)
    })
    settle([...toCards.map((item) => item.id), ...moved])
  }

  return {
    updateLane,
    updateCard,
    makeTask,
    restack,
    withMembers,
    dueLabel,
    afterMove,
    addCard,
    addNote,
    syncWithTasks,
    extraOf,
    keyOf
  }
}

// A due date's end, on this computer's clock
function endOfDay(date) {
  const [y, m, d] = String(date).split('-').map(Number)
  if (!y || !m || !d) return 0
  return new Date(y, m - 1, d, 23, 59, 59).getTime()
}
