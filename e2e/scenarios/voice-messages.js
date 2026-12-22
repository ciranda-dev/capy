const pair = require('../lib/pair')

const ROOM = (h) => `Voice ${h.tag}`
const AFTER = 'Sent after the cancelled one'
const RECORD_MS = 7000
const MIC = '#pane-chat form.composer button.composer__action'
const VOICE_THEIRS = '#pane-chat .bubble--voice:not(.bubble--mine) .voice'
const VOICE_MINE = '#pane-chat .bubble--voice.bubble--mine .voice'

module.exports = {
  order: 40,
  plan: [['a', 'b'], ['a-again']],
  timeout: 1500000,
  speech: { a: 'ana' },
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()

      await record(h)
      await h.sleep(RECORD_MS)
      await h.expect(
        () => /^0:0[5-9]$/.test(document.querySelector('.voice-rec__time')?.textContent),
        'the recording bar counts the seconds'
      )
      await h.expect(() => {
        const bars = [...document.querySelectorAll('.voice-rec__live i')]
        return bars.some((bar) => Number(bar.style.getPropertyValue('--bar')) > 0.2)
      }, 'the recording bar shows the voice level')
      await h.clickSelector(MIC)
      await h.expect(
        (sel) => {
          const bar = document.querySelector(sel).closest('form').querySelector('.voice-rec')
          return bar.classList.contains('is-review') && !bar.hidden
        },
        'it stops into its review, unsent',
        { args: [MIC] }
      )
      h.check((h.worker.counts['clip-started'] || 0) === 0, 'nothing went before Send')
      await h.expect(
        (sel) => document.querySelector(sel)?.getAttribute('aria-label') === 'Send voice message',
        'the round button is Send now',
        { args: [MIC] }
      )
      await h.clickSelector(MIC)
      await h.until(
        (sel) =>
          !document.querySelector(sel)?.closest('form').classList.contains('composer--voice'),
        'the recording bar to close',
        { args: [MIC] }
      )
      await h.expect(
        (sel) => document.querySelectorAll(sel + '.is-ready').length === 1,
        'my voice message is in the room, ready to play',
        { ms: 60000, args: [VOICE_MINE] }
      )
      h.check((h.worker.counts['clip-started'] || 0) === 1, 'one recording went to the worker')
      const sent = await h.waitMessage(
        'clip',
        (message) => message.done && message.meta && message.fragments.length > 0,
        60000,
        'my voice message, done'
      )
      h.check(
        sent.fragments.length >= 4,
        `it went as recorded: the recorder's piece a second (${sent.fragments.length})`
      )
      h.check(
        sent.meta.duration >= 5000 &&
          sent.meta.duration <= 9500 &&
          sent.meta.waveform.length === 48,
        `with the length it was recorded (${sent.meta.duration} ms) and a 48-bar waveform`
      )

      await record(h)
      await h.sleep(1500)
      await h.key('#pane-chat form.composer', 'Escape')
      await h.expect(() => {
        const form = document.querySelector('#pane-chat form.composer')
        return (
          !form.classList.contains('composer--voice') && form.querySelector('.voice-rec').hidden
        )
      }, 'Esc cancels the recording')
      await h.sleep(2000)
      h.check((h.worker.counts['clip-started'] || 0) === 1, 'the cancelled recording sent nothing')
      await h.expect(
        (sel) => document.querySelectorAll(sel).length === 1,
        'still one voice message here',
        { args: [VOICE_MINE] }
      )
      await h.sendMessage(AFTER)
      h.signal('sent')
      await h.untilFile('b-done', 1380000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.untilFile('sent', 240000)
      await h.focus()
      await h.expect(
        (sel) => !!document.querySelector(sel + '.is-ready'),
        "ana's voice message shows, ready to play",
        { ms: 120000, args: [VOICE_THEIRS] }
      )
      await h.expectMessage(AFTER, 60000)
      await h.expect(
        () => document.querySelectorAll('#pane-chat .bubble--voice').length === 1,
        'the recording ana cancelled never came'
      )
      const bars = await h.js((sel) => {
        return [...document.querySelectorAll(sel + ' .voice__wave i')].map((bar) =>
          Number(bar.style.getPropertyValue('--bar'))
        )
      }, VOICE_THEIRS)
      h.check(
        bars.length === 48 && Math.max(...bars) === 1 && new Set(bars).size > 8,
        `the bubble draws a waveform (${new Set(bars).size} heights)`
      )
      const length = await h.js(
        (sel) => document.querySelector(sel + ' .voice__time').textContent,
        VOICE_THEIRS
      )
      h.check(/^0:0[5-9]$/.test(length), `the bubble shows its length (${length})`)

      await h.clickSelector(VOICE_THEIRS + ' .voice__play')
      const started = await h.expect(
        (sel) => {
          const audio = document.querySelector(sel + ' audio')
          return audio && !audio.paused && audio.currentTime > 0.5 ? audio.currentTime : null
        },
        'it plays (the audio time goes on)',
        { ms: 30000, args: [VOICE_THEIRS] }
      )
      h.log(`playing at ${started.toFixed(2)}s`)

      await h.clickSelector(VOICE_THEIRS + ' .voice__speed')
      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .voice__speed').textContent === '1.5×' &&
          document.querySelector(sel + ' audio').playbackRate === 1.5,
        'the speed goes to 1.5×',
        { args: [VOICE_THEIRS] }
      )

      await h.clickSelector(VOICE_THEIRS + ' .voice__play')
      await h.until(
        (sel) => document.querySelector(sel + ' audio').paused,
        'the voice message to pause',
        { args: [VOICE_THEIRS] }
      )
      await pair.mouse(h, VOICE_THEIRS + ' .voice__wave', { fx: 0.7 })
      const seeked = await h.expect(
        (sel) => {
          const audio = document.querySelector(sel + ' audio')
          const length = audio.duration
          if (!Number.isFinite(length) || audio.paused) return null
          return audio.currentTime >= length * 0.62 && audio.playbackRate === 1.5
            ? { at: audio.currentTime, length }
            : null
        },
        'a tap on the waveform seeks there and plays at 1.5×',
        { ms: 10000, every: 50, args: [VOICE_THEIRS] }
      )
      h.log(`seeked to ${seeked.at.toFixed(2)}s of ${seeked.length.toFixed(2)}s`)
      await h.until(
        (sel) => document.querySelector(sel + ' audio').paused,
        'the voice message to play to its end',
        { ms: 15000, args: [VOICE_THEIRS] }
      )

      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .voice__transcribe')?.textContent === 'Show transcript',
        'the voice message transcribes by itself, on this computer',
        { ms: 300000, every: 1000, args: [VOICE_THEIRS] }
      )
      await h.clickSelector(VOICE_THEIRS + ' .voice__transcribe')
      const text = await h.expect(
        (sel) => {
          const el = document.querySelector(sel + ' .voice__text')
          return el && el.dataset.state === 'done' && !el.classList.contains('is-quiet')
            ? el.textContent
            : null
        },
        'Show transcript gives the words',
        { ms: 300000, every: 1000, args: [VOICE_THEIRS] }
      )
      h.log(`transcript: ${text}`)
      h.check(/release|planning|everyone|joining|thanks/i.test(text), 'the words are what ana said')

      const label = (sel) =>
        h.js((s) => {
          const el = document.querySelector(s + ' .voice__transcribe')
          const words = document.querySelector(s + ' .voice__text')
          return {
            label: el.hidden ? null : el.textContent,
            open: !words.hidden,
            text: words.textContent
          }
        }, sel)
      let now = await label(VOICE_THEIRS)
      h.check(
        now.label === 'Hide transcript' && now.open,
        `the words are open, the button says Hide (${now.label})`
      )
      await h.clickSelector(VOICE_THEIRS + ' .voice__transcribe')
      now = await label(VOICE_THEIRS)
      h.check(now.label === 'Show transcript' && !now.open, `Hide closes them (${now.label})`)
      await h.clickSelector(VOICE_THEIRS + ' .voice__transcribe')
      now = await label(VOICE_THEIRS)
      h.check(
        now.label === 'Hide transcript' && now.open && now.text === text,
        'Show opens the same words again, with no second run'
      )
      await searchVoice(h, text)
      h.signal('b-done')
    },

    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      await h.focus()
      await h.expectMessage(AFTER, 60000)
      await h.expect(
        (sel) => document.querySelectorAll(sel + '.is-ready').length === 1,
        'the voice message is still there after the restart',
        { ms: 60000, args: [VOICE_MINE] }
      )
      const length = await h.js(
        (sel) => document.querySelector(sel + ' .voice__time').textContent,
        VOICE_MINE
      )
      h.check(/^0:0[5-9]$/.test(length), `with its length (${length})`)
      await h.clickSelector(VOICE_MINE + ' .voice__play')
      await h.expect(
        (sel) => {
          const audio = document.querySelector(sel + ' audio')
          return audio && !audio.paused && audio.currentTime > 0.5
        },
        'it still plays',
        { ms: 30000, args: [VOICE_MINE] }
      )
    }
  }
}

