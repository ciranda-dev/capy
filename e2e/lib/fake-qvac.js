// A stand-in for workers/qvac.js in the e2e scenarios that look at what the AI finds in a call
// (`fakeQvac: true` on a scenario; the harness starts this file in its place). It speaks the same
// JSON dialect over the pipe, says a transcription and a minutes model are on the computer, and
// answers `detect` with capy-worker's workers/lib/detect.js (the real prompts, parsers and checks
// against the transcript) over a "model" that is a few rules and answers from the prompt. That
// model also says things the talk doesn't hold, which the checks must drop. No QVAC, no download,
// nothing random. A call read ahead for a catch-up is said read (nothing is), and a message's
// translation is the worker's own cut of it (capy-worker's lib/translate.js: code and links kept)
// with each line's words marked «to» in place of a translation
const FramedStream = require('framed-stream')
const detection = require('capy-worker/lib/detect')
const translation = require('capy-worker/lib/translate')

const pipe = new FramedStream(Bare.IPC)
const send = (msg) => pipe.write(JSON.stringify(msg))

const MODELS = {
  asr: { model: 'WHISPER_BASE_Q8_0', size: 82e6 },
  llm: { model: 'QWEN3_1_7B_INST_Q4', size: 1.06e9 },
  embed: { model: 'EMBEDDINGGEMMA_300M_Q4_0', size: 2e8 }
}

function status() {
  const of = ({ model, size }) => ({
    model,
    loaded: true,
    cached: true,
    size,
    downloaded: [model]
  })
  send({
    t: 'status',
    asr: of(MODELS.asr),
    llm: of(MODELS.llm),
    embed: of(MODELS.embed),
    memory: 32e9
  })
}

// The numbered lines of a prompt: [{ n, name, text }]
function linesIn(content) {
  return [...content.matchAll(/^\[(\d+)\] \[[\d:]+\] ([^:]+): (.*)$/gm)].map((m) => ({
    n: Number(m[1]),
    name: m[2],
    text: m[3]
  }))
}

// The "model": rules over the prompt. Anything it says about the talk it says well, and it also
// makes things up, to see them dropped
function complete(history, format) {
  const user = history[1].content
  const name = format.json_schema.name
  if (name === 'found_in_the_talk') {
    const lines = linesIn(user)
    const called = /^The call was on \w+, (\d{4}-\d{2}-\d{2})\./m.exec(user)?.[1]
    const decisions = []
    const tasks = []
    for (const line of lines) {
      if (/ship the beta on friday/i.test(line.text)) {
        decisions.push({ line: line.n, text: 'Ship the beta on Friday' })
      }
      if (/write the installer by monday/i.test(line.text)) {
        tasks.push({
          line: line.n,
          task: 'Write the installer',
          owner: line.name,
          due: 'Monday',
          day: called ? mondayAfter(called) : ''
        })
      }
    }
    if (lines.length > 0) {
      // made up: words that nobody said, and a line that was never said
      decisions.push({ line: lines[0].n, text: 'Hire three engineers in Lisbon' })
      decisions.push({ line: 999, text: 'Ship the beta on Friday' })
      tasks.push({
        line: lines[0].n,
        task: 'Rewrite the whole backend',
        owner: 'Nobody',
        due: 'tomorrow',
        day: ''
      })
    }
    return Promise.resolve(JSON.stringify({ decisions, tasks }))
  }
  if (name === 'agenda_item_now') {
    const agenda = [...user.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => ({
      n: Number(m[1]),
      title: m[2]
    }))
    const lines = linesIn(user)
    for (const line of lines.slice().reverse()) {
      const item = agenda.find((one) =>
        line.text.toLowerCase().includes(one.title.toLowerCase().slice(0, 7))
      )
      if (item) {
        return Promise.resolve(JSON.stringify({ line: line.n, title: item.title, item: item.n }))
      }
    }
    return Promise.resolve(JSON.stringify({ line: 0, title: '', item: 0 }))
  }
  // question_answers: the line after a question that says "Yes" or a day of the week answers it
  const blocks = user.split(/Question (\d+):\n/).slice(1)
  const answers = []
  for (let i = 0; i < blocks.length; i += 2) {
    const after = linesIn(blocks[i + 1].split('Said after it:\n')[1] || '')
    const reply = after.find((line) => /\bYes\b|Friday/.test(line.text))
    answers.push({ question: Number(blocks[i]), line: reply ? reply.n : 0 })
  }
  return Promise.resolve(JSON.stringify({ answers }))
}

// The Monday after a day (YYYY-MM-DD), as the model reads "by Monday" from the call's day
function mondayAfter(day) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7 || 7))
  return date.toISOString().slice(0, 10)
}

async function detect(msg) {
  const result = await detection.detect(msg.kind, msg, { complete, ctxSize: 8192 })
  send({ t: 'detected', id: msg.id, kind: msg.kind, result, model: MODELS.llm.model })
}

// Your own minutes and the chapters, kept as workers/qvac.js keeps them (here only for the run)
const mine = new Map() // '<space> <call id>' -> { minutes, model, at }
const chapters = new Map() // '<space> <call id>' -> [{ startMs, title }]

