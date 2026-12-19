import { getMe } from '../../me.js'
import { linksIn } from '../../links.js'
import { linkElement } from '../../ui/link.js'
import { capyOf, capyTokens, nameOf as capyName, onlyCapy } from '../../data/capy.js'
import { codeParts, codeRanges, inCode, inCodeAt } from '../../code.js'
import { h, personAvatar } from './dom.js'
import { codeElement } from './codeblock.js'
import { t } from '../../i18n.js'
import { COUNT } from '../../limits.js'
import * as privacy from '../../privacy.js'

const MAX_MENTIONS = COUNT.mentionsPerMessage
const SHOWN = 6
const TYPED = /(?:^|\s)@([^\s@]{0,24})$/

export function messageText(
  message,
  className = 'bubble__text',
  { links = false, copy = false } = {}
) {
  const text = typeof message.text === 'string' ? message.text : ''
  const parts = codeParts(text)
  const code = parts.filter((part) => part.type !== 'text').map((part) => [part.start, part.end])
  const jumbo = code.length === 0 && onlyCapy(text)
  const element = h('span', {
    class: jumbo ? className + ' bubble__text--jumbo' : className
  })
  const me = getMe()?.key
  const found = links ? linksIn(text).filter((link) => !inCode(code, link.start, link.end)) : []
  const marks = [
    ...found.map((link) => ({ ...link, link: true })),
    ...mentionsOf(message, text).filter(
      (mention) =>
        !inCode(code, mention.start, mention.end) &&
        !found.some((link) => mention.start < link.end && link.start < mention.end)
    )
  ].sort((a, b) => a.start - b.start)
  const id = [message.from, message.id].join(':')
  parts.forEach((part, i) => {
    if (part.type !== 'text') {
      element.append(codeElement(part, { copy, key: id + ':' + i }))
      return
    }
    let from = part.start
    let to = part.end
    if (parts[i - 1]?.type === 'block' && text[from] === '\n') from++
    if (parts[i + 1]?.type === 'block' && to > from && text[to - 1] === '\n') to--
    let at = from
    for (const mark of marks) {
      if (mark.start < at || mark.end > to) continue
      if (mark.start > at) appendText(element, text.slice(at, mark.start))
      element.append(
        mark.link
          ? linkElement(mark.href, mark.text)
          : h(
              'span',
              { class: mark.key === me ? 'mention mention--me' : 'mention' },
              text.slice(mark.start, mark.end)
            )
      )
      at = mark.end
    }
    if (at < to) appendText(element, text.slice(at, to))
  })
  if (parts[parts.length - 1]?.type === 'block') element.classList.add('bubble__text--block')
  return element
}

function appendText(element, text) {
  let at = 0
  for (const token of capyTokens(text)) {
    if (token.at > at) element.append(text.slice(at, token.at))
    const item = capyOf(token.id)
    if (!item) {
      element.append(token.token)
    } else {
      const template = document.createElement('template')
      template.innerHTML = item.art
      element.append(
        h(
          'span',
          {
            class: 'capy-inline',
            role: 'img',
            'aria-label': capyName(token.id),
            dataset: { text: token.token }
          },
          template.content.firstElementChild
        )
      )
    }
    at = token.at + token.token.length
  }
  if (at < text.length) element.append(text.slice(at))
}

function mentionsOf(message, text) {
  if (!Array.isArray(message.mentions)) return []
  const list = []
  let after = 0
  for (const mention of message.mentions) {
    const { key, start, end } = mention || {}
    if (typeof key !== 'string' || !Number.isInteger(start) || !Number.isInteger(end)) continue
    if (start < after || end <= start + 1 || end > text.length || text[start] !== '@') continue
    list.push({ key, start, end })
    after = end
  }
  return list
}

