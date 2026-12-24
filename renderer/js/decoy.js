export const WORDS = [
  '.bubble__text',
  '.room-start',
  '.drop__title',
  '.quote__name',
  '.quote__text',
  '.group__name',
  '.pinned__text',
  '.pinned__author',
  '.reply-bar__text',
  '.link-card__title',
  '.link-card__desc',
  '.link-card__site',
  '.file-card__text',
  '.room-row__name',
  '.room-row__preview',
  '.side-group--org .side-group__name',
  '.side-group--org .side-group__empty',
  '.org-tag:not(.org-tag--personal) .org-tag__name',
  '.org-item .set-item__name > span',
  '.org-item .btn--danger',
  '.adm-side__out .adm-strip__text strong',
  '.chat-header__name',
  '.call-msg__text',
  '.call-live__text',
  '.call-caption__speech',
  '.call-caption__said',
  '.call-card__title',
  '.call-card__meta',
  '.voice__text',
  '.ask-hit__text',
  '.ask-source__quote',
  '.ask-answer__text',
  '.task__title',
  '.decision__text',
  '.decisions__group-title',
  '.notes-mark__text',
  '.notes-slide__text',
  '.task__owner',
  '.ins-series__title',
  '.ins-person__name',
  '.ins-meeting__title',
  '.ins-meeting__who',
  '.ins-you__title',
  '.meeting-chip__title',
  '.meeting-card__title',
  '.meeting-card__by > span',
  '.sched-detail__title',
  '.sched-detail__room',
  '.sched-detail__description',
  '.sched-detail__item-title',
  '.sched-detail__item-notes',
  '.upcoming-hero__title',
  '.upcoming-hero__room',
  '.upcoming-hero__item',
  '.upcoming-row__name',
  '.upcoming-row__room',
  '.reminder__title',
  '.reminder__where',
  '.notes__name',
  '.notes-minutes__summary',
  '.notes-topic__title',
  '.notes-topic__text',
  '.notes-agenda__title',
  '.notes-agenda__summary',
  '.notes-item__text',
  '.notes-action__task',
  '.notes-action__owner',
  '.notes-turn__name',
  '.notes-turn__text',
  '.checkin-card__name',
  '.checkin-card__text',
  '.checkin-card__point',
  '.checkin-foot__names',
  '.round-speaker__name',
  '.round-speaker__sub',
  '.round-blocker__text',
  '.recap-card__title',
  '.recap-card__who',
  '.recap-card__text',
  '.recap-card__owner',
  '.recap-missed__text',
  '.last-time__row',
  '.last-time__task-title',
  '.last-time__owner',
  '.agenda-left__item',
  '.agenda-now__warn-text',
  '.notes-line__name',
  '.notes-people__name',
  '.prepare__title',
  '.prepare__sub',
  '.prepare__text',
  '.prepare__strong',
  '.prepare__line',
  '.prepare__meta',
  '.prepare__who',
  '.checkin-draft__point',
  '.checkin-week__text',
  '.checkin-week__name',
  '.checkin-week__row',
  '.call-ask__question',
  '.call-ask__text',
  '.call-ask__line',
  '.poll-card__q',
  '.poll-result__q',
  '.poll-opt__label',
  '.poll-card__by-text',
  '.poll-ref__text',
  '.poll-stats__extremes',
  '.breakout-group__people',
  '.breakout-bar__line-who',
  '.breakout-bar__line-text',
  '.member__name',
  '.mention-list__name',
  '.side__me-name',
  '.call__name-text',
  '.call-ins__name',
  '.call-hands__name',
  '.call-msg__who',
  '.call-live__who',
  '.call-caption__who',
  '.lobby__who',
  '.ring__title > strong',
  '.ring__sub',
  '.huddle__names',
  '.reply-bar__name',
  '.who__name',
  '.decision__name',
  '.notes-person__name',
  '.call-float__who',
  '.ask-hit__who:not(.ask-hit__who--field)',
  '.trust-person__who',
  '.trust-person__status',
  '.trust-person__also',
  '.member__tag',
  '.mention-list__tag',
  '.call__meta',
  '.side__me-meta',
  '.profile-hero__name',
  '.profile-hero__tag',
  '.profile-key-pill',
  '.profile-key',
  '.profile-status__text:not(.profile-status__text--empty)',
  '.profile-hero .set-hero__lede:not(.profile-hero__status--empty)',
  '.pop__name',
  '.pop__room .pop__label',
  '.conn-card__name',
  '.report__title',
  '.report__note',
  '.report__quote',
  '.report-abuse__title',
  '.report-abuse__who',
  '.report-abuse__text',
  '.report-abuse__read',
  '.trust-person__row--report .trust-person__title'
].join(', ')

