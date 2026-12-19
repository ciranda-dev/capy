// The dialogs of a room's Files: save, new folder, rename, remove from Files, and a file's
// versions with how many this computer keeps.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { ring } from '../../ui/ring.js'
import { select as uiSelect } from '../../ui/select.js'
import { h, iconButton } from './dom.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { shortWhen } from './format.js'
import { each, listOf, numberOf, safely, settle, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { KEEPS, bytesText, nextRef, readData, room, send } from './filesstate.js'
import { fileBadge, fileState, nameFor, pctOf, ringLabel } from './filesrows.js'

export async function saveFile(file, version = null) {
  const dest = await settle(
    window.bridge.roomFileSaveTo?.({ name: file?.shownAs, title: t('Save') }),
    null
  )
  if (dest) send('save-room-file', { id: file.id, version, dest, ref: nextRef('save') })
}

export async function saveFolder(folder) {
  const dest = await settle(
    window.bridge.roomFileSaveTo?.({ folder: true, title: t('Save the folder') }),
    null
  )
  if (dest) send('save-room-file', { id: folder.id, dest, ref: nextRef('save') })
}

export function newFolder(parent) {
  const input = h('input', {
    class: 'input',
    'aria-label': t('Folder name'),
    autofocus: true
  })
  // a folder's name is held as every device's apply takes it, said near it and past it
  const limit = h('span', {})
  const held = limitField(input, TEXT.fileName, limit)
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const create = h('button', { type: 'submit', class: 'btn btn--primary' }, t('Create'))
  const form = h(
    'form',
    { class: 'modal__form' },
    modalHead(t('New folder')),
    input,
    limit,
    modalActions(cancel, create)
  )
  const modal = new Modal({ label: t('New folder') })
  cancel.addEventListener('click', () => modal.close())
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const name = input.value.trim()
    if (!name || !held.ok()) return
    send('add-room-folder', { parent, name, ref: nextRef('folder') })
    modal.close()
  })
  modal.open(form)
}

// A name changed in a small dialog (the page's table has no room to type in a row)
export function renameInDialog(node) {
  const input = h('input', {
    class: 'input',
    value: textOf(node?.name, 500),
    'aria-label': t('Rename'),
    autofocus: true
  })
  const limit = h('span', {}) // as a new folder's
  const held = limitField(input, TEXT.fileName, limit)
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const save = h('button', { type: 'submit', class: 'btn btn--primary' }, t('Rename'))
  const form = h(
    'form',
    { class: 'modal__form' },
    modalHead(t('Rename')),
    input,
    limit,
    modalActions(cancel, save)
  )
  const modal = new Modal({ label: t('Rename') })
  cancel.addEventListener('click', () => modal.close())
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const name = input.value.trim()
    if (!held.ok()) return
    if (name && name !== node?.name) send('rename-room-file', { id: node.id, name })
    modal.close()
  })
  modal.open(form)
}

export async function newVersion(file) {
  const [path] = listOf(await settle(window.bridge.pickRoomFiles?.({}), null))
  if (path) send('add-file-version', { id: file.id, path, ref: nextRef('version') })
}

// Out of the room's Files for everyone, and off this computer: what it says is what happens
export function removeFromFiles(nodes) {
  // a destructive dialog: Cancel has the focus, never the danger button
  const cancel = h(
    'button',
    { type: 'button', class: 'btn btn--quiet', autofocus: true },
    t('Cancel')
  )
  const remove = h('button', { type: 'button', class: 'btn btn--danger' }, t('Remove'))
  const modal = new Modal({ label: t('Remove from Files') })
  cancel.addEventListener('click', () => modal.close())
  remove.addEventListener('click', () => {
    for (const node of nodes) send('delete-room-file', { id: node.id })
    modal.close()
  })
  const [node] = nodes
  if (!node) return
  const title =
    nodes.length > 1
      ? t('Remove {count} items from Files?', { count: nodes.length })
      : node.kind === 'folder'
        ? t('Remove “{name}” and the {count} files in it from Files?', {
            name: node.shownAs,
            count: node.count
          })
        : t('Remove “{name}” from Files?', { name: node.shownAs })
  modal.open(
    h(
      'div',
      { class: 'modal__body' },
      modalHead(
        title,
        t(
          'It leaves the room’s Files for everyone and stops being shared from your computer. People who already downloaded it keep their copy.'
        )
      ),
      modalActions(cancel, remove)
    )
  )
}