async function searchVoice(h, text) {
  const word = text.match(/\p{L}{5,}/u)?.[0] || text.trim().split(/\s+/)[0]
  await h.until(() => {
    const button = document.querySelector(
      '#pane-chat .chat-header button[aria-label="Search and ask"]'
    )
    if (button?.getAttribute('aria-pressed') !== 'true') button?.click()
    return !document.querySelector('#pane-chat aside.ask')?.hidden
  }, 'the Search & ask panel')
  await h.type('#pane-chat aside.ask .ask__input', word)
  await h.expect(
    () =>
      [...document.querySelectorAll('#pane-chat aside.ask .ask-hit')].some((el) =>
        /Voice message/.test(el.querySelector('.ask-hit__who')?.textContent)
      ),
    `search finds the voice message by "${word}", its kind named`,
    30000
  )
  await h.js(() =>
    [...document.querySelectorAll('#pane-chat aside.ask .ask-hit')]
      .find((el) => /Voice message/.test(el.querySelector('.ask-hit__who')?.textContent))
      .click()
  )
  await h.expect(
    () => !!document.querySelector('#pane-chat .bubble--voice.bubble--flash'),
    'the result opens the voice message'
  )

  await h.click('Read and accept', { within: '#pane-chat aside.ask .ask__status' })
  await h.click('Accept', { within: 'dialog.terms-modal' })
  await h.expect(
    () =>
      /Voice messages and pictures ready to ask about/.test(
        document.querySelector('#pane-chat aside.ask .ask__status')?.textContent
      ),
    'the voice message is indexed on this computer',
    300000
  )
  await h.type('#pane-chat aside.ask .ask__input', `What did ana say about ${word}?`)
  await h.js(() => document.querySelector('#pane-chat aside.ask .ask__form').requestSubmit())
  const where = await h.expect(
    () => {
      const card = document.querySelector('#pane-chat aside.ask .ask-answer')
      if (!card?.querySelector('.ask-answer__foot')) return null
      const source = [...card.querySelectorAll('.ask-source')].find((el) =>
        /Voice message/.test(el.querySelector('.ask-source__where')?.textContent)
      )
      return source ? source.querySelector('.ask-source__where').textContent : null
    },
    'Ask answers from the voice message and names it as its source',
    300000
  )
  h.log(`source: ${where}`)
  await h.js(() => {
    document.querySelector('#pane-chat .bubble--voice')?.classList.remove('bubble--flash')
    ;[...document.querySelectorAll('#pane-chat aside.ask .ask-source')]
      .find((el) => /Voice message/.test(el.querySelector('.ask-source__where')?.textContent))
      .click()
  })
  await h.expect(
    () => !!document.querySelector('#pane-chat .bubble--voice.bubble--flash'),
    'the source opens the voice message'
  )
}

async function record(h) {
  await h.until(
    (sel) => document.querySelector(sel)?.getAttribute('aria-label') === 'Record voice message',
    'the mic button',
    { args: [MIC] }
  )
  await h.clickSelector(MIC)
  await h.expect(
    (sel) => {
      const form = document.querySelector(sel).closest('form')
      return form.classList.contains('composer--voice') && !form.querySelector('.voice-rec').hidden
    },
    'the mic starts a recording',
    { args: [MIC] }
  )
}
