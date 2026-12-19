const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/ai.js: which model a kind uses, and when one is picked at all. Nothing is picked
// until something is downloaded: a new device has no model on disk, so no card is selected, the
// transcription and the minutes are off, and no download starts by itself. The first model that
// arrives is the one in use, and a pick the person stored is kept. The renderer's modules are ES
// modules, so they are read and evaluated here, as test/stickers.js does, with the window's bridge
// and the device's settings standing in.

const ROOT = path.join(__dirname, '..')
const strip = (source) =>
  source.replace(/^import[\s\S]*?from\s+'[^']+'\s*$/gm, '').replace(/^export /gm, '')

// A module without its imports, evaluated with the names it imports as parameters
function module_(file, params = {}) {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8')
  const names = [...source.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map(
    (m) => m[1]
  )
  const args = Object.keys(params)
  return new Function(...args, strip(source) + `\nreturn { ${names.join(', ')} }`)(
    ...args.map((name) => params[name])
  )
}

// The window's TextDecoder (Bare has none of its own)
const Decoder =
  typeof TextDecoder === 'undefined' ? require('bare-encoding').TextDecoder : TextDecoder

// The device settings, as the window keeps them (localStorage)
function deviceSettings(stored = {}) {
  const store = { 'capy:settings': JSON.stringify(stored) }
  const localStorage = {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => {
      store[key] = value
    }
  }
  const settings = module_('renderer/js/settings.js', { localStorage })
  settings.stored = () => JSON.parse(store['capy:settings'] || '{}')
  return settings
}

// What the worker says is on this computer
function status(asr = [], llm = []) {
  return {
    t: 'status',
    asr: { model: 'WHISPER_BASE_Q8_0', loaded: false, cached: false, size: 82e6, downloaded: asr },
    llm: {
      model: 'QWEN3_1_7B_INST_Q4',
      loaded: false,
      cached: false,
      size: 1.06e9,
      downloaded: llm
    },
    memory: 16e9
  }
}

// The window: the AI worker as the bridge sees it, and what the app wrote to it
function window_(settings, platform) {
  const sent = []
  let ipc = null
  let answer = null // the status the worker answers with
  const say = (message) => {
    if (ipc) ipc(Buffer.from(JSON.stringify(message), 'utf8'))
  }
  const bridge = {
    startWorker: () => {},
    onWorkerIPC: (spec, cb) => {
      ipc = cb
      return () => {
        ipc = null
      }
    },
    onWorkerStderr: () => () => {},
    onWorkerExit: () => () => {},
    writeWorkerIPC: (spec, data) => {
      const message = JSON.parse(data)
      sent.push(message)
      // The worker answers a moment later, as it does from its own thread
      if (message.t === 'status' && answer) setTimeout(() => say(answer), 0)
    }
  }
  const window = { bridge: { ...bridge, platform } }
  const models = module_('renderer/js/ai-models.js', {
    t: (text) => text,
    liveWords: (build) => build(),
    window
  })
  const ai = module_('renderer/js/ai.js', {
    ...models,
    settings,
    createStrain: module_('renderer/js/media/adapt.js').createStrain,
    t: (text) => text,
    liveWords: (build) => build(), // js/i18n.js's tables in one language here
    window,
    TextDecoder: Decoder,
    attempt: module_('renderer/js/safe.js').attempt // what ai.js runs listeners with
  })
  return {
    ai: { ...models, ...ai },
    sent,
    say,
    // What the worker says is on this computer from now on
    onDisk(asr = [], llm = []) {
      answer = status(asr, llm)
    },
    // What the app asked the worker for
    asked(type) {
      return sent.filter((message) => message.t === type)
    }
  }
}

test('should pick no model while none is on this computer (10.20)', async (t) => {
  const settings = deviceSettings()
  const w = window_(settings)
  w.onDisk()
  await w.ai.status()
  t.is(w.ai.picked('asr'), null, 'no transcription model is picked')
  t.is(w.ai.picked('llm'), null, 'no minutes model is picked')
  t.is(w.ai.hasModel('asr'), false, 'and the app knows it has none')
  t.is(w.ai.noModel('asr'), true, 'and says one is missing')
  t.absent(w.asked('load').length, 'the worker is never asked to load a model')
  // The worker still needs a name for the kind: the default, which nothing loads
  t.is(w.asked('config').pop().asr.model, 'WHISPER_BASE_Q8_0', 'the worker is named, not loaded')
})

test('should pick the first model that arrives on this computer (10.20)', async (t) => {
  const settings = deviceSettings()
  const w = window_(settings)
  w.onDisk()
  await w.ai.status()
  t.is(w.ai.picked('asr'), null, 'nothing is picked yet')

  // The model comes: the worker says it is on disk now
  w.onDisk(['WHISPER_SMALL_Q8_0'])
  await w.ai.status()
  t.is(w.ai.picked('asr').id, 'WHISPER_SMALL_Q8_0', 'the first model on disk is the one in use')
  t.is(settings.get('asrModel'), 'WHISPER_SMALL_Q8_0', 'and it is kept as the pick')
  const config = w.asked('config').pop()
  t.is(config.asr.model, 'WHISPER_SMALL_Q8_0', 'the worker is given that model')
})

test('should keep the pick the person stored, when it is on this computer (10.20)', async (t) => {
  const settings = deviceSettings({ asrModel: 'WHISPER_SMALL_Q8_0' })
  const w = window_(settings)
  w.onDisk(['WHISPER_BASE_Q8_0', 'WHISPER_SMALL_Q8_0'])
  await w.ai.status()
  t.is(w.ai.picked('asr').id, 'WHISPER_SMALL_Q8_0', 'the stored pick is the one in use')
  t.is(settings.get('asrModel'), 'WHISPER_SMALL_Q8_0', 'and it is not written over')
})

test('should keep the default that was in use when it is on this computer (10.20)', async (t) => {
  const settings = deviceSettings()
  const w = window_(settings)
  // Two minutes models on this computer: the default, Qwen3 1.7B, is the one Capy used
  w.onDisk([], ['LLAMA_3_2_1B_INST_Q4_0', 'QWEN3_1_7B_INST_Q4'])
  await w.ai.status()
  t.is(w.ai.picked('llm').id, 'QWEN3_1_7B_INST_Q4', 'the default, Qwen3 1.7B, is the one in use')
  t.is(settings.get('llmModel'), 'QWEN3_1_7B_INST_Q4', 'and it is kept as the pick')
})

test('should pick the first model on this computer when the default is not here (10.20)', async (t) => {
  const settings = deviceSettings()
  const w = window_(settings)
  w.onDisk([], ['LLAMA_3_2_1B_INST_Q4_0'])
  await w.ai.status()
  t.is(w.ai.picked('llm').id, 'LLAMA_3_2_1B_INST_Q4_0', 'the only model here is the one in use')
  t.is(settings.get('llmModel'), 'LLAMA_3_2_1B_INST_Q4_0', 'and it is kept as the pick')
})

test('should load no model while none is on this computer (10.20)', async (t) => {
  const settings = deviceSettings()
  const w = window_(settings)
  w.onDisk()
  await w.ai.status()
  const error = await w.ai.load('asr').then(
    () => null,
    (err) => err
  )
  t.ok(error, 'the load fails')
  t.is(error.noModel, true, 'and says there is no model here')
  t.absent(w.asked('load').length, 'the worker is never asked to load a model')
})

test('should transcribe no word while no model is on this computer (10.20)', async (t) => {
  const settings = deviceSettings()
  const w = window_(settings)
  w.onDisk()
  await w.ai.status()
  const error = await w.ai.transcribe(new Int16Array(1600)).then(
    () => null,
    (err) => err
  )
  t.ok(error, 'the transcription fails')
  t.is(error.noModel, true, 'and says there is no model here')
  t.absent(
    w.sent.some((message) => message.t === 'transcribe'),
    'the worker is never asked'
  )
})

test('should download the model of the card that was clicked (10.20)', async (t) => {
  const settings = deviceSettings()
  const w = window_(settings)
  w.onDisk()
  await w.ai.status()
  const downloading = w.ai.download('asr', 'WHISPER_SMALL_Q8_0')
  await new Promise((resolve) => setTimeout(resolve, 10))
  const config = w.asked('config').pop()
  t.is(config.asr.model, 'WHISPER_SMALL_Q8_0', 'the worker is given that model')
  t.is(w.asked('load').length, 1, 'and asked to load it')
  t.is(w.asked('load')[0].kind, 'asr', 'for the transcription')

  // The model is here
  w.onDisk(['WHISPER_SMALL_Q8_0'])
  w.say({ t: 'loaded', kind: 'asr', model: 'WHISPER_SMALL_Q8_0' })
  await downloading
  await w.ai.status()
  t.is(w.ai.picked('asr').id, 'WHISPER_SMALL_Q8_0', 'the model that came is the one in use')
  t.is(settings.get('asrModel'), 'WHISPER_SMALL_Q8_0', 'and it is kept as the pick')
})

test('should not start a download by itself when the minutes are asked for (10.20)', async (t) => {
  const settings = deviceSettings()
  const w = window_(settings)
  w.onDisk()
  await w.ai.status()
  const error = await w.ai.writeMinutes([{ name: 'Ana', startMs: 0, text: 'hi' }], ['Ana']).then(
    () => null,
    (err) => err
  )
  t.ok(error, 'the minutes are not written')
  t.is(error.noModel, true, 'and it says there is no model here')
  t.absent(
    w.sent.some((message) => message.t === 'minutes'),
    'the worker is never asked'
  )
})

test('should offer the four multilingual transcription models, none of them English only (11.28)', (t) => {
  const w = window_(deviceSettings())
  const ids = w.ai.MODELS.asr.map((model) => model.id)
  t.alike(ids, [
    'WHISPER_BASE_Q8_0',
    'WHISPER_SMALL_Q8_0',
    'PARAKEET_TDT_0_6B_V3_Q8_0',
    'WHISPER_LARGE_V3_TURBO'
  ])
  t.absent(
    ids.some((id) => /_EN_|ENGLISH/.test(id)),
    'no English-only model'
  )
  t.alike(
    w.ai.MODELS.asr.filter((model) => model.default).map((model) => model.id),
    ['WHISPER_BASE_Q8_0'],
    'today’s default stays the default; the big ones are never it'
  )
  t.ok(
    w.ai.MODELS.asr.every((model) => model.size > 0 && model.tongues),
    'each says its size and its languages'
  )
})

test('should warn when a transcription model needs more than half the memory (11.28)', (t) => {
  const w = window_(deviceSettings())
  const turbo = w.ai.MODELS.asr.find((model) => model.id === 'WHISPER_LARGE_V3_TURBO')
  const parakeet = w.ai.MODELS.asr.find((model) => model.id === 'PARAKEET_TDT_0_6B_V3_Q8_0')
  t.ok(turbo.memory > 1e9 && parakeet.memory > 1e9, 'the big ones say what they need')
  t.is(w.ai.tooBig(turbo, 4e9), true, 'the Turbo on a computer of 4 GB')
  t.is(w.ai.tooBig(turbo, 8e9), false, 'but not on 8 GB')
  t.is(w.ai.tooBig(parakeet, 2e9), true, 'Parakeet on 2 GB')
  t.is(w.ai.tooBig(w.ai.MODELS.asr[0], 1e9), false, 'the Standard model says nothing')
})

test('should count the Core ML encoder in Parakeet’s size on a Mac only (11.28)', (t) => {
  const parakeet = (platform) => {
    const w = window_(deviceSettings(), platform)
    return w.ai.sizeOf(w.ai.MODELS.asr.find((model) => model.id.startsWith('PARAKEET')))
  }
  t.is(parakeet('darwin'), 750e6 + 461e6, 'a Mac downloads the encoder too')
  t.is(parakeet('linux'), 750e6)
  t.is(parakeet(undefined), 750e6)
  const w = window_(deviceSettings(), 'darwin')
  t.is(w.ai.sizeOf(w.ai.MODELS.asr[0]), 82e6 + 885098, 'a Whisper: its voice activity model')
  t.is(w.ai.sizeOf(w.ai.MODELS.llm[0]), 773e6, 'an LLM: the file alone')
  t.is(w.ai.sizeOf(null), 0)
})

test('should keep a person on Whisper when Parakeet does not know their language (11.28)', async (t) => {
  const settings = deviceSettings({ asrModel: 'PARAKEET_TDT_0_6B_V3_Q8_0', speechLanguage: 'pt' })
  const w = window_(settings)
  w.onDisk(['WHISPER_BASE_Q8_0', 'WHISPER_LARGE_V3_TURBO', 'PARAKEET_TDT_0_6B_V3_Q8_0'])
  await w.ai.status()
  const parakeet = w.ai.MODELS.asr.find((model) => model.id.startsWith('PARAKEET'))
  t.is(w.ai.knows(parakeet, 'pt'), true, 'Portuguese is one of its languages')
  t.is(w.ai.used('asr').id, 'PARAKEET_TDT_0_6B_V3_Q8_0', 'so it transcribes')

  settings.set('speechLanguage', 'auto')
  t.is(w.ai.knows(parakeet, 'auto'), true, 'detecting: it is not known to be wrong')
  t.is(w.ai.knows(parakeet, ''), true)
  t.is(w.ai.used('asr').id, 'PARAKEET_TDT_0_6B_V3_Q8_0')

  settings.set('speechLanguage', 'ja')
  t.is(w.ai.knows(parakeet, 'ja'), false, 'Japanese is not')
  t.is(w.ai.knows(w.ai.MODELS.asr[0], 'ja'), true, 'Whisper knows it')
  t.is(w.ai.picked('asr').id, 'PARAKEET_TDT_0_6B_V3_Q8_0', 'the pick is the person’s, untouched')
  t.is(w.ai.used('asr').id, 'WHISPER_BASE_Q8_0', 'but the default Whisper transcribes')
  t.is(w.ai.modelOf('asr').id, 'WHISPER_BASE_Q8_0', 'and it is what the worker is given')

  w.onDisk(['WHISPER_LARGE_V3_TURBO', 'PARAKEET_TDT_0_6B_V3_Q8_0'])
  await w.ai.status()
  t.is(w.ai.used('asr').id, 'WHISPER_LARGE_V3_TURBO', 'any Whisper that is here, else')

  w.onDisk(['PARAKEET_TDT_0_6B_V3_Q8_0'])
  await w.ai.status()
  t.is(w.ai.used('asr').id, 'PARAKEET_TDT_0_6B_V3_Q8_0', 'with no Whisper here it stays')
  t.is(w.ai.used('llm'), null, 'a minutes model is not asked about languages')
})

test('should keep what QVAC said of each model, and ask only when told (1.0.18, 20.4)', async (t) => {
  const w = window_(deviceSettings())
  w.onDisk()
  await w.ai.status()
  t.is(w.ai.fitOf('QWEN3_8B_INST_Q4_K_M'), null, 'nothing said yet')
  t.is(w.asked('fit').length, 0, 'nothing asked by itself')
  w.ai.assessFit(['WHISPER_BASE_Q8_0', 'QWEN3_8B_INST_Q4_K_M'])
  t.alike(w.asked('fit').pop().models, ['WHISPER_BASE_Q8_0', 'QWEN3_8B_INST_Q4_K_M'])
  w.ai.assessFit('nope')
  t.alike(w.asked('fit').pop().models, [], 'a list or nothing')
  const answered = new Promise((resolve) => {
    const off = w.ai.onStatus((status) => {
      off()
      resolve(status)
    })
  })
  w.say({
    ...status(),
    fit: {
      WHISPER_BASE_Q8_0: { verdict: 'fits', need: null, needs: null, free: 3e9, beside: null },
      QWEN3_8B_INST_Q4_K_M: {
        verdict: 'too-large',
        need: 5.7e9,
        needs: 'least',
        free: 2.6e9,
        beside: 'asr'
      },
      QWEN3_4B_INST_Q4_K_M: {
        verdict: 'tight',
        need: -1,
        needs: 'about',
        free: 'x',
        beside: 'embed'
      },
      LLAMA_3_2_1B_INST_Q4_0: { verdict: 'tight', need: 1e9, needs: 'guess', beside: 'phone' },
      WHISPER_SMALL_Q8_0: { verdict: 'maybe' },
      QWEN3_1_7B_INST_Q4: null
    }
  })
  await answered
  t.alike(w.ai.fitOf('WHISPER_BASE_Q8_0'), {
    verdict: 'fits',
    need: null,
    needs: null,
    free: 3e9,
    beside: null,
    counted: null,
    why: null
  })
  t.alike(
    w.ai.fitOf('QWEN3_8B_INST_Q4_K_M'),
    {
      verdict: 'too-large',
      need: 5.7e9,
      needs: 'least',
      free: 2.6e9,
      beside: null,
      counted: null,
      why: null
    },
    'beside is only for tight'
  )
  t.alike(
    w.ai.fitOf('QWEN3_4B_INST_Q4_K_M'),
    {
      verdict: 'tight',
      need: null,
      needs: null,
      free: null,
      beside: 'embed',
      counted: null,
      why: null
    },
    'no number that is no size'
  )
  t.alike(
    w.ai.fitOf('LLAMA_3_2_1B_INST_Q4_0'),
    {
      verdict: 'tight',
      need: null,
      needs: null,
      free: null,
      beside: null,
      counted: null,
      why: null
    },
    'a need with no kind of its own is no need, and a kind Capy runs nothing of is none'
  )
  t.is(w.ai.fitOf('WHISPER_SMALL_Q8_0'), null, 'a verdict that is none is dropped')
  t.is(w.ai.fitOf('QWEN3_1_7B_INST_Q4'), null)
  const plain = new Promise((resolve) => {
    const off = w.ai.onStatus((status) => {
      off()
      resolve(status)
    })
  })
  w.say({ ...status(), fit: [1, 2] })
  t.alike((await plain).fit, {}, 'a list is no answer')
})

test('should ask QVAC about a model that is not here only on a click, and hear when it is over (1.0.19)', async (t) => {
  const w = window_(deviceSettings())
  w.onDisk()
  await w.ai.status()
  w.ai.assessFit(['WHISPER_BASE_Q8_0', 'QWEN3_8B_INST_Q4_K_M'])
  t.absent('ask' in w.asked('fit').pop(), 'by itself: no model to fetch the description of')
  const checked = w.ai.checkFit('QWEN3_8B_INST_Q4_K_M', [
    'WHISPER_BASE_Q8_0',
    'QWEN3_8B_INST_Q4_K_M'
  ])
  const asked = w.asked('fit').pop()
  t.alike(asked.ask, ['QWEN3_8B_INST_Q4_K_M'], 'the one clicked')
  t.alike(asked.models, ['WHISPER_BASE_Q8_0', 'QWEN3_8B_INST_Q4_K_M'], 'and the ones shown')
  t.ok(typeof asked.id === 'string' && asked.id.startsWith('fit:'), 'answered by its id')
  w.say({ t: 'fitted', id: 'fit:nobody' })
  w.say({ t: 'fitted', id: asked.id })
  t.alike(await checked, { held: false }, 'over, whatever QVAC said')

  const held = w.ai.checkFit('QWEN3_4B_INST_Q4_K_M', 'nope')
  const second = w.asked('fit').pop()
  t.alike(second.models, [], 'a list or nothing')
  t.not(second.id, asked.id, 'each click its own id')
  w.say({ t: 'fitted', id: second.id, held: true })
  t.alike(await held, { held: true }, 'a model Capy holds kept it from being asked')

  const failed = w.ai.checkFit('QWEN3_4B_INST_Q4_K_M', [])
  w.say({ t: 'error', id: w.asked('fit').pop().id, message: 'Something went wrong.' })
  await t.exception(failed, /Something went wrong/, 'an error is one')
})

test("should decide the call's AI by what QVAC measured, the rule of thumb only where it can't say (1.0.18b)", async (t) => {
  const settings = deviceSettings({ llmModel: 'QWEN3_8B_INST_Q4_K_M' })
  const w = window_(settings)
  const small = (fit) => ({ ...status([], ['QWEN3_8B_INST_Q4_K_M']), memory: 12e9, fit })
  w.onDisk([], ['QWEN3_8B_INST_Q4_K_M'])
  await w.ai.status()
  const first = new Promise((resolve) => {
    const off = w.ai.onStatus(() => {
      off()
      resolve()
    })
  })
  w.say(small(undefined))
  await first
  const qwen = w.ai.MODELS.llm.find((model) => model.id === 'QWEN3_8B_INST_Q4_K_M')
  t.is(w.ai.inCallWeight(), 'half', 'no answer: 6.5 GB, over half of 12 GB, the rule of thumb')
  const say = async (fit) => {
    const heard = new Promise((resolve) => {
      const off = w.ai.onStatus(() => {
        off()
        resolve()
      })
    })
    w.say(small({ QWEN3_8B_INST_Q4_K_M: fit }))
    await heard
  }
  const at = { need: null, needs: null, free: 9e9 }
  await say({ verdict: 'fits', ...at, beside: null })
  t.is(w.ai.inCallWeight(qwen), null, 'QVAC says it fits beside the transcription too: it runs')
  await say({ verdict: 'tight', ...at, beside: 'asr' })
  t.is(w.ai.inCallWeight(qwen), 'beside', 'not beside the transcription model')
  await say({ verdict: 'tight', ...at, beside: 'embed' })
  t.is(w.ai.inCallWeight(qwen), null, "beside Search & ask's model only: that one isn't in a call")
  await say({ verdict: 'too-large', ...at, beside: null })
  t.is(w.ai.inCallWeight(qwen), 'free')
  await say({ verdict: 'unknown', need: null, needs: null, free: null, beside: null })
  t.is(w.ai.inCallWeight(qwen), 'half', "QVAC can't say: the rule of thumb")
  t.is(w.ai.inCallWeight(null), null)
  t.is(
    w.ai.inCallWeight(w.ai.MODELS.llm.find((model) => model.id === 'LLAMA_3_2_1B_INST_Q4_0')),
    null,
    'a light one, unasked: runs'
  )

  // asked again at most once a minute, by itself only about what is here
  const before = w.asked('fit').length
  w.ai.keepFitsFresh(1e12)
  w.ai.keepFitsFresh(1e12 + 59999)
  t.is(w.asked('fit').length, before + 1)
  t.alike(w.asked('fit').pop().models, w.ai.modelIds())
  t.absent('ask' in w.asked('fit').pop())
  w.ai.keepFitsFresh(1e12 + 60000)
  t.is(w.asked('fit').length, before + 2)

  // a Mac's Parakeet: counted, or why not
  await say({ verdict: 'fits', ...at, beside: null, counted: 'coreml', why: 'encoder' })
  t.is(w.ai.fitOf('QWEN3_8B_INST_Q4_K_M').counted, 'coreml')
  t.is(w.ai.fitOf('QWEN3_8B_INST_Q4_K_M').why, null, 'a reason is only for no answer')
  await say({
    verdict: 'unknown',
    need: null,
    needs: null,
    free: null,
    why: 'encoder',
    counted: 'coreml'
  })
  t.is(w.ai.fitOf('QWEN3_8B_INST_Q4_K_M').why, 'encoder')
  t.is(w.ai.fitOf('QWEN3_8B_INST_Q4_K_M').counted, null, 'nothing counted for no answer')
  await say({ verdict: 'fits', ...at, counted: 'guess', why: 'x' })
  t.is(w.ai.fitOf('QWEN3_8B_INST_Q4_K_M').counted, null)
})

test("should say in the call why the AI asks first: QVAC's measure, or the rule of thumb (1.0.18b)", (t) => {
  const follow = module_('renderer/js/views/call/follow.js', { t: (text) => text })
  t.ok(/beside the transcription/.test(follow.offerText('beside')))
  t.ok(/free memory/.test(follow.offerText('free')))
  t.ok(/more than half/.test(follow.offerText('half')))
  t.ok(/short summary/.test(follow.offerText(null)), 'nothing heavy: what it writes')
  t.ok(/beside the transcription, so updates/.test(follow.updatesText('beside')))
  t.ok(/free memory, so updates/.test(follow.updatesText('free')))
  t.ok(/more than half/.test(follow.updatesText('half')))
})
