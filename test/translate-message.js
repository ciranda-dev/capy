const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = '7'.repeat(64)
const SECURE = '8'.repeat(64)
const NOW = Date.now()
const id = (n) => '00176000000000' + n + '-0a0b0c0d'

async function start(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({
    type: 'rooms',
    rooms: [
      { id: ROOM, name: 'Team', invite: 'i'.repeat(106), info: { at: 2 } },
      {
        id: SECURE,
        name: 'Quiet',
        invite: 'j'.repeat(106),
        info: { at: 1 },
        secure: { capacity: 2 }
      }
    ]
  })
  for (const roomId of [ROOM, SECURE]) {
    app.frame({
      type: 'members',
      roomId,
      members: [
        { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true },
        { key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true }
      ]
    })
  }
  await app.settle(40)
  const encoder = new TextEncoder()
  const ai = (message) => app.ipc.ai(encoder.encode(JSON.stringify(message)))
  const toAi = (kind) =>
    app.ipc.sent
      .filter(({ worker }) => worker === '/workers/qvac.js')
      .map(({ data }) => {
        try {
          return JSON.parse(typeof data === 'string' ? data : Buffer.from(data).toString())
        } catch {
          return null
        }
      })
      .filter((message) => message?.t === kind)
  const q = (selector) => document.querySelector(selector)
  const bubble = (n) =>
    [...document.querySelectorAll('#pane-chat .messages .bubble')].find(
      (b) => b.dataset.id === id(n)
    )
  const more = async (n) => {
    q('#pane-chat .messages').dispatchEvent({ type: 'mouseover', target: bubble(n) })
    q('#pane-chat .bubble-actions [aria-label="More"]').click()
    await app.settle(10)
    return [...document.querySelectorAll('.menu .menu__item')]
  }
  const label = (row) => row.querySelector('.menu__label')?.textContent
  const pick = async (n, name) => {
    const row = (await more(n)).find((item) => label(item) === name)
    row.click()
    await app.settle(10)
    return row
  }
  return { app, ai, toAi, q, bubble, more, label, pick }
}

