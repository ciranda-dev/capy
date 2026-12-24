const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const ROOM = 'e'.repeat(64)
const CLIP = '001760850000000-0a1b2c3e'

const decode = (data) => {
  try {
    return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
  } catch {
    return null
  }
}

async function start(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  const fetching = globalThis.fetch
  globalThis.fetch = () => Promise.resolve({ ok: true, arrayBuffer: () => new ArrayBuffer(4) })
  window.AudioContext = class {
    decodeAudioData() {
      return Promise.resolve({ getChannelData: () => new Float32Array(30 * 16000) })
    }

    close() {}
  }
  t.teardown(() => {
    globalThis.fetch = fetching
    console.log = quiet
    app.close()
  })
  const texts = await app.load('js/views/chat/voice-texts.js')
  texts.WAIT.SETTLE_MS = 5
  texts.WAIT.GAP_MS = 5
  const sent = (type) =>
    app.ipc.sent.map(({ data }) => decode(data)).filter((m) => m?.type === type)
  const toAi = (kind) =>
    app.ipc.sent
      .filter(({ worker }) => worker === '/workers/qvac.js')
      .map(({ data }) => decode(data))
      .filter((m) => m?.t === kind)
  const fromAi = (message) => app.ipc.ai(new TextEncoder().encode(JSON.stringify(message)))
  const events = await app.load('js/events.js')
  return { app, sent, toAi, fromAi, events }
}

const status = (asr) => ({
  t: 'status',
  asr: { downloaded: asr },
  llm: { downloaded: [] },
  embed: { model: 'EMBEDDINGGEMMA_300M_Q4_0', cached: false, downloaded: [] },
  memory: 16e9
})

test(
  'should transcribe a voice message by itself, one at a time and never in a call',
  { skip: isBare },
  async (t) => {
    const { app, sent, toAi, fromAi, events } = await start(t)
    fromAi(status([]))
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    t.is(sent('get-voice-pending').length, 0, 'no transcription model, nothing asked')

    fromAi(status(['WHISPER_BASE_Q8_0']))
    events.emit('call-state', { roomId: ROOM, name: 'Room' })
    app.frame({ type: 'messages', roomId: ROOM, messages: [{ id: CLIP, voice: true }] })
    await app.settle(30)
    t.is(sent('get-voice-pending').length, 0, 'nothing in a call')

    events.emit('call-state', null)
    await app.settle(30)
    t.is(sent('get-voice-pending').length, 1, 'once the call ends, it asks what is left')
    app.frame({ type: 'voice-pending', clips: [{ roomId: ROOM, clipId: CLIP }] })
    await app.settle(10)
    t.alike(sent('get-clip').at(-1), { type: 'get-clip', roomId: ROOM, clipId: CLIP })
    app.frame({
      type: 'clip',
      roomId: ROOM,
      clipId: CLIP,
      done: true,
      meta: { duration: 30000, waveform: [] },
      fragments: [{ fragIdx: 0, link: 'http://127.0.0.1:1/0' }]
    })
    await app.settle(30)
    const asked = toAi('transcribe')
    t.is(asked.length, 1, 'thirty seconds of speech: its first piece')
    fromAi({ t: 'transcript', id: asked[0].id, text: ' Send Bea the invoice ', segments: [] })
    await app.settle(30)
    t.is(toAi('transcribe').length, 2, 'then the next')
    fromAi({ t: 'transcript', id: toAi('transcribe')[1].id, text: '', segments: [] })
    await app.settle(30)
    t.alike(sent('set-voice-text'), [
      { type: 'set-voice-text', roomId: ROOM, clipId: CLIP, text: 'Send Bea the invoice' }
    ])
    t.alike(sent('get-voice-pending').at(-1).skip, [CLIP], 'and asks for the next one, past it')
    app.frame({ type: 'voice-pending', clips: [{ roomId: ROOM, clipId: CLIP }] })
    await app.settle(30)
    t.is(sent('get-clip').length, 1, 'never the same one twice in a run')
  }
)

