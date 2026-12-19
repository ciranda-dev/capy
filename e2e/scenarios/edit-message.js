// Edit a message: ana sends a text and edits it from its More menu: the edit bar in the reply bar's
// slot says what an older Capy does, Enter saves, and both apps show the new text with Edited (its
// time in the tooltip), bruno's worker telling him of it only as messages-changed, never as a new
// message. Bruno has no Edit on her messages. Ana, who owns this room of two with no admin, reports
// bruno's next message (her own device is sealed the report), he edits it with Up arrow in his
// empty composer, and her Reports panel keeps the reported text and says "Edited since". She sends
// a photo with a caption and edits the caption off: the photo stays. Bruno's app quits; she edits
// the first text twice more while he is away, and when he comes back he reads the last one. She
// deletes it after all: "Message deleted" for both.
const pair = require('../lib/pair')

const ROOM = (h) => `Edits ${h.tag}`
const FIRST = (h) => `Ship it on Friday ${h.tag}`
const SECOND = (h) => `Ship it on Monday ${h.tag}`
const AWAY = (h) => `Ship it next week ${h.tag}`
const LAST = (h) => `Ship it when it is ready ${h.tag}`
const REPORTED = (h) => `Nobody cares about search ${h.tag}`
const KINDER = (h) => `Search can wait a week ${h.tag}`
const CAPTION = (h) => `The new screen ${h.tag}`
const COMPOSER = '#pane-chat form.composer:not(.composer--thread)'
const INPUT = COMPOSER + ' textarea.composer__input'