test(
  'a message translated on this computer, its states, and none in a secure room',
  { skip: isBare },
  async (t) => {
    const c = await start(t)
    const { app, ai, toAi, q } = c
    const said = {
      id: id(1),
      from: BO,
      at: NOW - 60000,
      sealed: true,
      text: 'Vamos lançar primeiro, @Ana. O link fica `capy://join`',
      mentions: [{ key: ME, start: 23, end: 27 }]
    }
    app.frame({ type: 'messages', roomId: ROOM, messages: [said] })
    await app.settle(40)

    let rows = (await c.more(1)).map(c.label)
    const at = rows.indexOf('Translate')
    t.ok(at > rows.indexOf('Pin'), 'Translate after Pin')
    t.ok(rows.indexOf('Copy text') === -1 || at < rows.indexOf('Copy text'), 'and before Copy text')
    ;[...document.querySelectorAll('.menu .menu__item')][at].click()
    await app.settle(10)
    const asked = toAi('translate-message')
    t.is(asked.length, 1, 'the AI worker is asked')
    t.is(asked[0].text, said.text, 'the message as it is, code and all')
    t.is(asked[0].to, 'en', 'into the app’s language')
    t.is(asked[0].secure, false, 'saying it isn’t a secure room')
    t.alike(asked[0].mentions, [{ start: 23, end: 27 }], 'its @name’s range, never whom it names')
    const foot = () => c.bubble(1).querySelector('.bubble__translation-foot')
    t.is(foot().textContent, 'Translating on this computer…')
    t.is(foot().getAttribute('role'), 'status')
    t.is(
      c.bubble(1).querySelector('.bubble__translation').getAttribute('aria-label'),
      'Translation'
    )

    ai({
      t: 'message-translated',
      id: asked[0].id,
      text: 'Let’s ship first, @Ana. The link stays `capy://join`',
      from: 'pt',
      to: 'en',
      via: 'bergamot',
      models: ['BERGAMOT_PT_EN']
    })
    await app.settle(20)
    const translated = c.bubble(1).querySelector('.bubble__translated')
    t.ok(translated, 'the translation under the text')
    t.is(translated.getAttribute('dir'), 'auto')
    t.ok(translated.textContent.includes('Let’s ship first'))
    t.ok(translated.querySelector('.mention'), 'the same people lit')
    t.ok(translated.querySelector('.code'), 'its code drawn as code')
    t.ok(
      c.bubble(1).querySelector('.bubble__text').textContent.includes('Vamos'),
      'the original above'
    )
    t.ok(foot().textContent.includes('Translated on this computer · from Português'))
    const toggle = foot().querySelector('.bubble__translation-toggle')
    t.is(toggle.textContent, 'Show original')
    t.is(toggle.getAttribute('aria-pressed'), 'false')
    toggle.click()
    await app.settle(10)
    t.absent(c.bubble(1).querySelector('.bubble__translated'), 'Show original folds it to its foot')
    t.is(foot().querySelector('.bubble__translation-toggle').textContent, 'Show translation')
    t.is(foot().querySelector('.bubble__translation-toggle').getAttribute('aria-pressed'), 'true')

    rows = await c.more(1)
    t.ok(rows.some((row) => c.label(row) === 'Hide translation'))
    const to = rows.find((row) => c.label(row) === 'Translate to…')
    t.is(to.getAttribute('aria-haspopup'), 'menu')
    to.click()
    await app.settle(10)
    const list = q('.menu.menu--scroll')
    t.ok(list, 'the languages')
    t.is(list.querySelector('.menu__heading').textContent, 'Translate to')
    const languages = [...list.querySelectorAll('.menu__item')]
    t.is(languages[0].getAttribute('role'), 'menuitemradio')
    const english = languages.find((row) => c.label(row) === 'English')
    t.is(english.getAttribute('aria-checked'), 'true', 'the one in use')
    languages.find((row) => c.label(row) === 'Español').click()
    await app.settle(10)
    const again = toAi('translate-message').at(-1)
    t.is(again.to, 'es', 'picked: this message goes into it')
    const settings = await app.load('js/settings.js')
    t.is(settings.get('translateTo'), 'es', 'and so do the next ones, on this device')

    ai({
      t: 'error',
      id: again.id,
      message: 'No translation model on this computer',
      code: 'no-model',
      models: ['BERGAMOT_EN_ES']
    })
    await app.settle(20)
    t.is(
      foot().querySelector('span').textContent,
      'To translate to Español, download its model in Settings → Notes & AI.'
    )
    t.ok(foot().querySelector('button').textContent === 'Open Settings')
    t.is(toAi('nmt-load').length, 0, 'nothing downloads by itself')

    await c.pick(1, 'Hide translation')
    t.absent(c.bubble(1).querySelector('.bubble__translation'), 'Hide translation takes it away')
    await c.pick(1, 'Translate')
    ai({
      t: 'error',
      id: toAi('translate-message').at(-1).id,
      message: 'Capy couldn’t tell which language this message is in',
      code: 'language'
    })
    await app.settle(20)
    t.ok(foot().textContent.startsWith("Couldn't tell what language this is."))
    foot().querySelector('button').click()
    await app.settle(10)
    t.is(q('.menu.menu--scroll .menu__heading').textContent, 'This message is in')
    ;[...q('.menu.menu--scroll').querySelectorAll('.menu__item')]
      .find((row) => c.label(row) === 'Português')
      .click()
    await app.settle(10)
    const told = toAi('translate-message').at(-1)
    t.is(told.from, 'pt', 'for this message alone')
    t.is(told.to, 'es')
    ai({
      t: 'error',
      id: told.id,
      message: 'There is nothing to translate in this message',
      code: 'empty'
    })
    await app.settle(20)
    t.is(foot().textContent, 'Nothing to translate: this message is code, links or names.')

    app.frame({
      type: 'messages-changed',
      roomId: ROOM,
      messages: [{ ...said, text: 'Algo novo', mentions: [], edited: { at: NOW, n: 1 } }]
    })
    await app.settle(20)
    t.absent(c.bubble(1).querySelector('.bubble__translation'), 'an edit drops it')
    t.ok(
      (await c.more(1)).some((row) => c.label(row) === 'Translate'),
      'Translate is offered again'
    )

    const events = await app.load('js/events.js')
    events.emit('open-room', { roomId: SECURE })
    app.frame({ type: 'messages', roomId: SECURE, messages: [{ ...said, id: id(2) }] })
    await app.settle(40)
    t.absent(
      (await c.more(2)).some((row) => /Translat/.test(c.label(row) || '')),
      'none in a secure room'
    )
    t.is(app.uncaught.length, 0, 'nothing thrown')
  }
)

