import * as settings from './settings.js'
import * as status from './status.js'
import * as decoy from './decoy.js'
import * as sight from './sight.js'
import { t } from './i18n.js'
import { toast } from './ui/toast.js'
import { closeViewer } from './ui/viewer.js'

const ROOT = document.documentElement

const ITEM = [
  '.bubble',
  '.files-cell',
  '.group__name',
  '.group > .avatar',
  '.call-msg',
  '.call-card',
  '.recap-card__box',
  '.follow-up__text',
  '.last-time',
  '.agenda-left',
  '.call-live__line',
  '.call-caption',
  '.room-row',
  '.rail-room',
  '.side-group__head',
  '.side-group__empty',
  '.rail-group',
  '.org-item',
  '.profile-keycard',
  '.profile-status',
  '.adm-side__out',
  '.trust-qr__room .org-tag',
  '.chat-header__avatar',
  '.chat-header__title',
  '.pinned',
  '.huddle__faces',
  '.huddle__names',
  '.reply-bar',
  '.ask-hit',
  '.ask-source',
  '.ask-answer',
  '.task',
  '.meeting-chip',
  '.meeting-card__box',
  '.upcoming-hero',
  '.upcoming-row',
  '.sched-detail',
  '.reminder__text',
  '.notes__title',
  '.notes-minutes__summary',
  '.notes-slide',
  '.notes-mark--slide',
  '.notes-topic',
  '.notes-agenda__item',
  '.notes-item',
  '.notes-action',
  '.notes-turn',
  '.member',
  '.call__tile',
  '.call-ins__row',
  '.call-hands__row',
  '.mention-list__item',
  '.side__me',
  '.decision__by',
  '.ring__face',
  '.ring__text',
  '.lobby__faces .avatar',
  '.lobby__who',
  '.who__person',
  '.notes-person__head',
  '.trust-person__head',
  '.profile-hero',
  '.conn-card'
].join(', ')

const LABELLED = [
  '.files-cell',
  '.bubble--sticker',
  '.bubble__sticker',
  '.call-msg__sticker',
  '.quote',
  '.pinned__show',
  '.meeting-chip__open',
  '.upcoming-row__open',
  '.sched-detail',
  ".avatar[data-zoom='button']",
  '.member--opens',
  '.call__pin',
  '.call-hands__lower',
  '.trust-modal--person',
  '.conn-card'
].join(', ')

let watching = null

const peeking = new Set()
const MOVED_MS = 300
let moved = -Infinity
let pressedAt = null
let lit = null
let sharing = false
const listeners = new Set()

export function on() {
  return settings.get('privacyScreen') === true || reason() !== null
}

export function manual() {
  return settings.get('privacyScreen') === true
}

export function reason() {
  if (settings.get('privacyAway') === true && status.current().now === 'away') return 'away'
  if (settings.get('privacyBackground') === true && sight.hidden()) return 'background'
  if (settings.get('privacyShare') === true && sharing) return 'share'
  return null
}

export function toggle() {
  const next = !on()
  settings.set('privacyScreen', next)
  const why = reason()
  if (!next && why) toast(reasonText(why))
}

function reasonText(why) {
  if (why === 'away') return t('The privacy screen stays on while you’re away.')
  if (why === 'background') {
    return t('The privacy screen stays on while Capy is in the background.')
  }
  return t('The privacy screen stays on while you share your screen.')
}

export function setSharing(next) {
  const value = !!next
  if (sharing === value) return
  sharing = value
  changed()
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function reveal(element) {
  const item = element?.closest?.(ITEM)
  if (!item || item.isConnected === false) return
  peeking.add(item)
  for (const root of scopeOf(item)) {
    root.classList.add('is-revealed')
    decoy.show(root)
  }
}

export function light(element) {
  if (!element) {
    if (lit && peeking.has(lit)) hideAgain(lit)
    lit = null
    return
  }
  for (const item of [...peeking]) {
    if (!item.contains(element)) hideAgain(item)
  }
  lit = null
  if (!on()) return
  reveal(element)
  lit = element.closest?.(ITEM) || null
}

function hideAgain(item) {
  peeking.delete(item)
  const roots = scopeOf(item)
  for (const root of roots) root.classList.remove('is-revealed')
  if (!on()) return
  for (const root of roots) decoy.hide(root)
}

function scopeOf(item) {
  if (item.matches('.profile-hero')) {
    const samples = item.parentElement?.querySelector('.profile-samples')
    return samples ? [item, samples] : [item]
  }
  const group = item.matches('.bubble') ? item.closest('.group') : null
  if (!group) return [item]
  return [
    item,
    ...group.querySelectorAll(':scope > .avatar, :scope > .group__stack > .group__name')
  ]
}

function changed() {
  const was = ROOT.classList.contains('privacy-on')
  apply()
  announce(was)
  for (const fn of listeners) fn(on())
}

function announce(was) {
  const now = on()
  const live = document.getElementById?.('privacy-live')
  if (!live || now === was) return
  live.textContent = now ? t('Privacy screen on') : t('Privacy screen off')
}

function conceal(element) {
  if (!element.matches?.(LABELLED)) return
  const label = element.getAttribute('aria-label')
  if (label !== null && label !== t('Hidden')) {
    element.setAttribute('data-privacy-label', label)
    element.setAttribute('aria-label', t('Hidden'))
  }
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy !== null) {
    element.setAttribute('data-privacy-labelledby', labelledBy)
    element.removeAttribute('aria-labelledby')
    if (label === null) element.setAttribute('aria-label', t('Hidden'))
  }
  const title = element.getAttribute('title')
  if (title !== null) {
    element.setAttribute('data-privacy-title', title)
    element.removeAttribute('title')
  }
}