// A version number from a peer: a number or a short text, else the first
function versionOf(value) {
  return typeof value === 'string' ? textOf(value, 100) : numberOf(value, 0)
}

// The versions of a file, newest first, each with its ring; an older one can be made the
// current one again (a new version that names the same bytes and key: nothing is uploaded)
export function showVersions(file) {
  const list = h('ul', { class: 'versions' })
  const modal = new Modal({ label: t('Versions') })
  const close = iconButton('x', t('Close'))
  close.addEventListener('click', () => modal.close())
  const row = (version, i, versions) => {
    const n = versions.length - i
    const fake = { ...file, version: versionOf(version.version), here: false }
    const by = textOf(version.by, 300)
    const transfers = readData(room?.id)?.transfers || []
    const { state, transfer } = fileState(fake, transfers)
    const button = ring({ state, pct: pctOf(transfer), label: ringLabel(state, transfer, by) })
    button.addEventListener(
      'click',
      safely(() => {
        if (state === 'available' || state === 'failed') {
          send('download-room-file', { id: file.id, version: versionOf(version.version) })
        } else if (state === 'downloaded') saveFile(file, versionOf(version.version))
      })
    )
    const actions = h('span', { class: 'version__act' })
    if (i > 0) {
      const restore = h(
        'button',
        { type: 'button', class: 'btn btn--sm version__restore' },
        t('Restore')
      )
      restore.addEventListener(
        'click',
        safely(() => {
          send('restore-file-version', { id: file.id, version: versionOf(version.version) })
          modal.close()
        })
      )
      actions.append(restore)
    }
    actions.append(button)
    return h(
      'li',
      { class: 'version' + (i === 0 ? ' version--current' : '') },
      h('span', { class: 'version__n mono' }, 'v' + n),
      h(
        'span',
        { class: 'version__text' },
        h(
          'span',
          { class: 'version__line' },
          h('span', { class: 'num' }, bytesText(version.size)),
          i === 0 ? h('span', { class: 'version__tag' }, t('Current')) : null
        ),
        h('span', { class: 'version__meta' }, nameFor(by) + ' · ' + shortWhen(version.at))
      ),
      actions
    )
  }
  const off = bus.on(
    'file-versions',
    safely(({ roomId, id, versions }) => {
      if (roomId !== room?.id || id !== file.id) return
      const all = listOf(versions).filter((one) => one && typeof one === 'object')
      list.replaceChildren(
        ...each(
          all,
          (version, i) => row(version, i, all),
          () => brokenItem('li', 'version')
        )
      )
    })
  )
  modal.onClose = () => off?.()
  modal.open(
    h(
      'div',
      { class: 'files-versions' },
      h(
        'div',
        { class: 'files-versions__head' },
        fileBadge(file.name, file.type),
        h(
          'span',
          { class: 'files-versions__title' },
          h('h2', {}, file.shownAs),
          h('p', {}, t('{count} versions · each kept in the history', { count: file.versions }))
        ),
        close
      ),
      list,
      h(
        'p',
        { class: 'files-versions__foot' },
        t(
          'Restore makes that version the current one again, as a new version. Every version stays in the history.'
        )
      ),
      keepField()
    )
  )
  send('get-file-versions', { id: file.id })
}

// How many versions of each file of the room keep their bytes on this computer; an older one's
// bytes leave it, and a Download brings them back from a device that has them
function keepField() {
  const label = (n) =>
    n === 0
      ? t('All of them')
      : n === 1
        ? t('The newest one')
        : t('The newest {count}', { count: n })
  const select = uiSelect({
    label: t('Versions kept on this computer'),
    className: 'input input--sm input--select files-keep__select',
    options: KEEPS.map((n) => ({ value: String(n), label: label(n) })),
    value: String(readData(room?.id)?.keep ?? 0)
  })
  select.addEventListener(
    'change',
    safely(() => send('set-room-files-keep', { keep: Number(select.value) }))
  )
  return h(
    'div',
    { class: 'files-keep' },
    h(
      'label',
      { class: 'files-keep__row' },
      h('span', { class: 'files-keep__title' }, t('Versions kept on this computer')),
      select
    ),
    h(
      'p',
      { class: 'files-keep__note' },
      t(
        'For every file of this room. Older versions stay in the history, and their bytes leave this computer; a Download brings one back from a device that has it.'
      )
    )
  )
}
