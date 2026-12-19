const { clipboard } = require('electron')
const pair = require('../../lib/pair')
const kit = require('../../lib/kit')
const {
  ROOM,
  INPUT,
  FORM,
  JS,
  TABS,
  PASTE,
  LONG,
  LOG,
  SENT_OPEN,
  DRAFT_AR,
  IN_CODE,
  OUT,
  TRAP
} = require('./consts')
const { install, composerState, draft, openMore } = require('./steps')

async function bruno(h) {
  await pair.guest(h, ROOM(h))
  await install(h)
  await h.focus()
  const roomId = await kit.roomIdOf(h, ROOM(h))
  await h.untilFile('sent', 360000)
  await h.until(() => window.inlines().includes('ok'), 'every message here', 120000)

  await blocksAsSent(h)
  await tallBlock(h)
  await copying(h)
  await codeInMention(h, roomId)
  await listAndReply(h)
  await arabic(h)
}

async function blocksAsSent(h) {
  // Every block and inline code exactly as sent
  const blocks = await h.js(() => window.blocks())
  const js = blocks.find((block) => block.lang === 'js')
  h.check(js && js.code === JS, 'the js block exactly, its tab kept')
  h.check(js?.font.includes('JetBrains Mono'), `in JetBrains Mono (${js?.font})`)
  h.check(js?.white === 'pre' && js?.dir === 'ltr', 'no wrapping, left to right')
  h.check(js?.tinted, 'on a surface of its own')
  h.check(js?.head && js?.copy, 'its head row: the language, and Copy')
  h.check(
    blocks.some((block) => block.code === TABS && block.lang === '' && block.head),
    'the block with its tab, no language, a head all the same'
  )
  h.check(
    blocks.some((block) => block.code === PASTE),
    'the pasted block, its four spaces kept'
  )
  h.check(
    blocks.some((block) => block.code === SENT_OPEN && block.lang === 'sh'),
    'a block sent open is a block'
  )
  const inline = await h.js(() => {
    const code = [...document.querySelectorAll('#pane-chat ol.messages code.code')].find(
      (el) => el.textContent === 'npm test'
    )
    const text = code?.closest('.bubble__text')
    return {
      text: text?.textContent,
      font: code && window.getComputedStyle(code).fontFamily,
      wide: code?.closest('.bubble').classList.contains('bubble--code')
    }
  })
  h.check(inline.text === 'run npm test now', 'the inline code, in its sentence')
  h.check(inline.font?.includes('JetBrains Mono'), 'in JetBrains Mono')
  h.check(!inline.wide, 'a bubble with inline code only keeps to its words')

  // A long line scrolls sideways; a bubble with a block takes its column
  const long = await h.js((code) => {
    const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
      (el) => el.textContent === code
    )
    const bubble = pre.closest('.bubble')
    const stack = bubble.closest('.group__stack, .group__stack-wrap')
    return {
      scrolls: pre.scrollWidth > pre.clientWidth + 100,
      fits: bubble.getBoundingClientRect().width <= stack.getBoundingClientRect().width + 1
    }
  }, LONG)
  h.check(long.scrolls, 'a long line scrolls sideways')
  h.check(long.fits, 'and the bubble stays in its column')
  const wide = await h.js((code) => {
    const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
      (el) => el.textContent === code
    )
    const bubble = pre.closest('.bubble')
    const column = bubble.closest('.group').getBoundingClientRect().width
    return bubble.getBoundingClientRect().width / column
  }, TABS)
  h.check(wide > 0.6, `a short block’s bubble takes its column too (${wide.toFixed(2)})`)
}

async function tallBlock(h) {
  // A block of 48 lines shows 12 and says the rest; Show all opens it, Show less closes it
  const tall = await h.js((code) => {
    const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
      (el) => el.textContent === code
    )
    const box = pre.closest('.code-block')
    const more = box.querySelector('.code-block__more')
    return {
      long: box.classList.contains('code-block--long'),
      height: pre.getBoundingClientRect().height,
      label: more?.textContent,
      expanded: more?.getAttribute('aria-expanded')
    }
  }, LOG)
  h.check(
    tall.long && Math.abs(tall.height - (12 * 1.55 * 13 + 9)) < 2,
    `a long block shows 12 lines (${Math.round(tall.height)} px)`
  )
  h.check(
    tall.label === 'Show all· 48 lines' && tall.expanded === 'false',
    `its foot: ${tall.label}`
  )
  await h.js((code) => {
    const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
      (el) => el.textContent === code
    )
    pre.scrollIntoView({ block: 'center' })
  }, LOG)
  await h.shot('long')
  await h.js((code) => {
    const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
      (el) => el.textContent === code
    )
    pre.closest('.code-block').querySelector('.code-block__more').click()
  }, LOG)
  const opened = await h.js((code) => {
    const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
      (el) => el.textContent === code
    )
    const more = pre.closest('.code-block').querySelector('.code-block__more')
    return {
      whole: pre.scrollHeight <= pre.clientHeight + 1 && pre.clientHeight > 600,
      label: more.textContent,
      expanded: more.getAttribute('aria-expanded')
    }
  }, LOG)
  h.check(
    opened.whole && opened.label === 'Show less' && opened.expanded === 'true',
    'Show all opens it whole, its foot says Show less'
  )
}

