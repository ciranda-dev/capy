const pair = require('../../lib/pair')
const kit = require('../../lib/kit')
const settings = require('../../lib/settings')
const {
  ROOM,
  INPUT,
  FORM,
  ATTACH,
  THREAD_INPUT,
  CODE_KEY,
  BLOCK_KEY,
  SEND_KEY,
  JS,
  BLOCK,
  INLINE,
  TABS,
  PASTE,
  LONG,
  LOG,
  OPEN,
  SENT_OPEN,
  SELECTED,
  DRAFT,
  TYPED_LINK,
  IN_CODE,
  TRAP,
  LAST
} = require('./consts')
const {
  install,
  composerState,
  draft,
  paste,
  stripClosed,
  valueOf,
  insert,
  select
} = require('./steps')

async function ana(h) {
  await pair.host(h, ROOM(h))
  // Link previews are off until a person turns them on: on, so a link in code is the one that
  // asks for nothing
  await settings(h).linkPreviews(true)
  await install(h)
  await h.focus()
  const roomId = await kit.roomIdOf(h, ROOM(h))

  await typeBlock(h)
  await inlineCode(h)
  await formatBar(h)
  await attachMenu(h)
  await pasteAsCode(h)
  await longAndMentions(h)
  await trapMessage(h, roomId)
  await thread(h)
  await lastAndLight(h)
}

async function typeBlock(h) {
  // Nothing for code in the pill
  h.check(
    await h.js(
      (form) =>
        document.querySelector(form).querySelectorAll('.composer__field > button').length === 3 &&
        !document.querySelector(`${form} .format-bar:not([hidden])`) &&
        document.querySelector(`${form} .paste-slot`).dataset.state === 'closed',
      FORM
    ),
    'the pill holds attach, emoji and camera only, and nothing of code shows'
  )
  const note = await composerState(h)
  h.check(!note.code && !note.hint, 'an empty draft: no code mode, the encrypted note')

  // A block typed: Enter opens it, Tab and Shift+Tab indent, Enter keeps the indentation
  await h.type(INPUT, '```js')
  let state = await composerState(h)
  h.check(state.code && state.hint, 'a fence typed: the field is in code and the hint shows')
  h.check(state.noteHeight === note.noteHeight, 'the line under the composer keeps its height')
  await h.key(INPUT, 'Enter')
  let field = await valueOf(h, INPUT)
  h.check(field.value === '```js\n', 'Enter after ```js adds a line, it doesn’t send')
  await insert(h, INPUT, 'function hi() {')
  await h.key(INPUT, 'Enter')
  await h.key(INPUT, 'Tab')
  field = await valueOf(h, INPUT)
  h.check(
    field.value === '```js\nfunction hi() {\n\t' && field.focused,
    'Tab in the block puts a tab and the field keeps the focus'
  )
  await insert(h, INPUT, 'return 1')
  await h.key(INPUT, 'Enter')
  field = await valueOf(h, INPUT)
  h.check(field.value.endsWith('return 1\n\t'), 'Enter keeps the line’s indentation')
  await h.key(INPUT, 'Tab', { shiftKey: true })
  field = await valueOf(h, INPUT)
  h.check(field.value.endsWith('return 1\n') && field.focused, 'Shift+Tab outdents')
  await insert(h, INPUT, '}')
  await h.key(INPUT, 'Enter')
  await insert(h, INPUT, '```')
  field = await valueOf(h, INPUT)
  h.check(field.value === BLOCK, 'the block as typed')
  state = await composerState(h)
  h.check(
    state.lines.join(' ') === 'cm-fence--open cm-code cm-code cm-code cm-fence--close',
    `the mirror draws the fences and the band (${state.lines.join(' ')})`
  )
  h.check(state.aligned, 'the mirror’s lines are the field’s')
  await h.key(INPUT, 'Enter')
  field = await valueOf(h, INPUT)
  h.check(field.value === BLOCK + '\n', 'Enter on the closing fence adds a line')
  await h.key(INPUT, 'Enter')
  await h.expect(
    (code) => window.blocks().some((block) => block.code === code && block.lang === 'js'),
    'outside the block, Enter sends it',
    { args: [JS] }
  )
  state = await composerState(h)
  h.check(!state.code && !state.hint, 'sent: the field is out of code, the note is back')
}

