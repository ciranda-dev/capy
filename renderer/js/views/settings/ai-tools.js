// Privacy & security → AI tools: how to connect one, the rooms shared with them on this computer
// (each can stop), the tools reading now and what they read last; Stop sharing every room closes
// the door at once (capy-worker's mcp-bridge drops its socket and its token)
import * as aiTools from '../../ai-tools.js'
import { t } from '../../i18n.js'
import { safely } from '../../safe.js'
import { canCopy } from '../../copy.js'
import { rooms } from '../chat/state.js'
import { panel, rows, row, el, button, copyButton, ago } from './ui.js'

const bridge = window.bridge

const READ = {
  list_rooms: () => t('Listed the shared rooms'),
  search: () => t('Searched'),
  list_calls: () => t('Listed the calls'),
  get_call_notes: () => t('Read a call’s notes'),
  list_decisions: () => t('Read the decisions'),
  list_tasks: () => t('Read the tasks')
}

export function aiToolsPanel() {
  const command = el('div', 'snap-note__command ai-tools__command')
  const shared = rows()
  const readers = rows()
  const reads = rows()
  const stop = button(t('Stop sharing every room'), 'btn btn--danger btn--sm')
  stop.addEventListener(
    'click',
    safely(() => aiTools.stopAll())
  )
  const element = panel(
    {
      title: t('AI tools'),
      description: t(
        'An AI tool on this computer, such as Claude Code, can read the rooms you share with it: their messages, call transcripts, minutes, decisions and tasks. It can’t write anything. Every room starts off: share one from its menu, AI tools.'
      )
    },
    rows(
      row({
        icon: 'laptop',
        tone: 4,
        title: t('Connect an AI tool'),
        description: t('Add Capy to it as an MCP server with this command. Capy needs to be open.')
      })
    ),
    command,
    el('h3', 'ai-tools__heading', t('Shared rooms')),
    shared,
    el('h3', 'ai-tools__heading', t('Reading now')),
    readers,
    el('h3', 'ai-tools__heading', t('Last reads')),
    reads,
    stop
  )
  element.id = 'ai-tools'

  bridge.mcpCommand().then((found) => {
    if (!found) return
    const line = ['claude mcp add capy --', ...[found.command, ...found.args].map(quoted)].join(' ')
    const code = el('code', 'snap-note__code mono', line)
    code.dir = 'ltr'
    command.replaceChildren(code)
    if (canCopy()) {
      command.append(copyButton(line, { label: t('Copy'), text: true, className: 'btn--sm' }))
    }
  })

  const draw = ({ rooms: ids, clients, reads: last }) => {
    const named = ids.filter((id) => rooms.get(id)?.name)
    shared.replaceChildren(
      ...(named.length
        ? named.map((id) => {
            const off = button(t('Stop sharing'), 'btn btn--sm')
            off.addEventListener(
              'click',
              safely(() => aiTools.share(id, false))
            )
            return row({ icon: 'users', tone: 1, title: rooms.get(id).name, actions: [off] })
          })
        : [row({ title: t('No room is shared with AI tools.') })])
    )
    readers.replaceChildren(
      ...(clients.length
        ? clients.map((client) =>
            row({
              icon: 'sparkle',
              tone: 2,
              title: client.name || t('An AI tool'),
              description: t('Connected {time}', { time: ago(client.since) })
            })
          )
        : [row({ title: t('No AI tool is reading now.') })])
    )
    reads.replaceChildren(
      ...last.map((read) =>
        row({
          title: READ[read.tool](),
          description: [read.client || t('An AI tool'), rooms.get(read.roomId)?.name, ago(read.at)]
            .filter(Boolean)
            .join(' · ')
        })
      )
    )
    reads.hidden = last.length === 0
    reads.previousElementSibling.hidden = last.length === 0
    stop.hidden = ids.length === 0
  }
  draw(aiTools.current())
  aiTools.onChange(draw)
  aiTools.load()
  return element
}

// each part as the shell takes it: PowerShell and cmd in double quotes, others in single ones
function quoted(part) {
  if (/^[\w./:@=-]+$/.test(part)) return part
  return bridge.platform === 'win32' ? '"' + part + '"' : "'" + part.replaceAll("'", "'\\''") + "'"
}