async function copying(h) {
  // Copy: exactly the code. The clipboard is the front window's, as it is for a person
  // clicking Copy, even when another app on this busy machine keeps the front (h.asFront)
  await h.asFront(async () => {
    await clipboard.writeText('')
    await h.js((code) => {
      const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
        (el) => el.textContent === code
      )
      const box = pre.closest('.code-block')
      const copy = box.querySelector('.code-block__copy')
      const said = box.querySelector('[aria-live]')
      // What Copy shows lasts 1.6 s (copy.js): it is noted here as it happens, so a check that
      // comes late on a busy machine still reads it
      window.copySaid = false
      const watch = new window.MutationObserver(() => {
        if (!copy.classList.contains('is-copied') || said.textContent !== 'Copied') return
        window.copySaid = true
        watch.disconnect()
      })
      watch.observe(box, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true
      })
      copy.click()
    }, JS)
    const copied = await h.poll(
      async () => ((await clipboard.readText()) === JS ? JS : null),
      'the code on the clipboard',
      15000
    )
    h.check(copied === JS, 'Copy puts exactly the code on the clipboard')
    h.check(
      await h.until(() => window.copySaid === true, 'Copy says Copied'),
      'its glyph turns into the check, and "Copied" is said'
    )

    // The More menu: Copy code, on a message with one block
    await clipboard.writeText('')
    await openMore(h, 'hi() {')
    const labels = await h.js(() =>
      [...document.querySelectorAll('.menu .menu__label')].map((el) => el.textContent.trim())
    )
    h.check(
      labels.indexOf('Copy code') === labels.indexOf('Copy text') + 1,
      `More has Copy code after Copy text (${labels.join(', ')})`
    )
    await h.click('Copy code', { within: '.menu' })
    const fromMenu = await h.poll(
      async () => ((await clipboard.readText()) === JS ? JS : null),
      'the code on the clipboard, from the menu',
      15000
    )
    h.check(fromMenu === JS, 'Copy code copies exactly the code')
  })
}

async function codeInMention(h, roomId) {
  // The mention and the link in code are code; the ones outside are lit and a link; no card
  const trap = await h.js((out) => {
    const bubble = window.bubbleWith('example.com/in-code')
    return {
      mentions: bubble.querySelectorAll('.mention').length,
      mentionInCode: !!bubble.querySelector('code .mention'),
      lit: bubble.classList.contains('bubble--mention'),
      links: [...bubble.querySelectorAll('[data-link]')].map((el) => el.dataset.link),
      card: !!bubble.querySelector('.link-card'),
      codes: [...bubble.querySelectorAll('code.code')].map((el) => el.textContent),
      out
    }
  }, OUT)
  h.check(trap.mentions === 1 && !trap.mentionInCode, 'only the mention outside code is lit')
  h.check(trap.lit, 'which mentions me')
  h.check(
    trap.links.length === 1 && trap.links[0] === OUT,
    `only the link outside code is a link (${trap.links.join(', ')})`
  )
  h.check(!trap.card, 'no card for the link in code')
  h.check(
    trap.codes.length === 2 && trap.codes[0] === `@Bruno ${h.tag}` && trap.codes[1] === IN_CODE,
    'the mention and the link in code show as code'
  )
  const view = [...kit.messagesOf(h, roomId).values()].find((m) => m.text === TRAP(h))
  h.check(view?.mentions?.length === 1 && view.mentionsMe === true, 'the worker counts one mention')
  h.check(!view?.preview, 'and carries no card')
}