module.exports = {
  order: 26,
  plan: [['a', ['b', { until: 'edited-away' }, 'b-again']]],
  timeout: 540000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()
      await install(h)

      await h.sendMessage(FIRST(h))
      const first = await idOf(h, FIRST(h))
      h.signal('sent', { first })
      await h.untilFile('b-has-it', 120000)

      // More → Edit: the bar, the text in the field, Save in the round button's place
      await menuItem(h, FIRST(h), 'Edit')
      await h.expect(
        (sel) => {
          const bar = document.querySelector(sel + ' .edit-bar')
          return (
            bar &&
            !bar.hidden &&
            bar.querySelector('.edit-bar__label').textContent === 'Editing your message' &&
            bar.textContent.includes('Someone on a Capy before 1.0.21 keeps seeing the first text.')
          )
        },
        'the edit bar says what it edits and what an older Capy does',
        { args: [COMPOSER] }
      )
      h.check(
        (await h.js((sel) => document.querySelector(sel).value, INPUT)) === FIRST(h),
        'the field holds the message’s text'
      )
      h.check(
        (await h.js(
          (sel) => document.querySelector(sel + ' .composer__action').getAttribute('aria-label'),
          COMPOSER
        )) === 'Save',
        'the round button is Save'
      )
      await saveAs(h, SECOND(h), first)
      await h.expect(
        (text) => {
          const bubble = window.bubbleOf(text)
          const mark = bubble?.closest('.group')?.querySelector('.group__edited')
          return !!mark && /^Edited /.test(mark.getAttribute('title'))
        },
        'my bubble says the new text, Edited under it with its time',
        { args: [SECOND(h)] }
      )
      h.signal('edited')

      // She reports bruno's next message; he edits it after, and her panel keeps the reported text
      await h.untilFile('to-edit', 120000)
      await h.expectMessage(REPORTED(h))
      await menuItem(h, REPORTED(h), 'Report')
      await h.until(
        () => !!document.querySelector('dialog.report-abuse[open]'),
        'the report dialog'
      )
      await h.js(() => document.querySelector('dialog.report-abuse .report-abuse__reason').click())
      await h.js(() => document.querySelector('dialog.report-abuse form').requestSubmit())
      await h.until(
        () => !document.querySelector('dialog.report-abuse[open]'),
        'the owner of a room with no admin sends a report, and the dialog closes',
        60000
      )
      h.signal('seen')
      await h.expectMessage(KINDER(h), 120000)
      await openReports(h)
      await h.expect(
        (words) =>
          [...document.querySelectorAll('aside.reports .report')].some(
            (card) =>
              card.querySelector('.report__quote')?.textContent.includes(words) &&
              card.querySelector('.report__edited')?.textContent === 'Edited since'
          ),
        'her own Reports panel keeps the text as it was sent, Edited since beside it',
        { ms: 60000, args: ['Nobody cares'] }
      )
      await h.key('body', 'Escape')

      // A caption edited off: the photo stays
      const photo = await sendPhoto(h, CAPTION(h))
      await menuItem(h, CAPTION(h), 'Edit')
      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .edit-bar__label')?.textContent === 'Editing the caption',
        'a photo’s edit is its caption’s',
        { args: [COMPOSER] }
      )
      await saveAs(h, '', photo)
      await h.expect(
        (id) => {
          const bubble = document.querySelector(`#pane-chat .bubble[data-id="${id}"]`)
          return !!bubble?.querySelector('.files-cell') && !bubble.querySelector('.bubble__text')
        },
        'the caption is off, the photo stays',
        { ms: 30000, args: [photo] }
      )
      h.signal('captioned', { photo })
      await h.untilFile('b-checked', 240000)

      // Bruno is away: two more edits, the second the one he reads when he comes back
      await h.untilFile('b-away', 120000)
      await h.sleep(3000)
      for (const text of [AWAY(h), LAST(h)]) {
        await menuItem(h, previous(h, text), 'Edit')
        await saveAs(h, text, first)
      }
      h.signal('edited-away')
      await h.untilFile('b-caught-up', 300000)

      // Deleted after its edits: gone for both
      await menuItem(h, LAST(h), 'Delete for everyone')
      await h.click('Delete for everyone', { within: '.modal-dialog' })
      await h.expect(
        (id) =>
          document
            .querySelector(`#pane-chat .bubble[data-id="${id}"] .bubble__gone`)
            ?.textContent.trim() === 'Message deleted',
        'an edited message deleted is deleted',
        { args: [first] }
      )
      h.signal('deleted')
      await h.untilFile('b-done', 120000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.focus()
      await install(h)
      const { first } = JSON.parse(await h.untilFile('sent', 120000))
      await h.expectMessage(FIRST(h))
      h.signal('b-has-it')
      const before = h.worker.messages.length
      await h.untilFile('edited', 180000)
      await h.expect(
        (text) => {
          const mark = window.bubbleOf(text)?.querySelector('.bubble__edited')
          return !!mark && /^Edited /.test(mark.getAttribute('title'))
        },
        'ana’s bubble says the new text, and Edited after its time',
        { ms: 60000, args: [SECOND(h)] }
      )
      const after = h.worker.messages.slice(before)
      h.check(
        !after.some(
          (m) => m.type === 'messages' && m.messages.some((message) => message.id === first)
        ),
        'the edit came as messages-changed, never as a new message (it notifies nobody)'
      )
      h.check(
        after.some(
          (m) =>
            m.type === 'messages-changed' &&
            m.messages.some((message) => message.id === first && message.edited?.n === 1)
        ),
        'with its edit count'
      )
      h.check(
        !(await menuLabels(h, SECOND(h))).includes('Edit'),
        'no Edit on someone else’s message'
      )

      // He sends a message and edits it with Up arrow in his empty composer
      await h.sendMessage(REPORTED(h))
      h.signal('to-edit')
      await h.untilFile('seen', 180000)
      await h.js((sel) => {
        const input = document.querySelector(sel)
        input.value = ''
        input.dispatchEvent(new Event('input'))
      }, INPUT)
      await h.key(INPUT, 'ArrowUp')
      await h.until(
        (sel) => document.querySelector(sel).value.startsWith('Nobody cares'),
        'Up arrow in the empty field edits my newest message',
        { args: [INPUT] }
      )
      const reported = await idOf(h, REPORTED(h))
      await saveAs(h, KINDER(h), reported)

      const { photo } = JSON.parse(await h.untilFile('captioned', 240000))
      await h.expect(
        (id) => {
          const bubble = document.querySelector(`#pane-chat .bubble[data-id="${id}"]`)
          return !!bubble?.querySelector('.files-cell') && !bubble.querySelector('.bubble__text')
        },
        'her photo shows without its caption here too',
        { ms: 60000, args: [photo] }
      )
      h.signal('b-checked')
      h.signal('b-away') // this app quits now
    },

    async 'b-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      await h.focus()
      await install(h)
      await h.expectMessage(LAST(h), 180000)
      h.check(
        !(await h.messageTexts()).some((text) => text === AWAY(h) || text === FIRST(h)),
        'after two edits made while it was away, it shows only the last'
      )
      h.signal('b-caught-up')
      const { first } = JSON.parse(await h.untilFile('sent'))
      await h.untilFile('deleted', 120000)
      await h.expect(
        (id) =>
          document
            .querySelector(`#pane-chat .bubble[data-id="${id}"] .bubble__gone`)
            ?.textContent.trim() === 'Message deleted',
        'and it says "Message deleted" here too',
        { ms: 60000, args: [first] }
      )
      h.signal('b-done')
    }
  }
}

