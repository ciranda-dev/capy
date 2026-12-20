const pair = require('../lib/pair')

const ROOM = (h) => `Replay ${h.tag}`
const TEXT = 'Good point about the pricing here'
const SAID = [
  [1000, 'Welcome to the review of the beta'],
  [4000, 'The pricing for the beta goes up twenty percent'],
  [7000, 'We ship on Friday']
]
const PANE = '#pane-notes'
const ITEMS = `${PANE} .call-comment`

module.exports = {
  order: 99,
  plan: [['a', 'b']],
  timeout: 600000,
  speech: { a: 'ana', b: 'bruno' },
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h), `Ana ${h.tag}`)
      await h.startCall()
      await h.click('Record the call', { within: '#pane', timeout: 60000 })
      await h.waitMessage('recording-started', () => true, 30000, 'the recording started')
      await talk(h, SAID)
      await h.sleep(9000)
      await h.click('Stop recording', { within: '#pane', timeout: 30000 })
      await h.expect(
        () => !!document.querySelector('.modal-dialog[aria-label="Your call recording"]'),
        'the recording is offered'
      )
      await h.click('Send to the room')
      await h.waitMessage(
        'files-added',
        () => true,
        120000,
        'the recording is a message of the room'
      )
      const sent = h.worker.messages.filter((m) => m.type === 'recording-ended').at(-1)
      h.check(sent?.callId && Number.isInteger(sent.offset), 'it knows its call and its offset')
      await h.leaveCall()
      h.signal('a-sent', { offset: sent.offset })

      await h.untilFile('b-commented', 300000)
      const card = await h.expect(
        () => {
          const line = document.querySelector('#pane-chat .call-card__comments')
          return line && /3 comments on the call/.test(line.textContent) ? line.textContent : null
        },
        'the call’s card says how many comments came',
        120000
      )
      h.check(/New$/.test(card), `and that they are new (${card})`)
      h.check(
        await h.js(() => !document.querySelector('#pane-chat .bubble--voice')),
        'the voice comment is not in the room’s chat'
      )
      await shot(h, 'a-card')
      await h.clickSelector('#pane-chat .call-card__comments')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
      await h.expect(
        (items) => document.querySelectorAll(items).length === 3,
        'the three comments, in the call’s order',
        { args: [ITEMS], ms: 60000 }
      )
      const order = await h.js(
        (items) =>
          [...document.querySelectorAll(items)].map((item) =>
            item.querySelector('.voice')
              ? 'voice'
              : item.querySelector('.call-comment__text').textContent.slice(0, 10)
          ),
        ITEMS
      )
      h.check(order.indexOf('voice') === 0, `by moment: the voice one first (${order.join(', ')})`)
      await h.expect(
        (pane) => document.querySelectorAll(`${pane} .call-comments__marker`).length >= 2,
        'a marker on the line at each commented moment',
        { args: [PANE] }
      )
      await playable(h)
      await shot(h, 'a-comments', `${PANE} .call-comments__list-box`)

      const { offset } = JSON.parse(await h.untilFile('a-sent'))
      const moment = await h.js(
        (items, text) => {
          const item = [...document.querySelectorAll(items)].find(
            (one) => one.querySelector('.call-comment__text')?.textContent === text
          )
          item.querySelector('.call-comment__moment').click()
          return Number(item.dataset.moment)
        },
        ITEMS,
        TEXT
      )
      await h.expect(
        (pane, want) => {
          const video = document.querySelector(`${pane} .call-comments__video`)
          return video && Math.abs(video.currentTime - want) < 1.2
        },
        'the recording is at the comment’s moment',
        { args: [PANE, Math.max(0, (moment - offset) / 1000)] }
      )
      await shot(h, 'a-seek')
      await h.js((pane) => document.querySelector(`${pane} .call-comments__video`)?.pause(), PANE)

      await h.until(
        (pane) => document.querySelector(`${pane} .call-comment .voice.is-ready`),
        'the voice comment is here',
        { args: [PANE], ms: 120000 }
      )
      await h.clickSelector(`${PANE} .call-comment .voice__play`)
      await h.expect(
        (pane) => document.querySelector(`${pane} .call-comment .voice.is-playing`),
        'it plays',
        { args: [PANE] }
      )
      await shot(h, 'a-voice-playing', `${PANE} .call-comments__list-box`)

      await h.js((items) => {
        const long = [...document.querySelectorAll(items)].find(
          (item) => item.querySelector('.call-comment__text')?.textContent.length > 200
        )
        long.querySelector('.call-comment__delete').click()
      }, ITEMS)
      await h.click('Delete', { within: '.modal-dialog' })
      await h.expect(
        (items) => document.querySelectorAll(items).length === 2,
        'the owner deleted it',
        { args: [ITEMS], ms: 60000 }
      )
      await shot(h, 'a-deleted', `${PANE} .call-comments__list-box`)
      h.signal('a-deleted')

      await look(h, { language: 'ar' })
      await h.until(() => document.documentElement.dir === 'rtl', 'right to left')
      await shot(h, 'a-comments-ar', `${PANE} .call-comments__list-box`)
      await look(h, { language: 'en' })
      await h.until(() => document.documentElement.dir === 'ltr', 'left to right')
      await look(h, { theme: 'light' })
      await shot(h, 'a-comments-light')
      await look(h, { theme: 'dark' })
      const size = h.win.getContentSize()
      h.win.setContentSize(760, 600)
      await h.sleep(600)
      await shot(h, 'a-comments-small')
      h.win.setContentSize(size[0], size[1])
    },

    async b(h) {
      await pair.guest(h, ROOM(h), `Bruno ${h.tag}`)
      await h.untilFile('a-sent', 300000)
      await h.clickSelector('#pane-chat .call-card__open', { timeout: 120000 })
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
      await notesTab(h, 'Comments')
      await h.expect(
        (pane) => document.querySelector(`${pane} .call-comments__empty`),
        'nothing commented yet',
        { args: [PANE], ms: 60000 }
      )
      await playable(h)
      await shot(h, 'b-comments-empty')

      await h.js((pane) => {
        const video = document.querySelector(`${pane} .call-comments__video`)
        video.currentTime = 3
        video.dispatchEvent(new window.Event('seeked'))
      }, PANE)
      const title = await h.expect(
        (pane) => {
          const text = document.querySelector(`${pane} .call-comments__add`)?.textContent || ''
          return /Add a comment at 0:0[3-9]/.test(text) ? text : null
        },
        'the composer takes the recording’s moment',
        { args: [PANE] }
      )
      h.log(title)
      await h.type(`${PANE} .call-comments__input`, TEXT)
      await shot(h, 'b-comment-moment')
      await h.click('Comment', { within: `${PANE} .call-comments__composer` })
      await h.expect(
        (items, text) =>
          [...document.querySelectorAll(items)].some(
            (item) => item.querySelector('.call-comment__text')?.textContent === text
          ),
        'his comment, in the list',
        { args: [ITEMS, TEXT], ms: 60000 }
      )
      await shot(h, 'b-comment-text', `${PANE} .call-comments__list-box`)

      await h.type(`${PANE} .call-comments__input`, 'x'.repeat(2010))
      await h.expect(
        (pane) => /over the limit/.test(document.querySelector(`${pane} .limit-note`)?.textContent),
        'a comment too long says so',
        { args: [PANE] }
      )
      await h.click('Comment', { within: `${PANE} .call-comments__composer` })
      await h.sleep(800)
      h.check(
        (await h.js((items) => document.querySelectorAll(items).length, ITEMS)) === 1,
        'and is not sent'
      )
      await shot(h, 'b-comment-too-long', `${PANE} .call-comments__composer`)
      const long = Array.from(
        { length: 6 },
        (_, i) => `Line ${i + 1}: ` + 'a long thought '.repeat(8)
      ).join('\n')
      await h.type(`${PANE} .call-comments__input`, long)
      await h.click('Comment', { within: `${PANE} .call-comments__composer` })
      await h.expect(
        (items) => document.querySelectorAll(items).length === 2,
        'a long comment, whole',
        { args: [ITEMS], ms: 60000 }
      )

      await notesTab(h, 'Transcript')
      const line = await h.until(
        (pane) => document.querySelector(`${pane} .notes-turn__time`)?.textContent,
        'the transcript’s first line',
        { args: [PANE] }
      )
      await h.clickSelector(`${PANE} .notes__comment-line`)
      await h.until(
        (pane) =>
          document.querySelector(`${pane} .notes__tab.is-on`)?.textContent.startsWith('Comments'),
        'the Comments tab, from the transcript',
        { args: [PANE] }
      )
      await h.expect(
        (pane, time) =>
          document.querySelector(`${pane} .call-comments__add`)?.textContent ===
          `Add a comment at ${time}`,
        `at the line’s moment (${line})`,
        { args: [PANE, line] }
      )
      await h.click('Record a voice comment', { within: PANE })
      await h.expect(
        (pane) => document.querySelector(`${pane} .call-comments__rec`),
        'it records',
        { args: [PANE] }
      )
      await h.sleep(2500)
      await shot(h, 'b-voice-recording', `${PANE} .call-comments__composer`)
      await h.click('Stop recording', { within: PANE })
      await h.expect(
        (pane) => document.querySelector(`${pane} .call-comments__review`),
        'he can listen to it first',
        { args: [PANE] }
      )
      await shot(h, 'b-voice-review', `${PANE} .call-comments__composer`)
      await h.click('Send voice comment', { within: PANE })
      await h.expect(
        (items) =>
          document.querySelectorAll(items).length === 3 &&
          [...document.querySelectorAll(items)].some((item) => item.querySelector('.voice')),
        'his voice comment, in the list',
        { args: [ITEMS], ms: 120000 }
      )
      await shot(h, 'b-comments-both', `${PANE} .call-comments__list-box`)
      await notesTab(h, 'Transcript')
      await h.expect(
        (pane) => document.querySelectorAll(`${pane} .notes-mark--comment`).length === 3,
        'each comment is a mark in the transcript, at its moment',
        { args: [PANE] }
      )
      await shot(h, 'b-transcript-marks')
      h.check(
        !h.worker.messages.some(
          (m) => m.type === 'error' && /call-comment|clip-start/.test(m.request || '')
        ),
        'no comment was refused'
      )
      h.signal('b-commented')
      await h.untilFile('a-deleted', 300000)
      await notesTab(h, 'Comments')
      await h.expect(
        (items) => document.querySelectorAll(items).length === 2,
        'the owner’s delete is here too',
        { args: [ITEMS], ms: 60000 }
      )
    }
  }
}