async function inlineCode(h) {
  // ⌘E on a selected word: inline code, and out again
  await h.type(INPUT, 'run npm test now')
  await select(h, INPUT, 4, 12)
  await h.key(INPUT, 'e', CODE_KEY)
  let field = await valueOf(h, INPUT)
  h.check(field.value === INLINE, `⌘E wraps the selection: ${JSON.stringify(field.value)}`)
  await h.key(INPUT, 'e', CODE_KEY)
  field = await valueOf(h, INPUT)
  h.check(field.value === 'run npm test now', '⌘E again takes it out')
  await h.key(INPUT, 'e', CODE_KEY)
  await h.key(INPUT, 'Enter')
  await h.expect(() => window.inlines().includes('npm test'), 'the inline code is in the room')
}

async function formatBar(h) {
  // The format bar, over a selection: Code wraps the words
  await h.type(INPUT, SELECTED)
  const from = SELECTED.indexOf('swarm')
  await select(h, INPUT, from, from + 'swarm.join(topic)'.length)
  await h.key(INPUT, 'Shift')
  const bar = await h.until(
    (form) => {
      const el = document.querySelector(`${form} .format-bar`)
      if (!el || el.hidden) return null
      const field = document.querySelector(`${form} .composer__field`).getBoundingClientRect()
      const box = el.getBoundingClientRect()
      return {
        items: [...el.querySelectorAll('.format-bar__btn')]
          .filter((b) => !b.hidden)
          .map((b) => b.textContent),
        above: box.bottom <= field.top - 4 && box.bottom >= field.top - 8,
        inside: box.left >= field.left - 1 && box.right <= field.right + 1
      }
    },
    'the format bar over the selection',
    { args: [FORM] }
  )
  h.check(
    bar.items.length === 2 &&
      bar.items[0].startsWith('Code') &&
      bar.items[1].startsWith('Code block'),
    `it offers Code and Code block (${bar.items.join(', ')})`
  )
  h.check(bar.above && bar.inside, 'just above the field, inside its width')
  await h.shot('format-bar')
  await h.clickSelector(`${FORM} .format-bar__btn`)
  let field = await valueOf(h, INPUT)
  h.check(
    field.value === SELECTED.replace('swarm.join(topic)', '`swarm.join(topic)`'),
    'the bar’s Code wraps the selection'
  )
  h.check(
    await h.js((form) => document.querySelector(`${form} .format-bar`).hidden, FORM),
    'and the bar goes'
  )
  await h.type(INPUT, '')

  // Lines selected: the bar offers Code block alone, which fences them
  await h.type(INPUT, TABS)
  await select(h, INPUT, 0, TABS.length)
  await h.key(INPUT, 'Shift')
  const lines = await h.until(
    (form) => {
      const el = document.querySelector(`${form} .format-bar`)
      if (!el || el.hidden) return null
      return [...el.querySelectorAll('.format-bar__btn')]
        .filter((b) => !b.hidden)
        .map((b) => b.textContent)
    },
    'the format bar over two lines',
    { args: [FORM] }
  )
  h.check(lines.length === 1 && lines[0].startsWith('Code block'), 'lines: Code block alone')
  await h.js((form) => {
    const buttons = [...document.querySelectorAll(`${form} .format-bar__btn`)]
    buttons.find((button) => !button.hidden && button.textContent.startsWith('Code block')).click()
  }, FORM)
  field = await valueOf(h, INPUT)
  h.check(field.value === '```\n' + TABS + '\n```', 'Code block fences the selected lines')
  h.check(field.start === field.value.length, 'and the caret goes after the block')
  await h.js((sel) => document.querySelector(sel).requestSubmit(), FORM)
  await h.until(
    (code) => window.blocks().some((block) => block.code === code),
    'the block with a tab in the room',
    { args: [TABS] }
  )
}