const LETTERS = [
  '.room-row .avatar',
  '.rail-room .avatar',
  '.side-group__mark:not(.side-group__mark--personal)',
  '.rail-group__mark',
  '.org-tag:not(.org-tag--personal) .org-tag__mark',
  '.chat-header__avatar .avatar',
  '.group > .avatar',
  '.member .avatar',
  '.mention-list__item .avatar',
  '.side__me .avatar',
  '.call__tile .avatar',
  '.call-ins__row .avatar',
  '.call-hands__row .avatar',
  '.call-msg__head .avatar',
  '.lobby__faces .avatar',
  '.ring__face .avatar',
  '.huddle__faces .avatar',
  '.who__person .avatar',
  '.decision__by .avatar',
  '.notes-person__head .avatar',
  '.trust-person__head .avatar',
  '.report__head .avatar',
  '.profile-hero__avatar .avatar',
  '.pop__me .avatar',
  '.pop__room .avatar',
  '.conn-card__face .avatar'
].join(', ')

const MARK = 'data-privacy-words'
const POOL = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const KEEP = /[\s.,;:!?'"()[\]{}\-–—_/\\…·•|]/

const real = new WeakMap()
const letters = new WeakMap()
const fonts = new Map()
const salt = String(Math.random())
let canvas = null

export function seeded(key) {
  let hash = 2166136261
  for (let at = 0; at < key.length; at++) {
    hash ^= key.charCodeAt(at)
    hash = Math.imul(hash, 16777619)
  }
  let state = hash >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

export function scramble(text, widthOf, pool = [...POOL], random = Math.random) {
  const widths = pool.map((char) => [char, widthOf(char)]).sort((a, b) => a[1] - b[1])
  let out = ''
  for (const char of text) {
    if (KEEP.test(char)) {
      out += char
      continue
    }
    let left = widthOf(char)
    while (left >= widths[0][1] - 0.6) {
      const fits = widths.filter(([other, width]) => width <= left + 0.4 && other !== char)
      if (fits.length === 0) break
      const best = fits[fits.length - 1][1]
      const near = fits.filter(([, width]) => width >= best - 0.5)
      const [pick, width] = near[Math.floor(random() * near.length)]
      if (width <= 0) break
      out += pick
      left -= width
    }
  }
  return out
}

function fontOf(element) {
  const style = window.getComputedStyle(element)
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
}

function widthIn(font) {
  canvas ||= document.createElement('canvas').getContext('2d')
  canvas.font = font
  let known = fonts.get(font)
  if (!known) fonts.set(font, (known = new Map()))
  return (char) => {
    if (!known.has(char)) known.set(char, canvas.measureText(char).width)
    return known.get(char)
  }
}

function isIcon(node) {
  return node.localName === 'svg' && node.classList?.contains('icon') === true
}

function decoyOf(node, host, attempt) {
  if (node.nodeType === 3) {
    const font = fontOf(host)
    const random = seeded(`${salt}|${font}|${attempt}|${node.data}`)
    return document.createTextNode(scramble(node.data, widthIn(font), [...POOL], random))
  }
  if (node.nodeType !== 1) return document.createTextNode('')
  if (isIcon(node)) {
    const icon = node.cloneNode(true)
    icon.setAttribute('aria-hidden', 'true')
    return icon
  }
  const copy = document.createElement('span')
  const style = window.getComputedStyle(node)
  if (node.textContent.trim() === '') {
    const box = node.getBoundingClientRect()
    copy.style.cssText = `display:inline-block;width:${box.width}px;height:${box.height}px;vertical-align:${style.verticalAlign}`
    return copy
  }
  copy.setAttribute('class', node.getAttribute('class') || '')
  for (const kid of node.childNodes) copy.append(decoyOf(kid, node, attempt))
  return copy
}

function isDecoy(node) {
  return node.nodeType === 1 && node.classList.contains('privacy-decoy')
}

export function ours(node) {
  return isDecoy(node)
}

function decoyFor(element, kids, attempt = 0) {
  const decoy = document.createElement('span')
  decoy.className = 'privacy-decoy'
  decoy.setAttribute('aria-hidden', 'true')
  for (const kid of kids) decoy.append(decoyOf(kid, element, attempt))
  return decoy
}

function swap(element) {
  const kids = [...element.childNodes].filter((kid) => !isDecoy(kid))
  real.set(element, kids)
  element.setAttribute(MARK, '')
  element.replaceChildren(decoyFor(element, kids))
}

function room(element) {
  const box = element.getBoundingClientRect()
  return { width: box.width, height: box.height, lines: element.getClientRects().length }
}

const TRIES = 4

function fit(elements, before) {
  let open = elements.map((_, at) => at)
  for (let attempt = 1; open.length > 0 && attempt <= TRIES; attempt++) {
    const again = []
    for (const at of open) {
      const element = elements[at]
      const now = room(element)
      const was = before[at]
      if (now.lines !== was.lines || Math.abs(now.height - was.height) > 1) {
        again.push(at)
        continue
      }
      const decoy = element.firstElementChild
      if (was.lines === 1 && decoy && Math.abs(now.width - was.width) > 0.01) {
        const chars = Math.max(1, decoy.textContent.length)
        decoy.style.letterSpacing = `${(was.width - now.width) / chars}px`
      }
    }
    if (attempt === TRIES) break
    for (const at of again) {
      const element = elements[at]
      element.replaceChildren(decoyFor(element, real.get(element), attempt))
    }
    open = again
  }
}

function hideLetter(avatar) {
  if (avatar.hasAttribute(MARK)) return
  const host = avatar
  for (const kid of avatar.childNodes) {
    if (kid.nodeType !== 3 || kid.data.trim() === '') continue
    letters.set(kid, kid.data)
    const font = fontOf(host)
    const random = seeded(`${salt}|${font}|${kid.data}`)
    kid.data = scramble(kid.data, widthIn(font), [...POOL], random)
  }
  avatar.setAttribute(MARK, '')
}

export function hide(node) {
  if (node.nodeType !== 1) return
  const found = [...node.querySelectorAll(`${WORDS}, ${LETTERS}`)]
  if (node.matches(`${WORDS}, ${LETTERS}`)) found.unshift(node)
  const words = []
  for (const element of found) {
    if (!element.isConnected || element.hasAttribute(MARK)) continue
    if (element.closest('.privacy-decoy')) continue
    if (element.closest('.is-revealed')) continue
    if (element.matches(LETTERS)) hideLetter(element)
    else if (element.matches(WORDS)) words.push(element)
  }
  const before = words.map(room)
  const hiding = []
  const was = []
  words.forEach((element, at) => {
    if (!element.isConnected) return
    swap(element)
    hiding.push(element)
    was.push(before[at])
  })
  fit(hiding, was)
}

export function rewrite(element) {
  if (!real.has(element)) return
  const written = [...element.childNodes].filter((kid) => !isDecoy(kid))
  if (written.length === 0) return
  for (const kid of element.childNodes) if (isDecoy(kid)) kid.remove()
  if (!element.matches(WORDS)) {
    real.delete(element)
    element.removeAttribute(MARK)
    return
  }
  const before = room(element)
  swap(element)
  fit([element], [before])
}

export function hidden(element) {
  return element.hasAttribute?.(MARK) === true
}

export function show(node) {
  if (node.nodeType !== 1) return
  const found = [...node.querySelectorAll(`[${MARK}]`)]
  if (node.hasAttribute(MARK)) found.unshift(node)
  for (const element of found) {
    const kids = real.get(element)
    if (kids) {
      real.delete(element)
      element.replaceChildren(...kids)
    } else {
      for (const kid of element.childNodes) {
        if (letters.has(kid)) kid.data = letters.get(kid)
      }
    }
    element.removeAttribute(MARK)
  }
}