// The text before `text` in this scenario's edits of the first message
function previous(h, text) {
  return text === AWAY(h) ? SECOND(h) : AWAY(h)
}

// The edit open in the composer saved as `text`, once the worker says it is in
async function saveAs(h, text, messageId) {
  const from = h.worker.messages.length
  await h.js(
    (sel, words) => {
      const input = document.querySelector(sel)
      input.value = words
      input.dispatchEvent(new Event('input'))
      input.form.requestSubmit()
    },
    INPUT,
    text
  )
  await h.poll(
    () =>
      h.worker.messages
        .slice(from)
        .find((m) => m.type === 'message-edited' && m.messageId === messageId),
    'the worker’s word that the edit is in',
    30000
  )
  await h.until((sel) => document.querySelector(sel + ' .edit-bar').hidden, 'the edit bar closes', {
    args: [COMPOSER]
  })
  h.check(true, `the edit is in: "${text}"`)
}

async function openReports(h) {
  await h.js(() => document.querySelector('.chat-header__room').click())
  await h.until(
    () => !!document.querySelector('.menu .chat-header__room-reports'),
    'Reports in the Room menu'
  )
  await h.js(() => document.querySelector('.menu .chat-header__room-reports').click())
  await h.until(() => !document.querySelector('aside.reports').hidden, 'the Reports panel')
}

async function sendPhoto(h, caption) {
  const before = h.worker.messages.filter((m) => m.type === 'files-added').length
  await h.pick(h.fixtures.file('png'))
  await h.until(
    () => document.querySelectorAll('.attach-tray__item').length === 1,
    'the photo in the tray'
  )
  await h.type(INPUT, caption)
  await h.js((sel) => document.querySelector(sel).requestSubmit(), COMPOSER)
  const added = await h.poll(
    () => h.worker.messages.filter((m) => m.type === 'files-added')[before],
    'files-added',
    60000
  )
  await h.until((words) => !!window.bubbleOf(words), `my photo "${caption}" in the room`, {
    ms: 60000,
    args: [caption]
  })
  return added.messageId
}

// The id of my message with this text, from the worker's messages
function idOf(h, text) {
  return h.poll(
    () =>
      h.worker.messages
        .filter((m) => m.type === 'messages' || m.type === 'messages-changed')
        .flatMap((m) => m.messages)
        .find((m) => m.text === text)?.id,
    `the id of "${text}"`
  )
}

// A message's More menu (the hover toolbar's last button), the bubble scrolled into sight first
async function openMenu(h, words) {
  await h.until(
    (text) => {
      const bubble = window.bubbleOf(text)
      if (!bubble) return false
      bubble.scrollIntoView({ block: 'center' })
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      const more = document.querySelector(
        '#pane-chat .bubble-actions:not([hidden]) [aria-label="More"]'
      )
      if (!more || more.hidden) return false
      more.click()
      return true
    },
    `the More button on "${words}"`,
    { args: [words] }
  )
}

async function menuItem(h, words, label) {
  await openMenu(h, words)
  await h.click(label, { within: '.menu' })
}

async function menuLabels(h, words) {
  await openMenu(h, words)
  const labels = await h.js(() =>
    [...document.querySelectorAll('.menu .menu__label')].map((el) => el.textContent)
  )
  await h.key('body', 'Escape')
  return labels
}

function install(h) {
  return h.js(`window.bubbleOf = ${bubbleOf}; true`)
}

// In the page: the bubble whose text (or caption) is `text`
function bubbleOf(text) {
  return [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
  )
}