function chaptersOf(msg) {
  const where = msg.space + ' ' + msg.callId
  const said = (msg.transcript || []).filter((line) => line.text)
  if (msg.mode === 'cached') {
    const list = chapters.get(where) || null
    return { chapters: list, model: list ? MODELS.llm.model : '', at: 0, current: !!list }
  }
  if (said.length === 0) throw new Error('Nothing in this call was transcribed')
  const list = [{ startMs: said[0].startMs, title: 'Shipping the beta' }]
  chapters.set(where, list)
  return { chapters: list, model: MODELS.llm.model, at: Date.now(), current: true }
}

const MINUTES = {
  title: 'Planning',
  summary: 'They planned the release.',
  topics: [],
  decisions: [],
  actionItems: [],
  openQuestions: [],
  nextSteps: []
}

pipe.on('data', (data) => {
  const text = data.toString()
  if (text === 'pear:shutdown') return Bare.exit(0)
  let msg
  try {
    msg = JSON.parse(text)
  } catch {
    return
  }
  switch (msg.t) {
    case 'status':
      return status()
    case 'load':
      return send({ t: 'loaded', kind: msg.kind, model: MODELS[msg.kind].model })
    case 'unload':
      return send({ t: 'unloaded', kind: msg.kind })
    case 'transcribe':
      return send({ t: 'transcript', id: msg.id, text: '', segments: [], ms: 0 })
    case 'my-minutes':
      return send({
        t: 'my-minutes',
        id: msg.id,
        kept: mine.get(msg.space + ' ' + msg.callId) || null
      })
    case 'chapters':
      try {
        return send({
          t: 'chapters',
          id: msg.id,
          ...chaptersOf(msg),
          cached: msg.mode === 'cached'
        })
      } catch (err) {
        return send({ t: 'error', id: msg.id, message: err.message })
      }
    case 'minutes': {
      const minutes = {
        ...MINUTES,
        ...(msg.agenda?.length > 0 && {
          agenda: msg.agenda.map((item) => ({
            title: item.title,
            covered: !!item.done,
            summary: '',
            plannedMin: item.minutes,
            spentMin: 0,
            overMin: 0
          }))
        })
      }
      const at = Date.now()
      if (msg.space && msg.callId) {
        mine.set(msg.space + ' ' + msg.callId, { minutes, model: MODELS.llm.model, at })
      }
      return send({ t: 'minutes', id: msg.id, minutes, model: MODELS.llm.model, at })
    }
    case 'detect':
      detect(msg).catch((err) => send({ t: 'error', id: msg.id, message: err.message }))
      return
    case 'catchup-prime':
      return send({ t: 'catchup-primed', id: msg.id, callId: msg.callId, primed: true, ms: 0 })
    case 'catchup-drop':
      return send({ t: 'catchup-dropped', callId: msg.callId ?? null })
    case 'translate-message':
      return translateMessage(msg)
    // Settings' Translation models, over a registry of every Bergamot pair at one size
    case 'nmt-status':
      return send({ t: 'nmt-status', models: nmtStatus(msg.models) })
    case 'nmt-load':
      return nmtLoad(msg.model)
    case 'nmt-delete':
      nmtHere.delete(msg.model)
      return send({ t: 'nmt-status', models: nmtStatus([msg.model]) })
    case 'cancel-load':
      if (msg.kind === 'nmt' && nmtLoading) {
        clearTimeout(nmtLoading.timer)
        const { model } = nmtLoading
        nmtLoading = null
        send({ t: 'error', kind: 'nmt', model, message: 'Cancelled', cancelled: true })
      }
  }
})

const NMT_SIZE = 36400000 // bytes, as QVAC's registry says en→pt's set is
const nmtHere = new Set()
let nmtLoading = null

function nmtStatus(names) {
  const models = {}
  for (const name of Array.isArray(names) ? names.slice(0, 256) : []) {
    if (!/^BERGAMOT_[A-Z]{2,3}_[A-Z]{2,3}$/.test(name)) continue
    models[name] = { size: NMT_SIZE, cached: nmtHere.has(name) }
  }
  return models
}

// A download that takes a second and a half, said half way, as a real one's progress is
function nmtLoad(model) {
  if (nmtLoading) {
    return send({
      t: 'error',
      kind: 'nmt',
      model,
      message: 'Another translation model is downloading'
    })
  }
  const half = NMT_SIZE / 2
  send({ t: 'progress', kind: 'nmt', model, percentage: 50, downloaded: half, total: NMT_SIZE })
  nmtLoading = {
    model,
    timer: setTimeout(() => {
      nmtLoading = null
      nmtHere.add(model)
      send({ t: 'loaded', kind: 'nmt', model })
    }, 1500)
  }
}

function translateMessage(msg) {
  try {
    if (msg.secure !== false) {
      return send({ t: 'error', id: msg.id, message: 'A secure room has no AI', code: 'secure' })
    }
    const pieces = translation.messagePieces(msg.text)
    const out = pieces.map((piece) => {
      const words = translation.wordsOf(piece)
      return words === null ? null : '«' + msg.to + '» ' + words
    })
    send({
      t: 'message-translated',
      id: msg.id,
      text: translation.joinTranslated(pieces, out),
      from: 'en',
      to: msg.to,
      via: 'bergamot',
      models: ['BERGAMOT_EN_' + String(msg.to).toUpperCase()]
    })
  } catch (err) {
    send({ t: 'error', id: msg.id, message: err.message })
  }
}
// The app gone: its pipe ends, or closes after a write it never read (as the real one does)
pipe.on('error', () => {})
pipe.on('end', () => Bare.exit(0))
pipe.on('close', () => Bare.exit(0))