export function createMentions(form, input, getRoom) {
  const list = h('div', {
    class: 'mention-list',
    role: 'listbox',
    'aria-label': 'People in this room',
    hidden: true
  })
  form.append(list)
  let open = null
  const picked = []
  input.setAttribute('aria-autocomplete', 'list')

  function update() {
    const caret = input.selectionStart
    const typed = caret === input.selectionEnd ? TYPED.exec(input.value.slice(0, caret)) : null
    const room = getRoom()
    if (!room || !typed || inCodeAt(input.value, caret)) {
      close()
      return
    }
    const query = typed[1].toLowerCase()
    const items = [...room.members.values()]
      .filter((member) => !member.me && !member.left)
      .filter((member) => {
        const name = (member.name || '').toLowerCase()
        return !query || name.includes(query) || member.tag.startsWith(query)
      })
      .sort((a, b) => {
        const starts = (m) => ((m.name || '').toLowerCase().startsWith(query) ? 0 : 1)
        return starts(a) - starts(b) || b.online - a.online || nameOf(a).localeCompare(nameOf(b))
      })
      .slice(0, SHOWN)
    if (items.length === 0) {
      close()
      return
    }
    const previous = open?.items[open.index]?.key
    const index = Math.max(
      0,
      items.findIndex((item) => item.key === previous)
    )
    open = { start: caret - typed[1].length - 1, items, index }
    paint()
  }

  const full = () => rangesIn(input.value.trim()).length >= MAX_MENTIONS

  function paint() {
    const { items, index } = open
    list.hidden = false
    input.setAttribute('aria-expanded', 'true')
    list.replaceChildren(
      full()
        ? h(
            'p',
            { class: 'mention-list__title mention-list__title--full' },
            t('A message mentions up to {count} people', { count: MAX_MENTIONS })
          )
        : h('p', { class: 'mention-list__title' }, 'Mention someone'),
      ...items.map((member, i) => {
        const lit = i === index
        const row = h(
          'button',
          {
            type: 'button',
            class:
              'menu__item mention-list__item' +
              (lit ? ' is-active' : '') +
              (lit && privacy.on() ? ' is-revealed' : ''),
            role: 'option',
            tabindex: '-1',
            'aria-selected': String(lit)
          },
          personAvatar({
            name: nameOf(member),
            look: member.look,
            size: 26,
            online: member.online,
            status: member.presence
          }),
          h('span', { class: 'mention-list__name' }, nameOf(member)),
          h('span', { class: 'mention-list__tag mono' }, '#' + member.tag)
        )
        row.addEventListener('mousedown', (event) => {
          event.preventDefault()
          pick(member)
        })
        return row
      })
    )
    privacy.light(list.querySelector('.is-active'))
  }

  function close() {
    if (!open) return
    open = null
    list.hidden = true
    input.setAttribute('aria-expanded', 'false')
    privacy.light(null)
  }

  function pick(member) {
    const token = '@' + nameOf(member)
    input.setRangeText(token + ' ', open.start, input.selectionStart, 'end')
    if (!full()) picked.push({ key: member.key, token })
    close()
    input.dispatchEvent(new Event('input'))
    input.focus()
  }

  function onKey(event) {
    if (!open || event.target !== input) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      open.index =
        (open.index + (event.key === 'ArrowDown' ? 1 : -1) + open.items.length) % open.items.length
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      if (event.isComposing) return
      pick(open.items[open.index])
    } else if (event.key === 'Escape') {
      close()
    } else {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (open) paint()
  }

  input.addEventListener('input', update)
  input.addEventListener('click', update)
  input.addEventListener('blur', () => setTimeout(close, 120))
  form.addEventListener('keydown', onKey, true)

  return {
    reset() {
      picked.length = 0
      close()
    },
    seed(list) {
      picked.length = 0
      close()
      for (const item of Array.isArray(list) ? list : []) {
        if (typeof item?.key === 'string' && typeof item.token === 'string') picked.push(item)
      }
    },
    isPicking: () => open !== null,
    mentionsIn: (text) => rangesIn(text).slice(0, MAX_MENTIONS)
  }

  function rangesIn(text) {
    const ranges = []
    const code = codeRanges(text)
    for (const { key, token } of picked) {
      for (let at = text.indexOf(token); at !== -1; at = text.indexOf(token, at + 1)) {
        const end = at + token.length
        const starts = at === 0 || /\s/.test(text[at - 1])
        if (!starts || inCode(code, at, end)) continue
        if (ranges.some((range) => at < range.end && end > range.start)) continue
        ranges.push({ key, start: at, end })
        break
      }
    }
    return ranges.sort((a, b) => a.start - b.start)
  }
}

function nameOf(member) {
  return member.name || member.tag
}

let main = null
let mainRoom = null

export function mountMentions(form, input) {
  main = createMentions(form, input, () => mainRoom)
}

export function setMentionsRoom(next) {
  mainRoom = next
  main?.reset()
}

export function isPicking() {
  return main?.isPicking() === true
}

export function mentionsIn(text) {
  return main ? main.mentionsIn(text) : []
}

export function clearMentions() {
  main?.reset()
}

export function seedMentions(list) {
  main?.seed(list)
}
