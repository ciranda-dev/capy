import * as settings from '../../settings.js'
import { icon } from '../../ui/icons.js'
import { canDraw, warm } from '../../ui/emoji-support.js'
import { CATEGORIES, searchEmoji, nameOf, toneOf } from '../../data/emoji.js'
import { CAPY, searchCapy, capyToken } from '../../data/capy.js'
import { t, lang, arrowStep, liveWords } from '../../i18n.js'
import { h } from './dom.js'
import { capyElement, capyName } from './capy.js'
import { mountGifs, bindGifs, renderGifs, leaveGifs, sendFirst as sendFirstGif } from './gifs.js'
import { loadStickers, stickerPacks, searchStickers } from './stickers.js'

const TABS = ['Emoji', 'Capy', 'GIFs', 'Stickers']
const PLACEHOLDER = liveWords(() => ({
  Emoji: t('Search emoji'),
  Capy: t('Search Capy'),
  GIFs: t('Search your recent GIFs'),
  Stickers: t('Search stickers')
}))
const RECENT_MAX = 16
const SHELF_ICONS = ['😀', '👋', '🐵', '🍇', '🎃', '🌍', '👓', '🏧', '🏁', '🔥']
const CELLS = '.emoji, .capy, .sticker'
const TONES = ['👋', '👋🏻', '👋🏼', '👋🏽', '👋🏾', '👋🏿']
const TONE_NAMES = liveWords(() => [
  t('Default skin tone'),
  t('Light skin tone'),
  t('Medium-light skin tone'),
  t('Medium skin tone'),
  t('Medium-dark skin tone'),
  t('Dark skin tone')
])

let ui = null
let tab = 'Emoji'
let stickerPack = null
let stickerToken = 0
const packButtons = new Map()
let onPick = null
let onSticker = null
let onClose = null

let warmed = false
let gifsOn = true

export function setGifs(on) {
  gifsOn = !!on
  if (!ui) return
  ui.buttons.GIFs.hidden = !gifsOn
  if (!gifsOn && tab === 'GIFs') show('Emoji')
}

export function bindPicker(callbacks) {
  onPick = callbacks.pick
  onSticker = callbacks.sticker
  onClose = callbacks.close
  bindGifs(callbacks)
}

export function mountPicker(element, callbacks) {
  if (!warmed) {
    warmed = true
    warm(CATEGORIES.flatMap((category) => category.emoji.map((item) => item.char)))
  }
  onPick = callbacks.pick
  onSticker = callbacks.sticker
  onClose = callbacks.close
  stickerPack = null
  stickerToken++
  packButtons.clear()
  const tabs = h('div', { class: 'picker__tabs', role: 'tablist', 'aria-label': t('Picker') })
  const buttons = {}
  for (const name of TABS) {
    buttons[name] = h(
      'button',
      {
        type: 'button',
        class: 'picker__tab picker__tab--' + name.toLowerCase(),
        role: 'tab',
        'aria-selected': 'false',
        hidden: name === 'GIFs' && !gifsOn
      },
      t(name)
    )
    buttons[name].addEventListener('click', () => show(name))
    tabs.append(buttons[name])
  }
  const search = h('input', {
    class: 'input__control picker__search-input',
    type: 'search',
    'aria-label': t('Search'),
    autocomplete: 'off',
    spellcheck: 'false'
  })
  const tones = h('div', {
    class: 'picker__tones',
    role: 'group',
    'aria-label': t('Skin tone')
  })
  const tbuttons = TONES.map((swatch, index) => {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'picker__tone',
        'aria-label': TONE_NAMES[index],
        title: TONE_NAMES[index],
        'aria-pressed': 'false'
      },
      swatch
    )
    button.addEventListener('click', () => {
      settings.set('emojiTone', index)
      paintTone()
      if (tab === 'Emoji') renderEmoji()
    })
    tones.append(button)
    return button
  })
  const cats = h('div', {
    class: 'picker__cats',
    role: 'group',
    'aria-label': t('Emoji groups')
  })
  CATEGORIES.forEach((category, index) => {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'picker__cat',
        'aria-label': category.name,
        title: category.name
      },
      SHELF_ICONS[index] || category.emoji[0]?.char || ''
    )
    button.addEventListener('click', () => {
      const heading = ui.body.querySelector(`[data-shelf="${index}"]`)
      if (!heading) return
      const box = ui.body.getBoundingClientRect()
      ui.body.scrollTop += heading.getBoundingClientRect().top - box.top - 8
    })
    cats.append(button)
  })
  const packs = h('div', {
    class: 'picker__packs',
    role: 'tablist',
    'aria-label': t('Sticker packs'),
    hidden: true
  })
  const body = h('div', { class: 'picker__body', role: 'tabpanel' })
  element.replaceChildren(
    tabs,
    h('label', { class: 'input input--search picker__search' }, searchGlass(), search),
    tones,
    cats,
    packs,
    body
  )
  element.setAttribute('role', 'dialog')
  element.setAttribute('aria-label', t('Emoji, GIFs and stickers'))
  ui = { element, buttons, search, tones, tbuttons, cats, packs, body }
  paintTone()
  mountGifs(element, { room: callbacks.room, close: callbacks.close })

  search.addEventListener('input', () => {
    if (tab === 'Emoji') renderEmoji()
    if (tab === 'Capy') renderCapy()
    if (tab === 'GIFs') renderGifs(ui.body, search.value)
    if (tab === 'Stickers') renderStickers()
  })
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (tab === 'Emoji') ui.body.querySelector('.emoji')?.click()
      else if (tab === 'Capy') ui.body.querySelector('.capy')?.click()
      else if (tab === 'GIFs') sendFirstGif()
      else if (tab === 'Stickers') ui.body.querySelector('.sticker')?.click()
    }
  })
  body.addEventListener('focusin', (event) => rove(event.target.closest?.(CELLS)))
  body.addEventListener('keydown', (event) => {
    const cell = event.target.closest?.(CELLS)
    if (!cell || event.altKey || event.ctrlKey || event.metaKey) return
    const to = neighbour(cell, event.key)
    if (to === undefined) return
    event.preventDefault()
    if (to) to.focus()
    else search.focus()
  })
  search.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      ui.body.querySelector(CELLS)?.focus()
    }
  })
  tabs.addEventListener('keydown', (event) => {
    const step = arrowStep(event.key)
    if (!step) return
    const names = Object.keys(buttons).filter(
      (name) => !buttons[name].hidden && buttons[name].getClientRects().length > 0
    )
    const next = names[(names.indexOf(tab) + step + names.length) % names.length]
    event.preventDefault()
    show(next)
    buttons[next].focus()
  })
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
  })
}

