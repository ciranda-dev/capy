// The tray above the composer: files picked with Attach, dropped on the room or pasted go in it,
// and Send shares them with the composer's text as their caption.
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { closeViewer } from '../../ui/viewer.js'
import { h } from './dom.js'
import { sizeOf } from './incoming.js'
import { showMenu } from './popups.js'
import { MAX_FILE, MAX_FILES, fileItem, localThumb, queue, resetSends } from './files.js'
import { resetViews } from './filesview.js'
import { resetBigFiles } from './bigfiles.js'
import { resetRemoved } from './filesremoved.js'

let tray = null // { element, list, notice, count, input, onChange }
let trayRoom = null
const trays = new Map() // room id -> [{ id, file, name, size, type, url, record }]

// onChange(): the tray filled or emptied; opening(button): false when the menu may not open;
// also(): rows after File; extra(): rows Attach's menu ends with, after a line
export function mountAttachments({
  form,
  field,
  input,
  attach,
  onChange,
  opening = () => true,
  also = () => [],
  extra = () => []
}) {
  const picker = h('input', { type: 'file', multiple: true, hidden: true, tabindex: '-1' })
  const mediaPicker = h('input', {
    type: 'file',
    multiple: true,
    accept: 'image/*,video/*',
    hidden: true,
    tabindex: '-1'
  })
  const list = h('ul', { class: 'attach-tray__list', role: 'list' })
  const notice = h('p', { class: 'attach-tray__notice', hidden: true, role: 'status' })
  const count = h('span', { class: 'attach-tray__count' })
  const more = h(
    'button',
    { type: 'button', class: 'chip chip--btn attach-tray__btn', 'aria-haspopup': 'menu' },
    icon('plus'),
    t('Add')
  )
  const clear = h(
    'button',
    { type: 'button', class: 'chip chip--btn attach-tray__btn' },
    t('Clear')
  )
  const element = h(
    'div',
    { class: 'attach-tray', hidden: true, role: 'group', 'aria-label': t('Files to send') },
    h('div', { class: 'attach-tray__head' }, count, more, clear),
    list,
    notice
  )
  form.insertBefore(element, field)
  form.append(picker, mediaPicker)
  tray = { element, list, notice, count, input, onChange }

  // The menu opens above `over` (the composer's field for Attach): the composer sits at the
  // bottom of the window
  const choose = (anchor, over) => {
    if (!opening(anchor)) return
    const pick = (chooser) => () => {
      anchor.focus() // where the focus comes back once the picker closes
      chooser.click()
    }
    const rows = anchor === attach ? extra() : []
    const more = anchor === attach ? also() : []
    const menu = showMenu(anchor, [
      { label: t('Photos and videos'), run: pick(mediaPicker) },
      { label: t('File'), run: pick(picker) },
      ...more,
      ...(rows.length > 0 ? [{ separator: true }, ...rows] : [])
    ])
    const top = over.getBoundingClientRect().top - menu.offsetHeight - 6
    menu.style.top = Math.max(8, top) + 'px'
  }
  attach.addEventListener('click', () => choose(attach, field))
  more.addEventListener('click', () => choose(more, more))
  clear.addEventListener('click', () => {
    setItems([])
    input.focus()
  })
  for (const chooser of [picker, mediaPicker]) {
    chooser.addEventListener('change', () => {
      addFiles([...chooser.files])
      chooser.value = ''
    })
  }
  // A pasted image goes in the tray; pasted text still pastes
  input.addEventListener('paste', (event) => {
    const files = [...(event.clipboardData?.files || [])]
    if (files.length === 0) return
    if (!event.clipboardData.getData('text/plain')) event.preventDefault()
    addFiles(files)
  })
}

// The room the composer writes to: each room keeps its own tray
export function setAttachmentsRoom(room) {
  trayRoom = room
  drawTray()
}

export function hasAttachments() {
  return items().length > 0
}

function items() {
  return trays.get(trayRoom?.id) || []
}

function setItems(list, problem = '') {
  for (const item of items()) if (!list.includes(item)) URL.revokeObjectURL(item.url)
  if (trayRoom) trays.set(trayRoom.id, list)
  drawTray(problem)
}