async function attachMenu(h) {
  // Attach's menu ends with Code block: an empty block, the caret in it
  await h.type(INPUT, '')
  await h.clickSelector(ATTACH)
  const rows = await h.until(() => {
    const menu = document.querySelector('.menu')
    if (!menu) return null
    return [...menu.children].map((row) =>
      row.classList.contains('menu__sep') ? '—' : row.textContent
    )
  }, 'Attach’s menu')
  h.check(
    rows.length === 5 && rows[3] === '—' && rows[4].startsWith('Code block'),
    `Attach’s menu ends with Code block (${rows.join(' | ')})`
  )
  await h.shot('attach-menu')
  await h.click('Code block', { within: '.menu' })
  let field = await valueOf(h, INPUT)
  h.check(
    field.value === '```\n\n```' && field.start === 4 && field.focused,
    'an empty block, the caret on its line'
  )
  let state = await composerState(h)
  h.check(state.code && state.hint, 'in code, the hint says the block’s keys')
  await insert(h, INPUT, OPEN)
  // Esc leaves it: the caret past the closing fence, the note back, and Enter sends
  await h.key(INPUT, 'Escape')
  field = await valueOf(h, INPUT)
  state = await composerState(h)
  h.check(
    field.start === field.value.length && !state.hint,
    'Esc leaves the block: the caret after it, the note back'
  )
  await h.key(INPUT, 'Enter')
  await h.expect(
    (code) => window.blocks().some((block) => block.code === code),
    'and Enter sends it',
    { args: [OPEN] }
  )

  // A block left open: Esc closes it; ⌘↩ sends from inside one
  await h.type(INPUT, '```\nls')
  await select(h, INPUT, 6, 6)
  await h.key(INPUT, 'Escape')
  field = await valueOf(h, INPUT)
  h.check(field.value === '```\nls\n```', 'Esc closes a block left open')
  await h.type(INPUT, '```sh\n' + SENT_OPEN)
  await select(h, INPUT, 6, 6)
  await h.key(INPUT, 'Enter', SEND_KEY)
  await h.expect(
    (code) => window.blocks().some((block) => block.code === code && block.lang === 'sh'),
    '⌘↩ sends from inside a block, left open: a block to the end',
    { args: [SENT_OPEN] }
  )
}

async function pasteAsCode(h) {
  // A real paste of indented lines offers "Paste as code", in the reply bar's slot
  await h.type(INPUT, '')
  await paste(h, PASTE)
  await h.expect(
    (form) => document.querySelector(`${form} .paste-slot`).dataset.state === 'open',
    'pasting indented lines offers "Paste as code"',
    { args: [FORM] }
  )
  const fieldHeight = await h.js(
    (form) => document.querySelector(`${form} .composer__field`).offsetHeight,
    FORM
  )
  await h.sleep(400) // its height opened
  const offer = await h.js((form) => {
    const field = document.querySelector(`${form} .composer__field`)
    const box = document.querySelector(`${form} .paste-bar`).getBoundingClientRect()
    const pill = field.getBoundingClientRect()
    return {
      above: box.bottom <= pill.top && box.left <= pill.left + 1,
      height: field.offsetHeight
    }
  }, FORM)
  h.check(offer.above, 'the strip sits over the field, in the composer’s column')
  h.check(offer.height === fieldHeight, 'and the field keeps its size')
  let field = await valueOf(h, INPUT)
  h.check(field.value === PASTE, 'the paste went in at once, as text')
  await h.shot('paste')
  await h.key(INPUT, 'e', BLOCK_KEY)
  field = await valueOf(h, INPUT)
  h.check(field.value === '```\n' + PASTE + '\n```', '⇧⌘E takes the offer: the paste is fenced')
  h.check(await stripClosed(h), 'and the strip goes')
  await h.js((sel) => document.querySelector(sel).requestSubmit(), FORM)
  await h.until(
    (code) => window.blocks().some((block) => block.code === code),
    'the pasted block in the room',
    { args: [PASTE] }
  )
  // Typing lets it go, and so does Esc, the paste staying as it is
  await paste(h, PASTE)
  await h.until(
    (form) => document.querySelector(`${form} .paste-slot`).dataset.state === 'open',
    'the strip again',
    { args: [FORM] }
  )
  await insert(h, INPUT, ' ')
  h.check(await stripClosed(h), 'typing lets the strip go')
  await h.type(INPUT, '')
  await paste(h, PASTE)
  await h.until(
    (form) => document.querySelector(`${form} .paste-slot`).dataset.state === 'open',
    'the strip once more',
    { args: [FORM] }
  )
  await h.key(INPUT, 'Escape')
  field = await valueOf(h, INPUT)
  h.check((await stripClosed(h)) && field.value === PASTE, 'Esc lets it go, the paste as it is')
  await h.type(INPUT, '')
}