export function show(name) {
  if (name === 'GIFs' && !gifsOn) name = 'Emoji'
  tab = name
  ui.element.dataset.tab = name
  for (const [key, button] of Object.entries(ui.buttons)) {
    button.setAttribute('aria-selected', String(key === name))
    button.tabIndex = key === name ? 0 : -1
  }
  ui.search.value = ''
  ui.search.placeholder = PLACEHOLDER[name]
  ui.tones.hidden = name !== 'Emoji'
  ui.cats.hidden = name !== 'Emoji'
  ui.packs.hidden = name !== 'Stickers'
  if (name !== 'GIFs') leaveGifs()
  if (name === 'Emoji') renderEmoji()
  if (name === 'Capy') renderCapy()
  if (name === 'GIFs') renderGifs(ui.body)
  if (name === 'Stickers') renderStickers()
  ui.body.scrollTop = 0
}

function tone() {
  return Number(settings.get('emojiTone')) || 0
}

function paintTone() {
  const current = tone()
  ui.tbuttons.forEach((button, index) => {
    button.setAttribute('aria-pressed', String(index === current))
  })
}

export function focusSearch() {
  ui.search.focus()
}

function emojiButton(char) {
  const toned = toneOf(char, tone())
  const shown = canDraw(toned) ? toned : char
  const button = h(
    'button',
    { type: 'button', class: 'emoji', 'aria-label': nameOf(char), title: nameOf(char) },
    shown
  )
  button.addEventListener('click', () => {
    remember(char)
    onPick(shown)
  })
  return button
}

function remember(char) {
  const recent = (settings.get('recentEmoji') || []).filter((item) => item !== char)
  recent.unshift(char)
  settings.set('recentEmoji', recent.slice(0, RECENT_MAX))
}

function section(title, chars, shelf = null) {
  return [
    h(
      'h3',
      { class: 'picker__heading', ...(shelf === null ? {} : { 'data-shelf': String(shelf) }) },
      title.toLocaleUpperCase(lang)
    ),
    h('div', { class: 'picker__grid' }, ...chars.filter(canDraw).map(emojiButton))
  ]
}

function renderEmoji() {
  const query = ui.search.value.trim()
  if (query) {
    const found = searchEmoji(query)
    ui.body.replaceChildren(
      ...(found.length
        ? section(
            t('Results'),
            found.map((item) => item.char)
          )
        : [h('p', { class: 'picker__none' }, t('No emoji for “{query}”.', { query }))])
    )
    ui.cats.hidden = true
    rove()
    return
  }
  ui.cats.hidden = false
  const recent = settings.get('recentEmoji') || []
  ui.body.replaceChildren(
    ...(recent.length ? section(t('Recent'), recent.slice(0, 8)) : []),
    ...CATEGORIES.flatMap((category, index) =>
      section(
        category.name,
        category.emoji.map((item) => item.char),
        index
      )
    )
  )
  rove()
}

