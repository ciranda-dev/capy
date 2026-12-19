import { h } from './dom.js'
import { icon } from '../../ui/icons.js'
import { rtl } from '../../i18n.js'
import { attempt, listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

let openMenu = null

export function showMenu(
  anchor,
  items,
  { x, endX, y, align = 'start', rich = false, above = false, className = '' } = {}
) {
  closeMenu()
  const menu = h('div', {
    class: ['menu', rich && 'menu--rich', typeof className === 'string' && className]
      .filter(Boolean)
      .join(' '),
    role: 'menu'
  })
  try {
    drawMenu(menu, anchor, items, { x, endX, y, align, rich, above })
  } catch (err) {
    report(err)
    closeMenu()
    menu.remove()
  }
  return menu
}

function glyph(name) {
  return attempt(() => icon(typeof name === 'string' ? name : undefined), null)
}

function words(value) {
  return textOf(value, 500)
}

function drawItem(item, rich, close) {
  if (item === null || typeof item !== 'object') return null
  if (item.separator) return h('div', { class: 'menu__sep', role: 'separator' })
  if (item.heading) return h('p', { class: 'menu__heading' }, words(item.heading))
  if (item.note) return h('p', { class: 'menu__note' }, words(item.note))
  if (typeof item.run !== 'function') return null
  const checkable = item.checked === true || item.checked === false
  const label = words(item.label)
  const tick = checkable
    ? h('span', { class: 'menu__tick', 'aria-hidden': 'true' }, glyph('check'))
    : null
  const button = rich
    ? h(
        'button',
        { type: 'button', role: 'menuitem', class: 'menu__item menu__item--rich' },
        h('span', { class: 'menu__tile', 'aria-hidden': 'true' }, glyph(item.icon)),
        h(
          'span',
          { class: 'menu__text' },
          h('span', { class: 'menu__label' }, label),
          h('span', { class: 'menu__description' }, words(item.description))
        )
      )
    : h(
        'button',
        {
          type: 'button',
          role: checkable ? (item.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem',
          class: [
            'menu__item',
            item.danger && 'menu__item--danger',
            item.on && 'menu__item--on',
            typeof item.className === 'string' && item.className
          ]
            .filter(Boolean)
            .join(' '),
          'aria-current': item.on ? 'true' : null,
          'aria-disabled': item.disabled ? 'true' : null,
          title: item.disabled ? words(item.disabled) : null,
          'aria-checked': checkable ? String(item.checked) : null,
          'aria-haspopup': item.haspopup ? 'menu' : null,
          'aria-label': item.ariaLabel ? words(item.ariaLabel) : null
        },
        item.icon ? null : tick,
        item.icon
          ? h(
              'span',
              { class: 'menu__lead' },
              h('span', { class: 'menu__icon', 'aria-hidden': 'true' }, glyph(item.icon)),
              h('span', { class: 'menu__label' }, label)
            )
          : h('span', { class: 'menu__label' }, label),
        item.hint ? h('span', { class: 'menu__hint mono' }, words(item.hint)) : null,
        item.icon ? tick : null
      )
  button.addEventListener('click', (event) => {
    attempt(() => event.stopPropagation(), null)
    if (item.disabled) return
    let keep = false
    try {
      const result = item.run(button)
      keep = result === false
      if (result && typeof result.then === 'function') result.then(undefined, report)
    } catch (err) {
      report(err)
    }
    if (!keep) close()
  })
  return button
}

function drawMenu(menu, anchor, items, { x, endX, y, align, rich, above }) {
  let skipped = 0
  let drawn = 0
  for (const item of listOf(items)) {
    const row = attempt(() => drawItem(item, rich, closeMenu), null)
    if (row) {
      menu.append(row)
      drawn++
    } else skipped++
  }
  if (skipped && !drawn) menu.append(brokenItem('div', 'menu__item'))
  document.body.append(menu)

  const box = attempt(() => anchor.getBoundingClientRect(), null) || {
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    width: 0
  }
  const left0 = numberOf(box.left)
  const right0 = numberOf(box.right)
  const top0 = numberOf(box.top)
  const bottom0 = numberOf(box.bottom)
  const width0 = numberOf(box.width)
  const atRight = (align === 'end') !== rtl
  const menuWidth = numberOf(menu.offsetWidth)
  const menuHeight = numberOf(menu.offsetHeight)
  const at = x === undefined || x === null ? undefined : numberOf(x, undefined)
  const endAt = endX === undefined || endX === null ? undefined : numberOf(endX, undefined)
  const downTo = y === undefined || y === null ? undefined : numberOf(y, undefined)
  let left = at ?? (endAt !== undefined ? endAt - menuWidth : atRight ? right0 - menuWidth : left0)
  const top = downTo ?? (above ? top0 - menuHeight - 10 : bottom0 + 6)
  if (above && at === undefined && endAt === undefined) {
    left = left0 + width0 / 2 - menuWidth / 2
  }
  menu.style.left = Math.max(8, Math.min(left, numberOf(window.innerWidth) - menuWidth - 8)) + 'px'
  menu.style.top = Math.max(8, Math.min(top, numberOf(window.innerHeight) - menuHeight - 8)) + 'px'

  const refocus = () => attempt(() => anchor.focus(), null)
  const onKey = (event) => {
    try {
      if (event.key === 'Escape') {
        attempt(() => event.stopPropagation(), null)
        closeMenu()
        refocus()
      }
      if (event.key === 'Tab') {
        closeMenu()
        refocus()
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const buttons = [...menu.querySelectorAll('.menu__item')]
        if (buttons.length === 0) return
        const index = buttons.indexOf(document.activeElement)
        const next = event.key === 'ArrowDown' ? index + 1 : index - 1
        buttons[(next + buttons.length) % buttons.length].focus()
      }
    } catch (err) {
      report(err)
      if (event?.key === 'Escape' || event?.key === 'Tab') closeMenu()
    }
  }
  const onClick = safely((event) => {
    if (!menu.contains(event.target)) closeMenu()
  })
  window.addEventListener('keydown', onKey, true)
  let closed = false
  setTimeout(
    safely(() => {
      if (!closed) document.addEventListener('click', onClick)
    }),
    0
  )
  openMenu = {
    menu,
    close() {
      closed = true
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('click', onClick)
      menu.remove()
    }
  }
  attempt(() => menu.querySelector('.menu__item')?.focus(), null)
}

export function closeMenu() {
  if (!openMenu) return
  const open = openMenu
  openMenu = null
  try {
    open.close()
  } catch (err) {
    report(err)
    attempt(() => open.menu.remove(), null)
  }
}