test(
  'should read the pictures of messages once the text reading model is here, never in a call',
  { skip: isBare },
  async (t) => {
    const { app, sent, toAi, fromAi, events } = await start(t)
    const PICTURE = '001760850000000-0a1b2c3f'
    fromAi({ ...status([]), ocr: { downloaded: [] } })
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    t.is(sent('get-picture-pending').length, 0, 'no text reading model, nothing asked')
    events.emit('call-state', { roomId: ROOM, name: 'Room' })
    fromAi({ ...status([]), ocr: { downloaded: ['OCR_DOCTR_RECOGNIZER'] } })
    await app.settle(30)
    t.is(sent('get-picture-pending').length, 0, 'nothing in a call')
    events.emit('call-state', null)
    await app.settle(30)
    t.is(
      sent('get-picture-pending').length,
      1,
      'once the call ends, it asks which pictures are left'
    )
    t.is(sent('get-voice-pending').length, 0, 'and no voice messages with no transcription model')
    app.frame({ type: 'picture-pending', pictures: [{ roomId: ROOM, messageId: PICTURE }] })
    await app.settle(30)
    t.alike(
      sent('get-files').map(({ roomId, messageId }) => [roomId, messageId]),
      [[ROOM, PICTURE]],
      'it fetches the picture to read it'
    )

    const creating = document.createElement
    document.createElement = (tag) =>
      tag === 'canvas'
        ? {
            getContext: () => ({ fillRect() {}, drawImage() {} }),
            toBlob: (done) => done(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xdb])]))
          }
        : creating.call(document, tag)
    window.createImageBitmap = () => Promise.resolve({ width: 4000, height: 3000, close() {} })
    globalThis.fetch = (link) =>
      Promise.resolve({
        ok: true,
        headers: { get: () => (link.endsWith('.png') ? 'image/png' : 'application/pdf') },
        blob: () => Promise.resolve(new Blob(['png']))
      })
    t.teardown(() => {
      if (globalThis.document) document.createElement = creating
    })
    app.frame({
      type: 'files',
      roomId: ROOM,
      messageId: PICTURE,
      files: [{ link: 'http://127.0.0.1/report.pdf' }, { link: 'http://127.0.0.1/board.png' }]
    })
    await app.settle(30)
    const asked = toAi('read-image')
    t.is(asked.length, 1, 'the picture goes to the reader, the PDF before it is skipped')
    t.ok(asked[0].image.startsWith('/9j/'), 'as a JPEG')
    fromAi({ t: 'image-read', id: asked[0].id, text: 'Q3 roadmap' })
    await app.settle(30)
    t.alike(
      sent('set-picture-text').map(({ roomId, messageId, text }) => [roomId, messageId, text]),
      [[ROOM, PICTURE, 'Q3 roadmap']],
      'its words are kept on this computer'
    )

    app.frame({ type: 'picture-text', roomId: ROOM, messageId: PICTURE })
    await app.settle(30)
    const BROKEN = '001760850000000-0a1b2c40'
    app.frame({ type: 'picture-pending', pictures: [{ roomId: ROOM, messageId: BROKEN }] })
    await app.settle(30)
    app.frame({
      type: 'files',
      roomId: ROOM,
      messageId: BROKEN,
      files: [{ link: 'http://127.0.0.1/x.png' }]
    })
    await app.settle(30)
    const again = toAi('read-image').at(-1)
    t.not(again.id, asked[0].id, 'the next picture goes to the reader')
    fromAi({ t: 'error', id: again.id, message: 'That picture is too detailed to read' })
    await app.settle(60)
    t.is(sent('set-picture-text').length, 1, 'a read that fails keeps nothing')
    t.ok(
      sent('get-picture-pending').at(-1).skip.includes(BROKEN),
      'and it is not asked for again this session'
    )

    const LATE = '001760850000000-0a1b2c41'
    app.frame({ type: 'picture-pending', pictures: [{ roomId: ROOM, messageId: LATE }] })
    await app.settle(30)
    app.frame({
      type: 'files',
      roomId: ROOM,
      messageId: LATE,
      files: [{ link: 'http://127.0.0.1/y.png' }]
    })
    await app.settle(30)
    fromAi({ t: 'image-read', id: toAi('read-image').at(-1).id, text: 'Late words' })
    await app.settle(30)
    const i18n = await app.load('js/i18n.js')
    i18n.setLanguage('pt-BR')
    app.frame({ type: 'error', request: 'set-picture-text', roomId: ROOM, message: 'Log in first' })
    await app.settle(30)
    t.absent(
      [...app.reported, ...app.uncaught].some((err) =>
        /^(Log in first|Entre na conta primeiro)$/.test(String(err?.message ?? err))
      ),
      'a device logged out meanwhile is no error'
    )
  }
)
