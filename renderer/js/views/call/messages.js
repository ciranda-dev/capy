// The room's messages beside the call, as the side panel's Messages tab: the same signed
// messages the room shows (chat/state.js holds them; the worker checked each one), compact,
// newest at the bottom, and a composer with text and emoji that sends to the room. While
// the tab isn't showing, something new from the others puts a dot on it. Everything a peer
// wrote goes in as text, never as markup
import * as bus from '../../bus.js'
import * as router from '../../router.js'
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { CATEGORIES } from '../../data/emoji.js'
import { roomFor, authorOf, isBlocked, isLine } from '../chat/state.js'
// still loaded here, so every module loads in the order it did
import '../chat/files.js'
import { timeOf } from '../chat/format.js'
import { messageText } from '../chat/mentions.js'
import { bindCode } from '../chat/codeinput.js'
import { stickerArt, onStickersLoaded } from '../chat/stickers.js'
import { t } from '../../i18n.js'
import { veil } from '../../ui/veil.js'
import { report, attempt, safely, each, listOf, textOf as plain } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'
import { limitNote } from '../../ui/limit.js'
import { textOf } from '../chat/filewords.js'

const SHOWN = 120 // the latest messages the tab holds
const GROUP_GAP = 5 * 60 * 1000 // a pause this long starts a new group, as in the room
const QUICK = 32 // emoji in the picker after the recent ones