function hideTree(node) {
  if (node.nodeType !== 1) return
  decoy.hide(node)
  conceal(node)
  for (const element of node.querySelectorAll(LABELLED)) conceal(element)
}

function uncover() {
  decoy.show(document.body)
  for (const element of document.querySelectorAll('[data-privacy-labelledby]')) {
    element.setAttribute('aria-labelledby', element.getAttribute('data-privacy-labelledby'))
    element.removeAttribute('data-privacy-labelledby')
    if (!element.hasAttribute('data-privacy-label')) element.removeAttribute('aria-label')
  }
  for (const element of document.querySelectorAll('[data-privacy-label]')) {
    element.setAttribute('aria-label', element.getAttribute('data-privacy-label'))
    element.removeAttribute('data-privacy-label')
  }
  for (const element of document.querySelectorAll('[data-privacy-title]')) {
    element.setAttribute('title', element.getAttribute('data-privacy-title'))
    element.removeAttribute('data-privacy-title')
  }
}

function watch(next) {
  if (typeof MutationObserver === 'undefined') return
  if (!next) {
    watching?.disconnect()
    watching = null
    return
  }
  if (watching) return
  watching = new MutationObserver((records) => {
    const written = new Set()
    for (const record of records) {
      if (record.type === 'attributes') {
        conceal(record.target)
        continue
      }
      if (record.target.closest?.('.is-revealed')) continue
      for (const node of record.addedNodes) {
        if (decoy.ours(node)) continue
        if (decoy.hidden(record.target)) written.add(record.target)
        else hideTree(node.nodeType === 3 ? record.target : node)
      }
    }
    for (const element of written) decoy.rewrite(element)
  })
  watching.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-label', 'title']
  })
}

function apply() {
  const next = on()
  ROOT.classList.toggle('privacy-on', next)
  watch(next)
  if (!next) {
    peeking.clear()
    for (const element of document.querySelectorAll('.is-revealed')) {
      element.classList.remove('is-revealed')
    }
    uncover()
    return
  }
  closeViewer({ refocus: false })
  if (document.body) hideTree(document.body)
  for (const video of document.querySelectorAll('video.clip__video, video.files-cell__video')) {
    if (!video.paused) video.pause()
  }
}

function enter(event, show = true) {
  if (!on()) return
  for (const item of peeking) {
    if (!item.contains(event.target)) hideAgain(item)
  }
  if (show) reveal(event.target)
}

function over(event) {
  enter(event, !stillSincePress(event))
}

function slide(event) {
  if (!pressedAt || stillSincePress(event)) return
  pressedAt = null
  enter(event)
}

function stillSincePress(event) {
  return !!pressedAt && event.clientX === pressedAt[0] && event.clientY === pressedAt[1]
}

function focused(event) {
  if (performance.now() - moved > MOVED_MS) return
  enter(event)
}

function leaveAll() {
  for (const item of [...peeking]) hideAgain(item)
}

function leave(event) {
  const item = event.target?.closest?.(ITEM)
  if (!item) return
  if (item.contains(event.relatedTarget)) return
  hideAgain(item)
}

function move(event) {
  moved = performance.now()
  pressedAt = event.type === 'pointerdown' ? [event.clientX, event.clientY] : null
}

document.addEventListener('keydown', move, true)
document.addEventListener('pointerdown', move, true)
document.addEventListener('pointerover', over)
document.addEventListener('pointermove', slide)
document.addEventListener('pointerout', leave)
document.addEventListener('focusin', focused)
document.addEventListener('focusout', leave)
document.documentElement.addEventListener('mouseleave', leaveAll)

settings.onChange('*', (key) => {
  if (key.startsWith('privacy')) changed()
})

status.onChange(() => changed())

document.addEventListener('visibilitychange', () => changed())
sight.onChange(() => changed())

apply()