// Files into the tray; what doesn't fit is said under it
function addFiles(files) {
  if (!trayRoom || !tray) return
  const list = [...items()]
  const problems = []
  for (const file of files) {
    if (list.length >= MAX_FILES) {
      problems.push(
        t("A message takes up to {max} files, so {name} wasn't added.", {
          max: MAX_FILES,
          name: file.name
        })
      )
      break
    }
    // a big file is read by its path, so a pasted one can't be one
    if (file.size > MAX_FILE && !window.bridge.pathForFile?.(file)) {
      problems.push(
        t('{name} is over {size}, which only a file on this computer can be.', {
          name: file.name,
          size: sizeOf(MAX_FILE)
        })
      )
      continue
    }
    list.push(
      fileItem(file, file.name && file.name !== 'image.png' ? file.name : pastedName(file.type))
    )
  }
  setItems(list, problems.slice(0, 2).join(' '))
  tray.input.focus()
}

function pastedName(type) {
  const [day, time] = new Date().toISOString().slice(0, 19).replaceAll(':', '.').split('T')
  const ext = (type || 'image/png').split('/')[1].replace('jpeg', 'jpg')
  return t('Pasted image {day} at {time}', { day, time }) + '.' + ext
}

function drawTray(problem = '') {
  if (!tray) return
  const list = items()
  tray.element.hidden = list.length === 0 && !problem
  tray.count.textContent =
    list.length === 1 ? t('1 file') : t('{count} files', { count: list.length })
  tray.notice.hidden = !problem
  tray.notice.textContent = problem
  tray.list.replaceChildren(
    ...list.map((item) => {
      const remove = h(
        'button',
        {
          type: 'button',
          class: 'btn btn--sm btn--icon btn--round btn--stage attach-tray__remove',
          'aria-label': t('Remove {name}', { name: item.name })
        },
        icon('x')
      )
      remove.addEventListener('click', () => {
        setItems(items().filter((other) => other !== item))
        tray.input.focus()
      })
      return h(
        'li',
        { class: 'attach-tray__item', title: item.name },
        localThumb(item),
        h('span', { class: 'attach-tray__name' }, item.name),
        h('span', { class: 'attach-tray__size' }, sizeOf(item.size)),
        remove
      )
    })
  )
  tray.onChange()
}

// Send: the tray's files into `room`, with `caption`. False when the tray was empty
// extras: the message it answers and who the caption mentions
export function sendAttachments(room, caption, extras = {}) {
  const list = trays.get(room?.id) || []
  if (list.length === 0) return false
  trays.set(room.id, [])
  drawTray()
  queue(room, list, caption, extras)
  return true
}

// Files dragged over `area` light it up; dropped, they go in the tray
export function mountDrop(area, roomName) {
  const title = h('strong', { class: 'drop__title' })
  const overlay = h(
    'div',
    { class: 'drop', hidden: true, 'aria-hidden': 'true' },
    h(
      'div',
      { class: 'drop__box' },
      h('span', { class: 'drop__mark' }, icon('upload')),
      title,
      h('span', { class: 'drop__text' }, t('Photos, videos and files of any size'))
    )
  )
  area.append(overlay)
  let depth = 0
  const carriesFiles = (event) => [...(event.dataTransfer?.types || [])].includes('Files')
  area.addEventListener('dragenter', (event) => {
    if (!carriesFiles(event) || !trayRoom) return
    event.preventDefault()
    depth++
    title.textContent = t('Drop to share in {room}', { room: roomName() })
    overlay.hidden = false
  })
  area.addEventListener('dragover', (event) => {
    if (!carriesFiles(event) || !trayRoom) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  })
  area.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1)
    if (depth === 0) overlay.hidden = true
  })
  area.addEventListener('drop', (event) => {
    depth = 0
    overlay.hidden = true
    if (carriesFiles(event) && trayRoom) addFiles([...event.dataTransfer.files])
  })
  // Anywhere else (or with no room open) a dropped file does nothing: the window would
  // otherwise open it
  document.addEventListener('dragover', (event) => {
    if (!carriesFiles(event) || event.defaultPrevented) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'none'
  })
  document.addEventListener('drop', (event) => {
    if (carriesFiles(event)) event.preventDefault()
  })
}

// A log out: nothing of the old identity's files stays
export function resetFiles() {
  for (const list of trays.values()) for (const item of list) URL.revokeObjectURL(item.url)
  trays.clear()
  resetSends()
  resetViews()
  resetBigFiles()
  resetRemoved()
  closeViewer()
  drawTray()
}