test(
  'Settings → Notes & AI lists the translation models, downloads and removes them',
  { skip: isBare },
  async (t) => {
    const c = await start(t)
    const { app, ai, toAi, q } = c
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'notes', intent: 'translation:BERGAMOT_PT_EN' })
    await app.settle(40)
    const status = toAi('nmt-status')
    t.is(status.length, 1, 'the worker is asked when the block shows')
    t.ok(status[0].models.includes('BERGAMOT_PT_EN'))
    t.ok(status[0].models.includes('BERGAMOT_ES_EN'))
    t.absent(status[0].models.includes('BERGAMOT_EN_EN'))
    const block = q('.ai-trans')
    t.ok(block.textContent.includes('Translation models'))
    t.ok(block.textContent.includes('Translate captions to'), 'the captions’ picker sits here now')
    t.ok(block.textContent.includes('Translate messages to'))
    t.ok(
      [...block.querySelectorAll('.ai-pair__status')].every(
        (line) => line.textContent === 'Checking…'
      ),
      'Checking… until the worker says'
    )
    ai({
      t: 'nmt-status',
      models: {
        BERGAMOT_PT_EN: { size: 36400000, cached: false },
        BERGAMOT_ES_EN: { size: 22500000, cached: true }
      }
    })
    await app.settle(20)
    const rows = () => [...block.querySelectorAll('.ai-pair')]
    t.alike(
      rows().map((row) => row.dataset.model),
      ['BERGAMOT_PT_EN', 'BERGAMOT_ES_EN'],
      'only what the registry has'
    )
    const row = (model) => rows().find((item) => item.dataset.model === model)
    t.is(
      row('BERGAMOT_PT_EN').querySelector('.ai-pair__name').textContent,
      'From Português, through English'
    )
    t.is(
      row('BERGAMOT_PT_EN').querySelector('.ai-pair__status').textContent,
      'Not downloaded · 36 MB'
    )
    t.ok(row('BERGAMOT_PT_EN').classList.contains('is-flash'), 'the row a message needs, flashed')
    t.is(row('BERGAMOT_ES_EN').querySelector('.ai-pair__status').textContent, 'Downloaded · 23 MB')
    const download = row('BERGAMOT_PT_EN').querySelector('button')
    t.is(download.getAttribute('aria-label'), 'Download the model from Português')
    download.click()
    await app.settle(10)
    t.alike(
      toAi('nmt-load').map((m) => m.model),
      ['BERGAMOT_PT_EN'],
      'on a click'
    )
    ai({
      t: 'progress',
      kind: 'nmt',
      model: 'BERGAMOT_PT_EN',
      percentage: 61,
      downloaded: 22e6,
      total: 36400000
    })
    await app.settle(10)
    t.is(
      row('BERGAMOT_PT_EN').querySelector('.ai-pair__status').textContent,
      'Downloading · 61% of 36 MB'
    )
    t.is(row('BERGAMOT_PT_EN').querySelector('button').textContent, 'Cancel')
    ai({ t: 'loaded', kind: 'nmt', model: 'BERGAMOT_PT_EN' })
    await app.settle(20)
    t.is(row('BERGAMOT_PT_EN').querySelector('.ai-pair__status').textContent, 'Downloaded · 36 MB')
    ai({ t: 'nmt-status', models: { BERGAMOT_PT_EN: { size: 36400000, cached: true } } })
    await app.settle(10)

    row('BERGAMOT_ES_EN').querySelector('button').click()
    await app.settle(10)
    t.alike(
      toAi('nmt-delete').map((m) => m.model),
      ['BERGAMOT_ES_EN'],
      'Remove, on a click'
    )
    ai({ t: 'nmt-status', models: { BERGAMOT_ES_EN: { size: 22500000, cached: false } } })
    await app.settle(20)
    t.is(
      row('BERGAMOT_ES_EN').querySelector('.ai-pair__status').textContent,
      'Not downloaded · 23 MB'
    )

    row('BERGAMOT_ES_EN').querySelector('button').click()
    await app.settle(10)
    ai({
      t: 'error',
      kind: 'nmt',
      model: 'BERGAMOT_ES_EN',
      message: 'Another translation model is downloading'
    })
    await app.settle(20)
    t.is(
      row('BERGAMOT_ES_EN').querySelector('.ai-pair__status').textContent,
      "Couldn't download it: Another translation model is downloading"
    )
    t.is(row('BERGAMOT_ES_EN').querySelector('button').textContent, 'Try again')
    t.is(app.uncaught.length, 0, 'nothing thrown')
  }
)

