// The rows of a room's Files panel: its folders, its files with their rings, and the files of an
// upload going in.
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { ring } from '../../ui/ring.js'
import { iconButton, h } from './dom.js'
import { shortWhen } from './format.js'
import * as files from './filesstate.js'
import * as fileRows from './filesrows.js'
import * as fileActions from './filesactions.js'
import { measuredParts } from './incoming.js'
import { each, listOf, numberOf, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import {
  focus,
  focused,
  isOpen,
  nameField,
  query,
  rename,
  renaming,
  room,
  toggle
} from './filespanel.js'

// Whether a node, or something inside it, matches the search
function matches(node) {
  if (!query) return true
  if (textOf(node?.shownAs).toLowerCase().includes(query)) return true
  return node?.kind === 'folder' && [...listOf(node.folders), ...listOf(node.files)].some(matches)
}

// A node that can't be drawn costs only itself (and what is in it), never the tree
const brokenRow = () => brokenItem('li', 'frow')

export function rowsOf(folder, folderId, depth, data) {
  const rows = each(
    listOf(folder.folders),
    (child) => {
      if (!matches(child)) return null
      const open = isOpen(child.id)
      const li = h(
        'li',
        { role: 'treeitem', 'aria-expanded': String(open) },
        folderRow(child, depth, open, data)
      )
      if (open) li.append(h('ul', { role: 'group' }, ...rowsOf(child, child.id, depth + 1, data)))
      return li
    },
    brokenRow
  )
  rows.push(
    ...each(
      listOf(folder.files),
      (file) => {
        if (!matches(file)) return null
        return h('li', { role: 'treeitem' }, fileRow(file, depth, data))
      },
      brokenRow
    )
  )
  // the files of the upload going in now that land in this folder, each with its own arc
  rows.push(
    ...each(
      fileRows.uploadingIn(room.id, folderId),
      (item) => h('li', { role: 'treeitem' }, uploadRow(item, depth, files.uploads.get(room.id))),
      brokenRow
    )
  )
  return rows
}

function folderRow(folder, depth, open, data) {
  const more = iconButton('more', t('More'), {
    class: 'btn btn--sm btn--icon btn--quiet frow__more',
    'aria-haspopup': 'menu'
  })
  const down = ring({ state: 'available', label: t('Download the folder') })
  const row = h(
    'div',
    {
      class: ['frow', 'frow--folder', open && 'frow--open', focused === folder.id && 'is-selected']
        .filter(Boolean)
        .join(' '),
      tabindex: '-1',
      draggable: renaming === folder.id ? 'false' : 'true', // moved by a drag
      dataset: { id: folder.id, kind: 'folder' }
    },
    h('span', { class: 'frow__chev' }, icon('chevronRight')),
    h('span', { class: 'frow__folder' }, icon(open ? 'folderOpen' : 'folder')),
    h(
      'span',
      { class: 'frow__text' },
      nameField(folder),
      h(
        'span',
        { class: 'frow__meta' },
        h('span', { class: 'frow__meta-text' }, fileRows.countText(folder.count))
      )
    ),
    h('span', { class: 'frow__side' }, down, more)
  )
  row.style.setProperty('--depth', depth)
  row.addEventListener(
    'click',
    safely((event) => {
      if (event.target.closest('.frow__side') || renaming === folder.id) return
      toggle(folder.id, !open)
    })
  )
  down.addEventListener(
    'click',
    safely(() => files.send('download-room-file', { id: folder.id }))
  )
  more.addEventListener(
    'click',
    safely(() => fileActions.openMenu(row, more, fileActions.folderItems(folder, data, { rename })))
  )
  return row
}

function fileRow(file, depth, data) {
  const { button, state, transfer, holder } = fileActions.fileRing(file, data)
  const more = iconButton('more', t('More'), {
    class: 'btn btn--sm btn--icon btn--quiet frow__more',
    'aria-haspopup': 'menu'
  })
  const row = h(
    'div',
    {
      class: ['frow', 'frow--file', 'frow--' + state, focused === file.id && 'is-selected']
        .filter(Boolean)
        .join(' '),
      tabindex: '-1',
      draggable: renaming === file.id ? 'false' : 'true',
      dataset: { id: file.id, kind: 'file', state }
    },
    h('span', { class: 'frow__chev', 'aria-hidden': 'true' }),
    fileRows.fileBadge(file.name, file.type),
    h('span', { class: 'frow__text' }, nameField(file), metaOf(file, state, transfer, holder)),
    h('span', { class: 'frow__side' }, button, more)
  )
  row.style.setProperty('--depth', depth)
  row.addEventListener(
    'click',
    safely((event) => {
      if (event.target.closest('.frow__side') || event.target.closest('.frow__retry')) return
      focus(file.id)
    })
  )
  row.addEventListener(
    'dblclick',
    safely(() => fileActions.act(file, state))
  )
  more.addEventListener(
    'click',
    safely(() =>
      fileActions.openMenu(row, more, fileActions.fileItems(file, state, data, { rename }))
    )
  )
  return row
}

function metaOf(file, state, transfer, holder) {
  const text = h('span', { class: 'frow__meta-text' })
  if (state === 'failed') {
    text.append(fileRows.statusOf(file, state, transfer, holder)[0], ' · ')
    const retry = h('button', { type: 'button', class: 'frow__retry' }, t('Try again'))
    retry.addEventListener(
      'click',
      safely(() => fileActions.act(file, 'failed'))
    )
    text.append(retry)
  } else if (state === 'available' || state === 'downloaded') {
    const parts = [
      h('span', { class: 'num' }, files.bytesText(file.size)),
      fileRows.nameFor(file.by),
      shortWhen(file.at)
    ]
    if (state === 'downloaded') parts.push(h('span', { class: 'is-here' }, t('On this computer')))
    parts.forEach((part, i) => {
      if (i) text.append(' ', h('span', { class: 'dot', 'aria-hidden': 'true' }), ' ')
      text.append(part)
    })
  } else {
    text.append(fileRows.statusOf(file, state, transfer, holder)[0])
  }
  const meta = h('span', { class: 'frow__meta' }, text)
  if (numberOf(file.versions, 1) > 1) {
    meta.append(h('span', { class: 'frow__ver mono' }, 'v' + file.versions))
  }
  return meta
}

// One file of an upload going in: its name, what was read of it and its arc
function uploadRow(item, depth, upload) {
  // what a peer's progress message says is read as text and numbers, whatever it holds
  const name = textOf(item.name, 500)
  const size = Math.max(0, numberOf(item.size, 0))
  const bytes = Math.max(0, numberOf(item.bytes, 0))
  const pct = size > 0 ? Math.min(100, (100 * bytes) / size) : 100
  const row = h(
    'div',
    { class: 'frow frow--file frow--uploading', dataset: { state: 'uploading' } },
    h('span', { class: 'frow__chev', 'aria-hidden': 'true' }),
    fileRows.fileBadge(name),
    h(
      'span',
      { class: 'frow__text' },
      h('span', { class: 'frow__name' }, name),
      h(
        'span',
        { class: 'frow__meta' },
        h(
          'span',
          { class: 'frow__meta-text' },
          // the speed and the time left are the whole upload's; first, a file of a size the room
          // has is read to compare its bytes
          [
            item.checking
              ? t('Checking · {got} of {size}', {
                  got: files.bytesText(bytes),
                  size: files.bytesText(size)
                })
              : t('Adding · {got} of {size}', {
                  got: files.bytesText(bytes),
                  size: files.bytesText(size)
                }),
            ...(item.checking
              ? []
              : measuredParts({ speed: upload?.speed, left: upload?.left }, files.bytesText))
          ].join(' · ')
        )
      )
    ),
    h(
      'span',
      { class: 'frow__side' },
      ring({ state: 'uploading', pct, label: item.checking ? t('Checking') : t('Adding') })
    )
  )
  row.style.setProperty('--depth', depth)
  return row
}
