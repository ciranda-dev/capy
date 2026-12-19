import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { avatar } from '../../ui/avatar.js'
import { capyArt } from '../onboarding/art.js'

export function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

export function append(parent, ...children) {
  parent.append(
    ...children.filter((child) => child !== null && child !== undefined && child !== false)
  )
  return parent
}

export function hero({ eyebrow, title, badge, lede, meta = [], actions = [], lead = null }) {
  const head = el('header', 'set-hero')
  const copy = el('div', 'set-hero__copy')
  const titleRow = el('div', 'set-hero__title-row')
  const heading = el('h1', 'set-hero__title')
  if (typeof title === 'string') heading.textContent = title
  else heading.append(...title)
  append(titleRow, heading, badge)
  append(
    copy,
    el('p', 'set-hero__eyebrow', t('Settings · {section}', { section: eyebrow })),
    titleRow
  )
  if (lede !== undefined) copy.append(el('p', 'set-hero__lede', lede))
  const metaRow = el('div', 'set-hero__meta')
  append(metaRow, ...meta)
  copy.append(metaRow)
  append(head, lead, copy)
  if (actions.length) append(head, append(el('div', 'actions set-hero__actions'), ...actions))
  return { head, heading, metaRow, copy }
}

const CHIP_TONES = { accent: 'accent', ok: 'ok', warm: 'warn', warn: 'warn', danger: 'danger' }

export function pill(text, tone = '', { mono = false } = {}) {
  const chip = CHIP_TONES[tone]
  const element = el(
    'span',
    'chip' + (chip ? ' chip--' + chip : '') + (mono ? ' chip--mono' : ''),
    text
  )
  return element
}

export function soonPill() {
  const element = pill(t('Soon'), 'soon')
  element.setAttribute('aria-label', t('coming soon'))
  return element
}

export function panel({ title, description, tone, aside } = {}, ...body) {
  const element = el('section', 'set-card' + (tone ? ' set-card--' + tone : ''))
  if (title || description || aside) {
    const header = el('div', 'set-card__header')
    const copy = el('div', 'set-card__copy')
    if (title) copy.append(el('h2', 'set-card__title', title))
    if (description) copy.append(el('p', 'set-card__desc', description))
    append(header, copy, aside)
    element.append(header)
  }
  append(element, append(el('div', 'set-card__body'), ...body))
  return element
}

export function rows(...items) {
  return append(el('div', 'set-rows'), ...items)
}

export function tile(name, tone = 0, className = 'set-tile') {
  const element = el('span', className)
  element.dataset.tone = String(tone)
  element.setAttribute('aria-hidden', 'true')
  element.append(icon(name))
  return element
}

export function row({
  icon: iconName,
  tone,
  title,
  description,
  badges = [],
  actions = [],
  ok = false
}) {
  const element = el('div', 'set-item')
  if (iconName) element.append(tile(iconName, tone))
  const info = el('div', 'set-item__info')
  const name = el('div', 'set-item__name')
  append(name, el('span', '', title), ...badges)
  info.append(name)
  if (description) {
    info.append(el('div', ok ? 'set-item__sub set-item__sub--ok' : 'set-item__sub', description))
  }
  element.append(info)
  if (actions.length) element.append(append(el('div', 'actions set-item__actions'), ...actions))
  return element
}

export function capyTip(text) {
  const element = el('div', 'set-tip')
  const art = el('span', 'set-tip__capy')
  art.innerHTML = capyArt()
  element.append(art, el('p', 'set-tip__say', text))
  return element
}

export function inkedAvatar({ key, photo, name, look = 0, size, online, zoom, who }) {
  const element = avatar({ key, photo, name, look, size, online, zoom, who })
  element.dataset.look = String(look)
  return element
}

export function settingSwitch(key, label, { onBeforeChange, fallback = false } = {}) {
  const value = () => Boolean(settings.get(key) ?? fallback)
  const button = el('button', 'switch')
  button.type = 'button'
  button.setAttribute('role', 'switch')
  button.setAttribute('aria-label', label)
  const sync = () => {
    if (button.disabled) return
    button.setAttribute('aria-checked', String(value()))
  }
  sync()
  settings.onChange(key, sync)
  button.addEventListener('click', async () => {
    if (button.disabled) return
    const next = !value()
    if (onBeforeChange && (await onBeforeChange(next, button)) === false) return
    settings.set(key, next)
  })
  return button
}

export function switchRow({ key, title, onBeforeChange, fallback, ...rest }) {
  return row({
    title,
    ...rest,
    actions: [settingSwitch(key, title, { onBeforeChange, fallback })]
  })
}

export function button(text, className = 'btn') {
  const element = el('button', className)
  element.type = 'button'
  if (text) element.textContent = text
  return element
}

export { copyButton } from '../../copy.js'

export function keys(...names) {
  const element = el('span', 'set-keys')
  for (const name of names) element.append(el('kbd', 'set-key', name))
  return element
}

export function backupCheckedAt(key) {
  return (settings.get('backupChecked') || {})[key] || null
}

export function markBackupChecked(key) {
  settings.set('backupChecked', { ...(settings.get('backupChecked') || {}), [key]: Date.now() })
}

export function ago(time) {
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000))
  const units = [
    [31536000, () => t('1 year ago'), (count) => t('{count} years ago', { count })],
    [2592000, () => t('1 month ago'), (count) => t('{count} months ago', { count })],
    [86400, () => t('1 day ago'), (count) => t('{count} days ago', { count })],
    [3600, () => t('1 hour ago'), (count) => t('{count} hours ago', { count })],
    [60, () => t('1 minute ago'), (count) => t('{count} minutes ago', { count })]
  ]
  for (const [size, one, many] of units) {
    const count = Math.floor(seconds / size)
    if (count >= 1) return count === 1 ? one() : many(count)
  }
  return t('just now')
}
