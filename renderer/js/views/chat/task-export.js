// The room's tasks saved to a file, as Markdown or CSV, wherever the person picks.
import { t } from '../../i18n.js'
import { showMenu } from './popups.js'
import { listOf, numberOf, report, textOf } from '../../safe.js'
import { toast } from '../../ui/toast.js'
import { fileName, fileNameOf, tasksMarkdown, tasksCsv, saveText } from '../../export.js'
import { ownerWords, fromOf } from './task-meta.js'
import { room } from './tasks.js'

// Every task of the room, open ones first as the worker sorts them, then done ones: the filters
// don't narrow the file, and the rows say so while the list shows fewer
export function exportMenu(anchor, mine, showDone) {
  if (!room || room.secure) return
  const tasks = listOf(room.tasks).filter((task) => task && typeof task === 'object')
  const narrowed = mine || (!showDone && tasks.some((task) => task.done))
  const hint = narrowed ? t('all tasks') : null
  showMenu(
    anchor,
    [
      { label: t('Save as Markdown…'), hint, run: () => saveTasks('md') },
      { label: t('Save as CSV…'), hint, run: () => saveTasks('csv') }
    ],
    { align: 'end' }
  )
}

async function saveTasks(kind) {
  const roomName = textOf(room.name, 200)
  const rows = listOf(room.tasks)
    .filter((task) => task && typeof task === 'object')
    .map((task) => exportRow(room, task))
  const name = fileNameOf(t('{room} tasks', { room: fileName(roomName, '') }), kind)
  try {
    await saveText(
      name,
      kind === 'csv' ? tasksCsv(rows) : tasksMarkdown({ room: roomName, at: Date.now(), rows })
    )
  } catch (err) {
    report(err)
    toast(t("Couldn't save"))
  }
}

// A task as the file says it: the words, never a guess
function exportRow(room, task) {
  const dueAt = numberOf(task.dueAt, 0)
  return {
    title: textOf(task.title, 300),
    owner: ownerWords(room, task),
    dueAt,
    due: textOf(task.due, 100),
    done: task.done === true,
    overdue: task.done !== true && dueAt > 0 && dueAt < Date.now(),
    from: fromOf(room, task)
  }
}