async function longAndMentions(h) {
  // A long line, and a long block: sent as blocks
  for (const code of [LONG, LOG]) {
    await h.type(INPUT, '```\n' + code + '\n```')
    await h.js((sel) => document.querySelector(sel).requestSubmit(), FORM)
    await h.until(
      (text) => window.blocks().some((block) => block.code === text),
      'the long block in the room',
      { args: [code] }
    )
  }

  // In a block an '@' is code: no list of people (outside one, the list opens)
  await h.type(INPUT, '@Bru')
  await h.expect(
    () => !document.querySelector('#pane-chat form.composer .mention-list').hidden,
    'an @ outside code opens the mention list'
  )
  await h.type(INPUT, '```\n@Bru')
  await h.sleep(300)
  h.check(
    await h.js(() => document.querySelector('#pane-chat form.composer .mention-list').hidden),
    'an @ in a block opens no mention list'
  )

  // A link typed only in code: the worker is asked for no card
  await h.type(INPUT, `try \`${TYPED_LINK}\``)
  await h.sleep(1600) // the composer looks at a link 600 ms after the typing stops
  h.check(
    !h.worker.messages.some((m) => m.type === 'link-preview' && m.url === TYPED_LINK),
    'a link in code asks the worker for no preview'
  )
  h.check(
    (await h.js(
      () => document.querySelector('#pane-chat form.composer .link-bar').dataset.state
    )) === 'closed',
    'and no card shows over the field'
  )
  await h.type(INPUT, '')
}

async function trapMessage(h, roomId) {
  // As another app could send it: a mention and a card pointing into code
  const bruno = kit.membersOf(h, roomId).find((member) => !member.me)
  const text = TRAP(h)
  const first = text.indexOf('@')
  const second = text.indexOf('@', first + 1)
  const token = `@Bruno ${h.tag}`.length
  await h.js(
    (message) => window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify(message)),
    {
      type: 'add-message',
      roomId,
      text,
      mentions: [
        { key: bruno.key, start: first, end: first + token },
        { key: bruno.key, start: second, end: second + token }
      ],
      preview: { url: IN_CODE, title: 'A card of a link in code' }
    }
  )
  const sent = await h.poll(
    () => [...kit.messagesOf(h, roomId).values()].find((m) => m.text === text),
    'the message with code in it, from the worker',
    30000
  )
  h.check(!sent.preview, 'her worker dropped the card of a link in code')
}

async function thread(h) {
  // A thread's composer: Enter in a block adds a line there too
  await h.js((code) => {
    const bubble = window.bubbleWith(code)
    bubble.focus()
    bubble.dispatchEvent(new window.KeyboardEvent('keydown', { key: 't', bubbles: true }))
  }, 'npm test')
  await h.until((sel) => !!document.querySelector(sel)?.offsetParent, 'the thread’s composer', {
    args: [THREAD_INPUT]
  })
  await h.type(THREAD_INPUT, '```\nx = 1')
  await h.key(THREAD_INPUT, 'Enter')
  const field = await valueOf(h, THREAD_INPUT)
  h.check(field.value === '```\nx = 1\n', 'Enter in a thread’s block adds a line')
  h.check(
    await h.js(() =>
      document
        .querySelector('#pane-chat .thread form.composer')
        .classList.contains('composer--code')
    ),
    'the thread’s field is in code too'
  )
  await insert(h, THREAD_INPUT, '```')
  await h.key(THREAD_INPUT, 'Enter', SEND_KEY)
  await h.expect(
    () =>
      [...document.querySelectorAll('#pane-chat .thread .code-block__pre')].some(
        (pre) => pre.textContent === 'x = 1'
      ),
    'the block is the thread’s reply'
  )
  await h.js(() =>
    document.querySelector('#pane-chat .thread [aria-label="Close thread"]')?.click()
  )
}

async function lastAndLight(h) {
  await h.type(INPUT, LAST)
  await h.js((sel) => document.querySelector(sel).requestSubmit(), FORM)
  await h.until(() => window.inlines().includes('ok'), 'the last message in the room')
  h.signal('sent')

  // The composer while a block is in the draft, for the design's shot
  await draft(h, DRAFT)
  await h.shot('in-block')
  await h.type(INPUT, '')
  await h.shot('mine')
  await h.untilFile('bruno-done', 300000)

  // The light theme: the same code on its own surface, on her accent bubbles and in the field
  await h.js(() => {
    const settings = JSON.parse(localStorage.getItem('capy:settings') || '{}')
    localStorage.setItem('capy:settings', JSON.stringify({ ...settings, theme: 'light' }))
    location.reload()
  })
  await h.sleep(1500)
  await h.booted()
  await install(h)
  const light = await h.until(
    (code) => window.blocks().find((block) => block.code === code) || null,
    'the room again, in the light theme',
    { ms: 60000, args: [JS] }
  )
  h.check(light.tinted, 'in the light theme the block keeps its surface')
  await h.shot('mine-light')
  await draft(h, DRAFT)
  const state = await composerState(h)
  h.check(state.code && state.hint && state.aligned, 'the light composer draws the block too')
  await h.shot('in-block-light')
  await h.type(INPUT, '')
}

module.exports = { ana }
