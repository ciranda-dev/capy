// The Background picker: Off, Light blur, Strong blur, then the pictures (the four bundled and
// up to three of your own, with Add your picture…), and a note. One component for the lobby's
// popover, the call's (from the Camera caret's Choose a picture…) and Settings → Audio & video,
// inline. A pick applies at once: the setting is written (media/backdrop.js) and the place that
// has a self view shows it. The blur rows carry a swatch drawn in CSS, never your camera.
import { t } from '../i18n.js'
import { icon } from './icons.js'
import { report } from '../safe.js'
import * as backdrop from '../media/backdrop.js'

// createPicker({ secure, cameraOn, osBlur }) → { element, refresh(), destroy() }. secure: a secure
// room's lobby or call (no Add tile: add it in Settings); cameraOn(): whether the camera is on
// where the picker is (off, the note says the pick shows when it is); osBlur(): whether the
// system already blurs this camera (Windows: the rows are off)
export function createPicker({
  secure = false,
  cameraOn = () => true,
  osBlur = () => false,
  inline = false
} = {}) {
  const element = el('div', 'bd-picker' + (inline ? ' bd-picker--inline' : ''))
  const group = el('div', 'bd-picker__group')
  group.setAttribute('role', 'radiogroup')
  group.setAttribute('aria-label', t('Background'))
  const error = el('p', 'input-hint is-invalid bd-picker__error')
  error.hidden = true
  const note = el('p', 'menu__note bd-picker__note')
  element.append(group, error, note)
  let own = []
  let closed = false

  const offChange = backdrop.onChange(() => draw())

  function radio(className, label, checked, disabled) {
    const item = el('button', className)
    item.type = 'button'
    item.setAttribute('role', 'radio')
    item.setAttribute('aria-checked', String(checked))
    item.setAttribute('aria-label', label)
    item.tabIndex = checked ? 0 : -1
    if (disabled) item.setAttribute('aria-disabled', 'true')
    return item
  }

  function pick(next) {
    error.hidden = true
    backdrop.forgetVerdict(next.mode === 'image' ? 'image' : 'blur')
    backdrop.save(next)
  }

  function draw() {
    if (closed) return
    const current = backdrop.current()
    const missing = backdrop.unavailable()
    const blocked = !!missing || osBlur()
    const focused = element.contains(document.activeElement)
    const rows = []
    group.replaceChildren()
    if (!inline) group.append(el('p', 'menu__heading', t('Background')))
    const list = el('div', 'bd-picker__rows')
    for (const [mode, strength, label, swatch] of [
      ['off', null, t('Off'), ''],
      ['blur', 'light', t('Light blur'), ' bd-swatch--light'],
      ['blur', 'strong', t('Strong blur'), ' bd-swatch--strong']
    ]) {
      const checked = current.mode === mode && (mode !== 'blur' || current.strength === strength)
      const row = radio('menu__item bd-picker__row', label, checked, blocked && mode !== 'off')
      const text = el('span', 'menu__label', label)
      const verdict = mode === 'blur' ? backdrop.verdictOf('blur') : null
      if (verdict && !verdict.ok && !checked) {
        text.append(el('span', 'bd-picker__sub', ' · ' + t('Too slow on this computer')))
      }
      const tick = el('span', 'menu__tick')
      tick.append(icon('check'))
      row.append(el('span', 'bd-swatch' + swatch), text, tick)
      row.addEventListener('click', () => {
        if (row.getAttribute('aria-disabled') === 'true') return
        pick(mode === 'off' ? { mode } : { mode, strength })
      })
      list.append(row)
      rows.push(row)
    }
    group.append(list, el('p', 'menu__heading', t('Picture')))
    const grid = el('div', 'bd-picker__pics')
    for (const id of backdrop.PICTURES) {
      const name = backdrop.pictureName(id)
      const checked = current.mode === 'image' && current.image === id
      const tile = radio('bd-pic', t('Picture: {name}', { name }), checked, blocked)
      tile.style.backgroundImage = `url("${backdrop.pictureUrl(id)}")`
      tile.title = name
      tile.addEventListener('click', () => {
        if (tile.getAttribute('aria-disabled') !== 'true') pick({ mode: 'image', image: id })
      })
      grid.append(tile)
      rows.push(tile)
    }
    own.forEach((item, i) => {
      const checked = current.mode === 'image' && current.image === 'own:' + item.id
      const slot = el('span', 'bd-pic-slot')
      const tile = radio(
        'bd-pic bd-pic--own',
        t('Your picture {n}', { n: i + 1 }),
        checked,
        blocked
      )
      tile.style.backgroundImage = `url("${item.thumb}")`
      tile.addEventListener('click', () => {
        if (tile.getAttribute('aria-disabled') !== 'true') {
          pick({ mode: 'image', image: 'own:' + item.id })
        }
      })
      const remove = el('button', 'btn btn--icon btn--sm bd-pic__remove')
      remove.type = 'button'
      remove.setAttribute('aria-label', t('Remove this picture'))
      remove.title = t('Remove this picture')
      remove.append(icon('x'))
      remove.addEventListener('click', async () => {
        try {
          await backdrop.removeOwn(item.id)
          await loadOwn()
        } catch (err) {
          report(err)
        }
      })
      slot.append(tile, remove)
      grid.append(slot)
      rows.push(tile)
    })
    if (!secure && own.length < backdrop.OWN_MAX && !missing) {
      const add = el('button', 'bd-pic bd-pic--add')
      add.type = 'button'
      add.append(icon('plus'), el('span', 'bd-pic__add-text', t('Add your picture…')))
      add.addEventListener('click', addPicture)
      grid.append(add)
    }
    group.append(grid)
    // nothing is picked by a click on the group's empty space: the checked radio takes the focus
    if (!rows.some((row) => row.tabIndex === 0) && rows[0]) rows[0].tabIndex = 0
    group.onkeydown = (event) => move(event, rows)
    note.textContent = missing
      ? t('Not available on this computer: Capy can’t use its graphics for this (no WebGL2).')
      : osBlur()
        ? t('Windows is already blurring this camera. Capy adds nothing to it.')
        : !cameraOn()
          ? t('Turn your camera on to see it.')
          : t('Hides your room; it can miss what you hold or what’s close to you.')
    if (focused) (rows.find((row) => row.tabIndex === 0) || rows[0])?.focus()
  }

  function move(event, rows) {
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']
    if (!keys.includes(event.key)) return
    const at = rows.indexOf(document.activeElement)
    if (at < 0) return
    event.preventDefault()
    const rtl = document.documentElement.dir === 'rtl'
    const forward = event.key === 'ArrowDown' || event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')
    const next = rows[(at + (forward ? 1 : rows.length - 1)) % rows.length]
    for (const row of rows) row.tabIndex = row === next ? 0 : -1
    next.focus()
  }

  async function addPicture() {
    error.hidden = true
    try {
      const added = await backdrop.addOwn()
      if (!added) return
      if (added.error) {
        error.textContent = t('Couldn’t read that picture.')
        error.hidden = false
        return
      }
      await loadOwn()
      pick({ mode: 'image', image: 'own:' + added.id })
    } catch (err) {
      report(err)
      error.textContent = t('Couldn’t read that picture.')
      error.hidden = false
    }
  }

  async function loadOwn() {
    try {
      own = await backdrop.listOwn()
    } catch (err) {
      report(err)
      own = []
    }
    draw()
  }

  draw()
  loadOwn()
  return {
    element,
    refresh: draw,
    focus() {
      ;(
        element.querySelector('[role="radio"][tabindex="0"]') ||
        element.querySelector('[role="radio"]')
      )?.focus()
    },
    destroy() {
      closed = true
      offChange()
    }
  }
}