async function listAndReply(h) {
  // The room list says it without backticks, its code a chip (once "… is typing" is over)
  const preview = await h.until(
    (room) => {
      const row = [...document.querySelectorAll('.room-row')].find((el) =>
        el.textContent.includes(room)
      )
      const line = row?.querySelector('.room-row__preview')
      const text = line?.textContent || ''
      return text.includes('all done')
        ? { text, chip: line.querySelector('.code')?.textContent }
        : null
    },
    'the room list’s line for the last message',
    { ms: 20000, args: [ROOM(h)] }
  )
  h.check(
    preview.text.includes('all done ok') && !preview.text.includes('`') && preview.chip === 'ok',
    `the room list: ${preview.text}, its code a chip`
  )

  // A reply quotes code as a chip, short
  await h.js((code) => {
    const bubble = window.bubbleWith(code)
    bubble.focus()
    bubble.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'r', bubbles: true }))
  }, 'npm test')
  await h.until(() => !document.querySelector('.reply-bar').hidden, 'the reply bar')
  h.check(
    await h.js(() => document.querySelector('.reply-bar__text .code')?.textContent === 'npm test'),
    'the Replying-to bar writes the code as a chip'
  )
  await h.type(INPUT, 'nice')
  await h.js((sel) => document.querySelector(sel).requestSubmit(), FORM)
  const quote = await h.until(() => {
    const quote = [...document.querySelectorAll('#pane-chat .bubble .quote__text')].find((el) =>
      el.querySelector('.code')
    )
    if (!quote) return null
    return {
      code: quote.querySelector('.code').textContent,
      font: window.getComputedStyle(quote.querySelector('.code')).fontFamily
    }
  }, 'the reply with its quote')
  h.check(
    quote.code === 'npm test' && quote.font.includes('JetBrains Mono'),
    'the quote shows the code in monospace'
  )
  await h.js((code) => {
    const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
      (el) => el.textContent === code
    )
    pre.scrollIntoView({ block: 'center' })
  }, JS)
  await h.shot('theirs')
}

async function arabic(h) {
  // Arabic: the window right to left, the blocks left to right
  await h.js(() => {
    const settings = JSON.parse(localStorage.getItem('capy:settings') || '{}')
    localStorage.setItem(
      'capy:settings',
      JSON.stringify({ ...settings, language: 'ar', languageAuto: false })
    )
    location.reload()
  })
  await h.sleep(1500)
  await h.booted()
  await install(h)
  await h.until(
    (code) => window.blocks().some((block) => block.code === code),
    'the room again, in Arabic',
    { ms: 60000, args: [JS] }
  )
  const ar = await h.js((code) => {
    const block = window.blocks().find((one) => one.code === code)
    const pre = [...document.querySelectorAll('#pane-chat .code-block__pre')].find(
      (el) => el.textContent === code
    )
    pre.scrollIntoView({ block: 'center' })
    const box = pre.closest('.code-block')
    const lang = box.querySelector('.code-block__lang').getBoundingClientRect()
    const copy = box.querySelector('.code-block__copy').getBoundingClientRect()
    return {
      page: document.documentElement.dir,
      block,
      labelLeft: lang.left < copy.left,
      textLeft: pre.getBoundingClientRect().left <= box.getBoundingClientRect().left + 14
    }
  }, JS)
  h.check(ar.page === 'rtl', 'the window is right to left')
  h.check(ar.block.dir === 'ltr' && ar.block.code === JS, 'the block stays left to right, as sent')
  h.check(ar.labelLeft && ar.textLeft, 'its language on the left, its code from the left')
  await h.shot('arabic')

  // His composer, in a block: the Arabic line from the right, the code from the left. Each
  // line is measured from the edges the field's text runs between: inside the textarea's
  // padding (8px on each side), which the mirror takes too (codeinput.js)
  await draft(h, DRAFT_AR)
  const lines = await h.js((form) => {
    const rows = [...document.querySelectorAll(`${form} .composer__mirror > div`)]
    const input = document.querySelector(`${form} textarea.composer__input`)
    const box = input.getBoundingClientRect()
    const style = window.getComputedStyle(input)
    const left = box.left + input.clientLeft
    const field = {
      left: left + parseFloat(style.paddingLeft),
      right: left + input.clientWidth - parseFloat(style.paddingRight)
    }
    // an empty line has no text to place
    return rows
      .filter((row) => row.textContent !== '')
      .map((row) => {
        const range = document.createRange()
        range.selectNodeContents(row)
        const text = range.getBoundingClientRect()
        return { right: field.right - text.right, left: text.left - field.left }
      })
  }, FORM)
  h.check(
    lines.length === 5 &&
      Math.abs(lines[0].right) < 4 &&
      lines.slice(1).every((line) => Math.abs(line.left) < 4),
    `the Arabic line reads from the right, the fence and the code from the left (${JSON.stringify(lines)})`
  )
  h.check(
    await h.js((form) => {
      const input = document.querySelector(`${form} textarea.composer__input`)
      return input.offsetWidth === input.clientWidth
    }, FORM),
    'a draft that fits shows no scrollbar'
  )
  const state = await composerState(h)
  h.check(state.code && state.hint && state.aligned, 'in code, the hint in Arabic')
  await h.shot('arabic-composer')
  await h.type(INPUT, '')
  h.signal('bruno-done')
}

module.exports = { bruno }