test(
  'a translation model on this computer says when it may not fit beside the transcription model',
  { skip: isBare },
  async (t) => {
    const c = await start(t)
    const { app, ai, toAi, q } = c
    const events = await app.load('js/events.js')
    const w = await app.load('js/ai.js')
    events.emit('open-settings', { tab: 'notes' })
    await app.settle(40)
    ai({
      t: 'status',
      asr: { model: 'WHISPER_BASE_Q8_0', downloaded: ['WHISPER_BASE_Q8_0'] },
      llm: { model: 'QWEN3_1_7B_INST_Q4', downloaded: [] },
      embed: { downloaded: [] },
      memory: 25769803776,
      fit: {}
    })
    await app.settle(20)
    t.absent(
      toAi('fit').some((m) => m.models.some((id) => id.startsWith('BERGAMOT_'))),
      'no translation model is asked before one is here'
    )
    ai({
      t: 'nmt-status',
      models: {
        BERGAMOT_PT_EN: { size: 36400000, cached: true },
        BERGAMOT_ES_EN: { size: 22500000, cached: false }
      }
    })
    await app.settle(20)
    const asked = toAi('fit').at(-1).models
    t.ok(asked.includes('BERGAMOT_PT_EN'), 'the one here is asked with the models shown')
    t.ok(asked.includes('WHISPER_BASE_Q8_0'))
    t.absent(asked.includes('BERGAMOT_ES_EN'), 'one not here is never asked')
    const asks = toAi('fit').length
    const tight = { verdict: 'tight', need: 3e9, needs: 'about', free: 2e9, beside: 'asr' }
    ai({
      t: 'status',
      asr: { model: 'WHISPER_BASE_Q8_0', downloaded: ['WHISPER_BASE_Q8_0'] },
      llm: { model: 'QWEN3_1_7B_INST_Q4', downloaded: [] },
      embed: { downloaded: [] },
      memory: 25769803776,
      fit: { BERGAMOT_PT_EN: tight, BERGAMOT_ES_EN: tight }
    })
    await app.settle(20)
    t.is(toAi('fit').length, asks, 'an answer asks nothing again')
    const row = (model) => q('.ai-trans .ai-pair[data-model="' + model + '"]')
    const warn = row('BERGAMOT_PT_EN').querySelector('.ai-pair__fit')
    t.is(warn.textContent, 'May not fit beside the transcription model')
    t.is(
      warn.title,
      'May not fit: needs about 3.0 GB, 2.0 GB of memory free',
      'the numbers under the pointer'
    )
    t.absent(row('BERGAMOT_ES_EN').querySelector('.ai-pair__fit'), 'not on a model not downloaded')
    w.keepFitsFresh(1e12)
    t.ok(
      toAi('fit').at(-1).models.includes('BERGAMOT_PT_EN'),
      'a call keeping its fits fresh asks the translation model too, so its row stays'
    )
    const checked = w.checkFit('WHISPER_SMALL_Q8_0', w.modelIds())
    const check = toAi('fit').at(-1)
    t.ok(check.models.includes('BERGAMOT_PT_EN'), 'and so does a check on a card')
    ai({ t: 'fitted', id: check.id })
    await checked
    ai({
      t: 'status',
      asr: { model: 'WHISPER_BASE_Q8_0', downloaded: ['WHISPER_BASE_Q8_0'] },
      llm: { model: 'QWEN3_1_7B_INST_Q4', downloaded: [] },
      embed: { downloaded: [] },
      memory: 25769803776,
      fit: { BERGAMOT_PT_EN: { verdict: 'too-large', need: null, free: 1e9 } }
    })
    await app.settle(20)
    t.is(
      row('BERGAMOT_PT_EN').querySelector('.ai-pair__fit').textContent,
      'May not fit: 1.0 GB of memory free',
      'too large alone: what QVAC measured free'
    )
    for (const fit of [{ verdict: 'fits', free: 2e9 }, { verdict: 'unknown' }]) {
      ai({
        t: 'status',
        asr: { model: 'WHISPER_BASE_Q8_0', downloaded: ['WHISPER_BASE_Q8_0'] },
        llm: { model: 'QWEN3_1_7B_INST_Q4', downloaded: [] },
        embed: { downloaded: [] },
        memory: 25769803776,
        fit: { BERGAMOT_PT_EN: fit }
      })
      await app.settle(20)
      t.absent(row('BERGAMOT_PT_EN').querySelector('.ai-pair__fit'), fit.verdict + ': no line')
    }
    const remove = row('BERGAMOT_PT_EN').querySelector('button')
    remove.focus()
    ai({
      t: 'status',
      asr: { model: 'WHISPER_BASE_Q8_0', downloaded: ['WHISPER_BASE_Q8_0'] },
      llm: { model: 'QWEN3_1_7B_INST_Q4', downloaded: [] },
      embed: { downloaded: [] },
      memory: 25769803776,
      fit: { BERGAMOT_PT_EN: { verdict: 'unknown' } }
    })
    await app.settle(20)
    t.is(document.activeElement, remove, 'a status with the same answers keeps the focus')
    remove.click()
    await app.settle(10)
    ai({ t: 'nmt-status', models: { BERGAMOT_PT_EN: { size: 36400000, cached: false } } })
    await app.settle(20)
    t.absent(
      toAi('fit').at(-1).models.includes('BERGAMOT_PT_EN'),
      'removed: asked again, without it'
    )
    t.is(app.uncaught.length, 0, 'nothing thrown')
  }
)
