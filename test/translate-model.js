// Translate a message (renderer/js/translate-model.js): which messages offer it, into which
// language, what each answer of the AI worker (workers/qvac.js translate-message) shows, which
// Bergamot models Settings lists, and the window's queue. It is an ES module with no imports, so it
// is read and evaluated here, as test/follow-plan.js does
const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'translate-model.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:function|const) (\w+)/gm)].map((m) => m[1])
const model = new Function(SOURCE + `\nreturn { ${names.join(', ')} }`)() // eslint-disable-line no-new-func

const LIST = [
  { id: 'en', label: 'English' },
  { id: 'pt', label: 'Português' },
  { id: 'es', label: 'Español' },
  { id: 'ar', label: 'العربية' }
]
const open = { id: 'r', secure: null }
const text = { id: 'm', text: 'Vamos lançar primeiro' }

test('Translate is offered on words someone wrote, never in a secure room', (t) => {
  const { translatable } = model
  t.ok(translatable(open, text))
  t.ok(translatable(open, { ...text, mine: true }), 'yours too')
  t.ok(translatable(open, { ...text, files: [{}] }), 'a caption is its text')
  t.absent(translatable({ ...open, secure: { capacity: 2 } }, text), 'a secure room has no AI')
  for (const [what, extra] of [
    ['deleted', { deleted: true }],
    ['locked', { locked: true }],
    ['refused', { refused: 'long' }],
    ['a sticker', { sticker: 'capy-wave' }],
    ['a voice message', { voice: true }],
    ['a video message', { clip: true }],
    ['a poll', { poll: { question: 'q' } }],
    ['a meeting', { meeting: { id: 'x' } }],
    ['a line', { left: true }],
    ['a rename', { renamed: 'R' }],
    ['a picture', { pictured: 'set' }],
    ['Ask to join', { asking: 'on' }],
    ['no words', { text: '   ' }],
    ['no text', { text: undefined }]
  ]) {
    t.absent(translatable(open, { ...text, ...extra }), what)
  }
  t.absent(translatable(null, text))
  t.absent(translatable(open, null))
})

test('the language: the one picked on this device, else the app’s', (t) => {
  const { targetOf, baseOf, languageName } = model
  t.is(targetOf('', 'pt-BR'), 'pt')
  t.is(targetOf('es', 'pt-BR'), 'es')
  t.is(targetOf('', 'ar'), 'ar')
  t.is(targetOf(undefined, undefined), 'en')
  t.is(baseOf('pt_BR'), 'pt')
  t.is(baseOf('not a code!'), '')
  t.is(languageName('pt', LIST), 'Português', 'as the app names it, in its own script')
  t.is(languageName('pt-BR', LIST), 'Português')
  t.is(languageName('ar', LIST), 'العربية')
  t.ok(languageName('gl', LIST).length > 0, 'one the list doesn’t have: what Intl calls it')
  t.is(languageName('', LIST), '')
})

test('the worker’s answers, in the design’s states', (t) => {
  const { stateOfResult, stateOfError, missingOf } = model
  t.alike(stateOfResult({ text: 'Let’s ship', from: 'pt', via: 'bergamot' }, 'en'), {
    state: 'done',
    text: 'Let’s ship',
    from: 'pt'
  })
  t.alike(stateOfResult({ text: 'x', from: 'en', via: null }, 'en'), {
    state: 'same',
    language: 'en'
  })
  t.is(stateOfResult(null, 'en').state, 'error')
  t.is(stateOfResult({ via: 'bergamot' }, 'en').state, 'error')

  const coded = (code, extra = {}) =>
    Object.assign(new Error('the worker says'), { code, ...extra })
  t.is(stateOfError(coded('secure')), null, 'a secure room: nothing shows')
  t.is(stateOfError(Object.assign(new Error('x'), { cancelled: true })), null, 'a cancel')
  t.alike(stateOfError(coded('empty')), { state: 'empty' })
  t.alike(stateOfError(coded('language')), { state: 'language' })
  t.alike(stateOfError(coded('no-pair')), {
    state: 'error',
    reason: 'the worker says',
    retry: false
  })
  t.alike(stateOfError(coded('no-model', { models: ['BERGAMOT_PT_EN', 'BERGAMOT_EN_ES'] })), {
    state: 'no-model',
    model: 'BERGAMOT_PT_EN',
    side: 'from',
    language: 'pt'
  })
  t.alike(stateOfError(coded('no-model', { models: ['BERGAMOT_EN_ES'] })), {
    state: 'no-model',
    model: 'BERGAMOT_EN_ES',
    side: 'to',
    language: 'es'
  })
  t.alike(stateOfError(coded('no-model', { models: 'nope' })).state, 'error', 'no model named')
  t.alike(stateOfError(new Error('text is too long for a message')), {
    state: 'error',
    reason: 'text is too long for a message',
    retry: true
  })
  t.is(missingOf([]), null)
  t.alike(missingOf(['BERGAMOT_EN_PT', 'BERGAMOT_ES_EN']).model, 'BERGAMOT_ES_EN', 'from first')
})

test('Settings’ rows: the messages’ model first, then each language into English', (t) => {
  const { modelRows, modelOf, pairOf } = model
  const ids = LIST.map((language) => language.id)
  t.alike(modelRows(ids, 'pt'), [
    { model: 'BERGAMOT_EN_PT', kind: 'to', language: 'pt', mine: true },
    { model: 'BERGAMOT_PT_EN', kind: 'from', language: 'pt', mine: false },
    { model: 'BERGAMOT_ES_EN', kind: 'from', language: 'es', mine: false },
    { model: 'BERGAMOT_AR_EN', kind: 'from', language: 'ar', mine: false }
  ])
  t.is(modelRows(ids, 'en')[0].kind, 'from', 'into English needs no model to it')
  t.alike(
    modelRows(ids, 'pt', 'es')
      .slice(0, 2)
      .map((row) => row.model),
    ['BERGAMOT_EN_PT', 'BERGAMOT_EN_ES'],
    'the captions’ language too, when it is another'
  )
  t.is(modelOf('pt', 'en'), 'BERGAMOT_PT_EN')
  t.alike(pairOf('BERGAMOT_EN_PT'), { from: 'en', to: 'pt' })
  t.is(pairOf('BERGAMOT_EN_EN'), null)
  t.is(pairOf('QWEN3_1_7B'), null)
})

test('the people of the original lit in its translation, and the queue', (t) => {
  const { mentionsIn, admit, WAITING_MAX } = model
  const message = {
    text: 'Oi @Ana, e @Bo',
    mentions: [
      { key: 'a', start: 3, end: 7 },
      { key: 'b', start: 11, end: 14 }
    ]
  }
  t.alike(mentionsIn(message, 'Hi @Ana, and @Bo'), [
    { key: 'a', start: 3, end: 7 },
    { key: 'b', start: 13, end: 16 }
  ])
  t.alike(mentionsIn(message, 'Hi there'), [], 'a name the model dropped is no mention')
  t.alike(mentionsIn({ text: 'x' }, 'x'), [])

  let list = []
  for (let i = 0; i < WAITING_MAX; i++) list = admit(list, { id: 'm' + i }).list
  const { list: next, dropped } = admit(list, { id: 'last' })
  t.is(next.length, WAITING_MAX)
  t.alike(
    dropped.map((job) => job.id),
    ['m0'],
    'the 21st takes the oldest waiting one’s place'
  )
  t.is(admit(next, { id: 'm5' }).list.at(-1).id, 'm5', 'asked again: to the end, once')
  t.is(admit(next, { id: 'm5' }).list.length, WAITING_MAX)
})