async function playable(h) {
  await h.until(
    (pane) => {
      const download = document.querySelector(`${pane} .call-comments__player-wait button`)
      download?.click()
      const video = document.querySelector(`${pane} .call-comments__video`)
      return video && video.readyState >= 1
    },
    'the recording of the call plays here',
    { args: [PANE], ms: 120000, every: 1000 }
  )
}

async function talk(h, script) {
  const call = h.worker.messages.filter((m) => m.type === 'call' && m.callId).at(-1)
  await h.js(
    async (roomId, callId, lines) => {
      const bus = await import('./js/bus.js')
      for (const [startMs, text] of lines) {
        bus.send('add-segment', {
          roomId,
          callId,
          startMs,
          endMs: startMs + 2500,
          text,
          lang: 'en'
        })
      }
    },
    call.roomId,
    call.callId,
    script
  )
}

async function notesTab(h, label) {
  await h.until(
    (want) => {
      const tab = [...document.querySelectorAll('#pane-notes .notes__tab')].find((el) =>
        el.textContent.startsWith(want)
      )
      tab?.click()
      return tab?.classList.contains('is-on')
    },
    `the notes' ${label} tab`,
    { args: [label], ms: 120000, every: 500 }
  )
}

async function look(h, { language, theme }) {
  await h.js(
    async (code, shade) => {
      const settings = await import('./js/settings.js')
      if (code) settings.set('language', code)
      if (shade) {
        settings.set('theme', shade)
        window.dispatchEvent(new window.Event('capy:look'))
      }
    },
    language || null,
    theme || null
  )
  await h.sleep(500)
}

async function shot(h, name, at = null) {
  if (at) {
    await h.js((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'start' }), at)
  }
  await h.sleep(600)
  await h.shot(name)
}