// onChange(): something new arrived for the dot (call.js redraws the tab bar's dots)
export function messagesTab({ onChange }) {
  let view = null // { roomId, element, list, input, scroll, sync }
  let visible = false
  let seen = new Map() // room id -> id of the newest message seen in the tab

  bus.on(
    'messages',
    safely((message) => {
      const roomId = message?.roomId
      // chat.js stored them first (it listens before the call); then this tab looks
      queueMicrotask(
        safely(() => {
          if (!seen.has(roomId)) return // not a call's room
          if (view?.roomId === roomId && visible && view.element.offsetParent) {
            drawList()
            markRead()
          } else onChange()
        })
      )
    })
  )

  // A message the tab shows changed (deleted, readable now, or edited by its author):
  // it says what it says now, and nothing new is said for it (no dot: an edit tells nobody)
  bus.on(
    'messages-changed',
    safely((message) => {
      const roomId = message?.roomId
      queueMicrotask(
        safely(() => {
          if (view?.roomId === roomId && visible && view.element.offsetParent) drawList()
        })
      )
    })
  )

  // The sticker art arrived: draw the ones that showed their word
  onStickersLoaded(
    safely(() => {
      if (view) drawList()
    })
  )

  function newest(roomId) {
    const history = listOf(roomFor(roomId).history)
    return history[history.length - 1] || null
  }

  // Joining a call: what was there already isn't news
  function start(roomId) {
    if (!seen.has(roomId)) seen.set(roomId, attempt(() => newest(roomId)?.id, '') || '')
  }

  function build(roomId) {
    const element = el('section', 'call-msgs')
    const head = el('header', 'call-ins__head call-msgs__head')
    const title = el('div', 'call-msgs__title')
    title.append(
      el('h2', 'call-ins__title', t('Messages')),
      el('span', 'call-ins__since', t('the room’s, encrypted end to end'))
    )
    const open = el('button', 'btn btn--sm call-msgs__open')
    open.type = 'button'
    open.textContent = t('Open room')
    open.addEventListener(
      'click',
      safely(() => {
        router.setPane('chat')
        events.emit('open-room', { roomId })
      })
    )
    head.append(title, open)

    const list = el('ol', 'call-msgs__list')
    list.setAttribute('aria-label', t('Messages in the room'))
    list.setAttribute('aria-live', 'polite')
    // Where you scrolled to, kept here: the list leaves the page on every redraw of the call
    const scroll = { bottom: true, top: 0, sent: false }
    list.addEventListener(
      'scroll',
      safely(() => {
        if (!list.isConnected) return
        scroll.bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40
        scroll.top = list.scrollTop
      })
    )

    // the standard's field around its round buttons: the box is the form, the textarea its
    // control
    const form = el('form', 'input call-msgs__composer')
    const input = el('textarea', 'input__control call-msgs__input')
    input.rows = 1
    input.placeholder = t('Message the room')
    input.setAttribute('aria-label', t('Message the room'))
    const emoji = el('button', 'btn btn--icon btn--round btn--quiet call-msgs__icon')
    emoji.type = 'button'
    emoji.setAttribute('aria-label', t('Emoji'))
    emoji.setAttribute('aria-expanded', 'false')
    emoji.title = t('Emoji')
    emoji.append(icon('smile'))
    const sendButton = el('button', 'btn btn--icon btn--round btn--primary call-msgs__send')
    sendButton.type = 'submit'
    sendButton.setAttribute('aria-label', t('Send'))
    sendButton.title = t('Send')
    const arrow = icon('send')
    arrow.classList.add('icon--dir') // it points the way the line is read: left in Arabic
    sendButton.append(arrow)
    const picker = el('div', 'call-msgs__picker')
    picker.hidden = true
    picker.setAttribute('role', 'listbox')
    picker.setAttribute('aria-label', t('Emoji'))
    form.append(picker, emoji, input, sendButton)
    // A message is 4096 at most, as in the room's composer: the line under this one says
    // what is left near it, and how much is over past it
    const held = limitNote(el('span', 'call-msgs__limit'))
    held.watch(input, TEXT.message)
    // The code keys, Enter, Tab and Esc in a block (Esc closes the picker first)
    bindCode(form, input, { picking: () => !picker.hidden })

    // The box grows with its text, up to 120px. Measured on the page only: a textarea that isn't there yet has no height
    // to read (scrollHeight is 0)
    const sync = () => {
      if (input.value) input.setAttribute('dir', 'auto')
      else input.removeAttribute('dir')
      input.style.height = ''
      if (input.isConnected && input.scrollHeight > 0) {
        input.style.height = Math.min(input.scrollHeight, 120) + 'px'
      }
      // One line: the buttons sit on its middle; more lines: on the last one
      form.classList.toggle('is-tall', input.clientHeight > 40)
      sendButton.disabled = input.value.trim().length === 0
      held.paint()
    }
    input.addEventListener('input', safely(sync))
    input.addEventListener(
      'keydown',
      safely((event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          event.preventDefault()
          form.requestSubmit()
        }
        if (event.key === 'Escape' && !picker.hidden) {
          event.stopPropagation()
          togglePicker(false)
        }
      })
    )
    form.addEventListener(
      'submit',
      safely((event) => {
        event.preventDefault()
        const text = input.value.trim()
        if (!text || !held.ok()) return
        bus.send('add-message', { roomId, text })
        scroll.sent = true // yours comes back in view, whatever the switch says
        input.value = ''
        held.paint()
        togglePicker(false)
        sync()
        input.focus()
      })
    )
    emoji.addEventListener(
      'click',
      safely(() => togglePicker(picker.hidden))
    )

    function togglePicker(show) {
      if (show) drawPicker()
      picker.hidden = !show
      emoji.setAttribute('aria-expanded', String(show))
    }

    function drawPicker() {
      const recent = listOf(settings.get('recentEmoji'))
      const smileys = CATEGORIES[0].emoji.map((item) => item.char)
      const chars = [...new Set([...recent, ...smileys])].slice(0, recent.length + QUICK)
      picker.replaceChildren()
      for (const char of chars) {
        const pick = el('button', 'call-msgs__emoji', char)
        pick.type = 'button'
        pick.setAttribute('role', 'option')
        pick.addEventListener(
          'click',
          safely(() => {
            insert(char)
            const next = [char, ...recent.filter((other) => other !== char)].slice(0, 16)
            settings.set('recentEmoji', next)
          })
        )
        picker.append(pick)
      }
    }

    function insert(char) {
      const start = input.selectionStart ?? input.value.length
      const end = input.selectionEnd ?? start
      input.value = input.value.slice(0, start) + char + input.value.slice(end)
      input.focus()
      input.setSelectionRange(start + char.length, start + char.length)
      sync()
    }

    element.append(head, list, form, held.note)
    sync()
    return { roomId, element, list, input, scroll, sync }
  }

  // The latest messages, grouped by author like the room's bubbles. A message that can't be
  // drawn is a line saying so, in its place; the others stay
  function drawList() {
    if (!view) return
    const { list, roomId, scroll } = view
    const room = roomFor(roomId)
    // (a line saying someone left, or renamed the room, stays in the room's own list)
    const messages = listOf(room.history)
      .filter(
        (message) =>
          message &&
          typeof message === 'object' &&
          !attempt(() => isLine(message) || isBlocked(room, message), true)
      )
      .slice(-SHOWN)
    list.replaceChildren()
    if (messages.length === 0) {
      list.append(
        el('li', 'call-ins__empty', t('Nothing here yet. What you send shows in the room.'))
      )
    }
    let previous = null
    list.append(
      ...each(
        messages,
        (message) => {
          const grouped =
            previous && previous.from === message.from && message.at - previous.at < GROUP_GAP
          // (whatever happens below, the next message groups against this one)
          previous = message
          return drawMessage(room, message, grouped)
        },
        () => brokenItem('li', 'call-msg')
      )
    )
    // Once the call's redraw put the list back on the page: the newest message in view while you
    // are at the bottom and "Follow the live transcript" is on (the same switch, for the lists
    // that grow while people talk), or when you just sent one; else where you were
    const follows = scroll.sent || (scroll.bottom && settings.get('autoScroll') !== false)
    scroll.sent = false
    queueMicrotask(
      safely(() => {
        list.scrollTop = follows ? list.scrollHeight : scroll.top
      })
    )
  }

  function drawMessage(room, message, grouped) {
    const row = el('li', 'call-msg' + (grouped ? ' is-grouped' : ''))
    if (!grouped) {
      const author = authorOf(room, message) || {}
      const label = plain(author.name, 80) || '#' + (plain(author.tag, 16) || '')
      const line = el('div', 'call-msg__head')
      line.append(
        avatar({
          key: author.key,
          name: plain(author.name, 80) || plain(author.tag, 16),
          look:
            Number.isInteger(author.look) && author.look >= 0 && author.look < 10 ? author.look : 0,
          size: 20,
          zoom: true
        }),
        el('span', 'call-msg__who', message.mine ? t('{name} (you)', { name: label }) : label),
        el('time', 'call-msg__time', Number.isFinite(message.at) ? timeOf(message.at) : '')
      )
      row.append(line)
    }
    row.append(bodyOf(message, room))
    return row
  }

  // A message's text, or a chip for what isn't text: files, voice and video messages
  function bodyOf(message, room) {
    const body = el('div', 'call-msg__body')
    // A deleted one, or one whose key hasn't come yet, says so and nothing else
    if (message.deleted || message.locked) {
      body.append(el('p', 'call-msg__text call-msg__text--gone', textOf(message)))
      return body
    }
    const chip = message.voice
      ? '🎙 ' + t('Voice message')
      : message.clip
        ? '🎬 ' + t('Video message')
        : message.files?.length
          ? textOf({ ...message, text: '' })
          : null
    if (chip) {
      // One line in a pill: the emoji and the name keep a gap of their own, a long name is cut
      // short with an ellipsis and the pill never wider than the column
      const pill = el('span', 'call-msg__chip')
      const at = chip.indexOf(' ') + 1 // 0 when it has no emoji to part
      const name = chip.slice(at)
      if (at) pill.append(el('span', 'call-msg__chip-icon', chip.slice(0, at - 1)))
      pill.append(el('span', 'call-msg__chip-text', name))
      pill.title = name
      body.append(pill)
    }
    // A sticker shows its art; mentions are lit
    const art = message.sticker ? stickerArt(message.sticker) : null
    if (art) {
      const sticker = el('span', 'call-msg__sticker')
      sticker.setAttribute('role', 'img')
      sticker.setAttribute('aria-label', 'Sticker: ' + message.text)
      sticker.append(art, veil('sticker', { compact: true }))
      body.append(sticker)
      return body
    }
    const text = message.voice || message.clip ? '' : message.text
    if (text) {
      const line = el('p', 'call-msg__text')
      // Its links open in the browser, but never a secure room's
      const links = Boolean(room) && !room.secure
      line.append(...messageText(message, undefined, { links, copy: links }).childNodes)
      body.append(line)
    }
    return body
  }

  // Read: the tab shows on screen (not behind the room's own view), and the window has focus
  function markRead() {
    if (!view || !visible || !view.element.offsetParent) return
    const last = attempt(() => newest(view.roomId), null)
    if (!last) return
    seen.set(view.roomId, last.id)
    // The room's view keeps what was read, and sends the receipt
    if (document.hasFocus()) events.emit('mark-read', { roomId: view.roomId })
  }

  function paintTab(content, panel) {
    // The same element across draws: the draft, the caret and the scroll stay
    const focused = view && document.activeElement === view.input
    const caret = focused ? [view.input.selectionStart, view.input.selectionEnd] : null
    if (view?.roomId !== panel.roomId) view = build(panel.roomId)
    visible = true
    content.replaceChildren(view.element)
    view.sync() // now that it has a height to measure
    drawList()
    queueMicrotask(safely(markRead)) // on the page by then
    if (focused) {
      queueMicrotask(
        safely(() => {
          view.input.focus()
          view.input.setSelectionRange(caret[0], caret[1])
        })
      )
    }
  }

  return {
    id: 'messages',
    get label() {
      return t('Messages') // the language of the moment it is read
    },
    order: 30,
    primary: true,
    start,
    render(content, panel) {
      try {
        paintTab(content, panel)
      } catch (err) {
        // A tab that can't be drawn says so; the call and its other tabs go on
        report(err)
        content.replaceChildren(brokenItem('p', 'call-ins__empty'))
      }
    },
    opened() {
      queueMicrotask(safely(() => view?.input.focus()))
    },
    // The panel shows another tab, or closed
    hidden() {
      visible = false
    },
    dot(panel) {
      const last = seen.get(panel.roomId) ?? ''
      const room = roomFor(panel.roomId)
      return attempt(
        () =>
          listOf(room.history).some(
            (message) =>
              message &&
              !message.mine &&
              !isLine(message) &&
              message.id > last &&
              !isBlocked(room, message)
          ),
        false
      )
    },
    reset() {
      view = null
      visible = false
      seen = new Map()
    }
  }
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