// The picker as a popover over an anchor (the lobby's Background button, the call's Camera
// control): a dialog above it, closed by Esc, a click outside or the anchor again; focus goes back
// to the anchor. → { close() }
export function openPopover(anchor, options = {}) {
  const dialog = el('div', 'menu bd-popover')
  dialog.setAttribute('role', 'dialog')
  dialog.setAttribute('aria-label', t('Background'))
  const picker = createPicker(options)
  dialog.append(picker.element)
  document.body.append(dialog)
  const place = () => {
    const box = anchor.getBoundingClientRect()
    const left = box.left + box.width / 2 - dialog.offsetWidth / 2
    dialog.style.left =
      Math.max(8, Math.min(left, window.innerWidth - dialog.offsetWidth - 8)) + 'px'
    dialog.style.top = Math.max(8, box.top - dialog.offsetHeight - 10) + 'px'
  }
  place()
  const observer = new window.ResizeObserver(place)
  observer.observe(dialog)
  anchor.setAttribute('aria-expanded', 'true')
  picker.focus()
  let closed = false
  const onKey = (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    close()
    anchor.focus()
  }
  const onClick = (event) => {
    if (!dialog.contains(event.target) && !anchor.contains(event.target)) close()
  }
  function close() {
    if (closed) return
    closed = true
    observer.disconnect()
    picker.destroy()
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('click', onClick, true)
    anchor.setAttribute('aria-expanded', 'false')
    dialog.remove()
    options.onClose?.()
  }
  document.addEventListener('keydown', onKey, true)
  setTimeout(() => {
    if (!closed) document.addEventListener('click', onClick, true)
  }, 0)
  return {
    close,
    refresh: picker.refresh,
    get closed() {
      return closed
    }
  }
}

// The small chip over your preview or your tile: what the effect is doing now, or null
export function statusChip(status) {
  if (!status) return null
  const chip = el('span', 'bd-chip')
  chip.setAttribute('role', 'status')
  chip.setAttribute('aria-live', 'polite')
  switch (status.status) {
    case 'loading':
      chip.append(
        el('span', 'bd-chip__spin'),
        document.createTextNode(t('Getting the effect ready…'))
      )
      return chip
    case 'checking':
      chip.append(
        el('span', 'bd-chip__spin'),
        document.createTextNode(t('Checking this computer…'))
      )
      return chip
    case 'slow':
      chip.classList.add('bd-chip--warn')
      if (status.ms === null) {
        chip.textContent = t('Too slow on this computer')
        return chip
      }
      chip.append(
        ...withNumber(t('Too slow on this computer · {ms} ms a frame', { ms: MARK }), status.ms)
      )
      return chip
    case 'lower':
      chip.classList.add('bd-chip--warn')
      chip.textContent = t('Blur at lower quality')
      chip.title = t(
        'This computer is behind on the background effect, so it is drawn rougher to keep your picture moving.'
      )
      return chip
    default:
      return null
  }
}

// A translated line with its number kept left to right in mono, isolated from the text around it
const MARK = '\uE000'
function withNumber(text, value) {
  const [before, after = ''] = text.split(MARK)
  const number = el('bdi', 'bd-chip__ms mono', String(value))
  number.dir = 'ltr'
  return [before, number, after].filter((part) => part !== '')
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