function renderCapy() {
  const query = ui.search.value.trim()
  const found = query ? searchCapy(query) : CAPY
  if (found.length === 0) {
    ui.body.replaceChildren(
      h('p', { class: 'picker__none' }, t('No Capy for “{query}”.', { query }))
    )
    return
  }
  const grid = h('div', { class: 'picker__capy' })
  for (const item of found) {
    const name = capyName(item.id)
    const button = h(
      'button',
      {
        type: 'button',
        class: 'capy',
        'aria-label': t('Send the {name} Capy', { name }),
        title: t('Send')
      },
      capyElement(item.id),
      h('span', { class: 'capy__label' }, name)
    )
    button.addEventListener('click', () => onPick(capyToken(item.id) + ' '))
    grid.append(button)
  }
  ui.body.replaceChildren(
    h('h3', { class: 'picker__heading' }, t('Capy').toLocaleUpperCase(lang)),
    grid
  )
  rove()
}

function paintPacks() {
  for (const [name, button] of packButtons) {
    button.setAttribute('aria-selected', String(name === stickerPack))
  }
}

function makePackTabs() {
  if (packButtons.size > 0) return
  const packs = stickerPacks()
  stickerPack = packs[0]?.name || null
  for (const pack of packs) {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'picker__pack',
        role: 'tab',
        'aria-selected': 'false'
      },
      t(pack.name)
    )
    button.addEventListener('click', () => {
      stickerPack = pack.name
      paintPacks()
      renderStickers()
    })
    packButtons.set(pack.name, button)
    ui.packs.append(button)
  }
  paintPacks()
}

async function renderStickers() {
  const token = ++stickerToken
  await loadStickers()
  if (token !== stickerToken || tab !== 'Stickers') return
  makePackTabs()
  const query = ui.search.value.trim()
  const found = query
    ? searchStickers(query)
    : stickerPacks().find((pack) => pack.name === stickerPack)?.stickers || []
  if (found.length === 0) {
    ui.body.replaceChildren(
      h('p', { class: 'picker__none' }, t('No stickers for “{query}”.', { query }))
    )
    return
  }
  const grid = h('div', { class: 'picker__stickers' })
  for (const sticker of found) {
    const art = document.createElement('template')
    art.innerHTML = sticker.svg
    const button = h(
      'button',
      {
        type: 'button',
        class: 'sticker',
        'aria-label': t('Send the {name} sticker', { name: t(sticker.label) }),
        title: t('Send')
      },
      art.content.firstElementChild,
      h('span', { class: 'sticker__label' }, t(sticker.label))
    )
    button.addEventListener('click', () => onSticker(sticker))
    grid.append(button)
  }
  ui.body.replaceChildren(
    h(
      'h3',
      { class: 'picker__heading' },
      (query ? t('Results') : t(stickerPack)).toLocaleUpperCase(lang)
    ),
    grid
  )
  rove()
}

function rove(active = null) {
  const cells = [...ui.body.querySelectorAll(CELLS)]
  cells.forEach((cell, index) => {
    cell.tabIndex = (active ? cell === active : index === 0) ? 0 : -1
  })
}

function neighbour(cell, key) {
  const cells = [...ui.body.querySelectorAll(CELLS)]
  const at = cells.indexOf(cell)
  const along = arrowStep(key)
  if (along === 1) return cells[at + 1] || cell
  if (along === -1) return at === 0 ? null : cells[at - 1]
  if (key === 'Home') return cells[0]
  if (key === 'End') return cells[cells.length - 1]
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return undefined
  const down = key === 'ArrowDown'
  const box = cell.getBoundingClientRect()
  const centre = box.left + box.width / 2
  let row = null
  let best = null
  for (let i = at + (down ? 1 : -1); i >= 0 && i < cells.length; i += down ? 1 : -1) {
    const other = cells[i].getBoundingClientRect()
    if (Math.abs(other.top - box.top) < 4) continue
    if (row === null) row = other.top
    else if (Math.abs(other.top - row) > 4) break
    const away = Math.abs(other.left + other.width / 2 - centre)
    if (!best || away < best.away) best = { cell: cells[i], away }
  }
  if (best) return best.cell
  return down ? cell : null
}

function searchGlass() {
  const glass = icon('search')
  glass.classList.add('input__icon')
  return glass
}
