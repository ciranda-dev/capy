const test = require('brittle')
const fs = require('fs')
const path = require('path')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'notes', 'slides-model.js')
const NAMES = ['mayKeep', 'withPictures', 'lumaOf', 'distance', 'keeps', 'slideId', 'withSlides']
const model = new Function(
  fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '') + `\nreturn { ${NAMES.join(', ')} }`
)()

const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const CALL = '100000000000002-0a0b0c0e'
const PICTURE = 'data:image/jpeg;base64,/9j/4AAQ'

const frame = (value, length = 8) => new Uint8Array(length).fill(value)

test('should keep a screen once it holds still on something new', (t) => {
  const { keeps, distance, lumaOf } = model
  t.alike(
    [...lumaOf(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]))],
    [255, 0, 76]
  )
  t.is(distance(frame(0), frame(255)), 1)
  t.is(distance(frame(10), frame(10)), 0)
  t.is(distance(frame(1), null), 1, 'nothing to compare with is all new')
  t.is(distance(frame(1), frame(1, 4)), 1, 'nor is a sample of another size')
  t.absent(keeps(null, null, frame(100)), 'the first sample: not yet still')
  t.ok(keeps(null, frame(100), frame(101)), 'still on its first picture: kept')
  t.absent(keeps(frame(100), frame(100), frame(102)), 'still, but nothing new')
  t.absent(keeps(frame(100), frame(30), frame(200)), 'new, but still moving')
  t.ok(keeps(frame(100), frame(200), frame(200)), 'new and still: the next slide')
  t.absent(keeps(frame(100), frame(110), frame(110)), 'a clock or a cursor moving is nothing new')
  t.ok(keeps(frame(100), frame(120), frame(120)), 'a little more than that is')
  t.absent(keeps(null, frame(100), frame(106)), 'still is nearly the same, not just alike')
})

test('should fit a slide into its side and give each one its id', (t) => {
  const { slideId } = model
  const JPEG = path.join(__dirname, '..', 'renderer', 'js', 'media', 'jpeg.js')
  const { fitOf } = new Function(
    fs
      .readFileSync(JPEG, 'utf8')
      .replace(/^import .*$/gm, '')
      .replace(/^export /gm, '') + '\nreturn { fitOf }'
  )()
  t.alike(fitOf(1920, 1080, 960), { width: 960, height: 540 })
  t.alike(fitOf(1080, 1920, 960), { width: 540, height: 960 })
  t.alike(fitOf(640, 360, 960), { width: 640, height: 360 }, 'never larger than it is')
  t.alike(fitOf(4000, 1, 960), { width: 960, height: 1 })
  t.is(slideId({ key: 'k', startMs: 5 }), 'slide:k:5')
})

test('should keep slides only where the call lets it, half of them at most of a screen', (t) => {
  const { mayKeep } = model
  const ok = { secure: false, transcribe: true, mayRecord: true, kept: 0, screens: 0, page: 0 }
  t.ok(mayKeep(ok, 40))
  t.ok(mayKeep({ ...ok, transcribe: undefined }, 40), 'transcription is on unless turned off')
  t.absent(mayKeep({ ...ok, secure: true }, 40), 'never in a secure room')
  t.absent(mayKeep({ ...ok, transcribe: false }, 40), 'nor with transcription off')
  t.absent(mayKeep({ ...ok, mayRecord: false }, 40), 'nor when the room’s rule says no')
  t.absent(mayKeep({ ...ok, mayRecord: undefined }, 40), 'nor before the rule is known')
  t.absent(mayKeep({ ...ok, kept: 40, page: 3 }, 40), 'nor past the call’s slides')
  t.absent(mayKeep({ ...ok, kept: 20, screens: 20 }, 40), 'a screen keeps half of them')
  t.ok(mayKeep({ ...ok, kept: 20, screens: 20, page: 3 }, 40), 'and leaves the rest to a deck')
})

test('should give the notes their pictures, and none an older worker sent', (t) => {
  const pictures = new Map([['slide:k:5', 'data:image/jpeg;base64,x']])
  const notes = {
    callId: 'c',
    slides: [
      { key: 'k', startMs: 5 },
      { key: 'k', startMs: 9 }
    ]
  }
  t.alike(model.withPictures(notes, pictures).slides, [
    { key: 'k', startMs: 5, picture: 'data:image/jpeg;base64,x' },
    { key: 'k', startMs: 9, picture: null }
  ])
  t.alike(model.withPictures({ callId: 'c' }, pictures), { callId: 'c', slides: [] })
})

test('should put the slides with text among the transcript the minutes read', (t) => {
  const transcript = [
    { name: 'Ana', startMs: 1000, text: 'Hello' },
    { name: 'Bo', startMs: 9000, text: 'Next' }
  ]
  const slides = [
    { key: 'k', startMs: 5000, page: 2, text: 'Roadmap' },
    { key: 'k', startMs: 2000, page: 0, text: '' },
    null
  ]
  t.alike(
    model.withSlides(transcript, slides, () => 'Cy'),
    [
      { name: 'Ana', startMs: 1000, text: 'Hello' },
      { name: 'Cy', startMs: 5000, text: 'Roadmap', slide: true },
      { name: 'Bo', startMs: 9000, text: 'Next' }
    ]
  )
  t.alike(
    model.withSlides(transcript, undefined, () => ''),
    transcript,
    'an older worker sends none'
  )
})

async function booted(t) {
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
  const sentOf = (type) =>
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === type)
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2 }
    ]
  })
  return { app, sentOf }
}

const notes = () => ({
  type: 'notes',
  roomId: ROOM,
  callId: CALL,
  startedAt: Date.now() - 3600000,
  endedAt: Date.now() - 1800000,
  people: [{ key: ME }, { key: BO }],
  segments: [
    { key: BO, startMs: 1000, endMs: 2000, text: 'Let me show the plan', lang: 'en' },
    { key: BO, startMs: 70000, endMs: 71000, text: 'That was it', lang: 'en' }
  ],
  slides: [
    { key: BO, startMs: 4000, page: 3, text: 'Roadmap 2027: beta, installer' },
    { key: BO, startMs: 30000, page: 0, text: '' },
    { key: BO, startMs: 40000, page: 0, text: 'No picture' }
  ],
  marks: [],
  polls: [],
  meeting: null,
  minutes: {
    title: 'Planning',
    summary: 'We planned the release.',
    decisions: [],
    actionItems: [],
    topics: [
      { title: 'Release', summary: 'When it ships' },
      { title: 'Roadmap', summary: 'The beta and the installer' }
    ],
    openQuestions: [],
    nextSteps: [],
    by: BO,
    at: Date.now() - 1000,
    model: 'qwen3-1.7b',
    digest: '0'.repeat(64),
    approvedBy: [],
    approvedEarlier: [],
    mayApprove: false
  }
})

test(
  'the minutes list the slides and cite them, and the transcript shows each at its moment',
  { skip: isBare },
  async (t) => {
    const { app, sentOf } = await booted(t)
    const events = await app.load('js/events.js')
    events.emit('open-notes', { roomId: ROOM, callId: CALL })
    await app.settle(20)
    app.frame(notes())
    await app.settle(20)
    t.is(sentOf('get-slide-pictures').length, 1, 'the pictures are asked for once')
    app.frame({
      type: 'slide-pictures',
      roomId: ROOM,
      callId: CALL,
      pictures: [
        { key: BO, startMs: 4000, picture: PICTURE },
        { key: BO, startMs: 30000, picture: PICTURE },
        { key: BO, startMs: 40000, picture: 'javascript:alert(1)' }
      ]
    })
    app.frame(notes())
    await app.settle(20)
    t.is(sentOf('get-slide-pictures').length, 1, 'and kept while the slides are the same')

    const asked = sentOf('get-moments').pop()
    t.alike(
      asked.minutes.topics,
      [
        { title: 'Release', summary: 'When it ships' },
        { title: 'Roadmap', summary: 'The beta and the installer' }
      ],
      'the topics are asked for'
    )
    const titles = [...document.querySelectorAll('.notes-section__title')].map(
      (node) => node.textContent
    )
    t.ok(titles.includes('Slides'), 'a Slides section')
    const items = [...document.querySelectorAll('.notes-slide')]
    t.is(items.length, 3)
    t.is(items[0].querySelector('.notes-slide__when').textContent, '0:04 · Page 3')
    t.is(items[0].querySelector('.notes-slide__text').textContent, 'Roadmap 2027: beta, installer')
    t.is(items[1].querySelector('.notes-slide__when').textContent, '0:30 · Shared screen')
    t.ok(
      items[0].querySelector('img.notes-slide__picture').src.startsWith('data:image/jpeg;base64,')
    )
    t.absent(items[2].querySelector('img'), 'only a JPEG the worker gave is shown')

    app.frame({
      type: 'moments',
      roomId: ROOM,
      callId: CALL,
      ask: asked.ask,
      moments: {
        decisions: [],
        actionItems: [],
        topics: [null, { key: BO, startMs: 4000, page: 3 }]
      }
    })
    await app.settle(20)
    const chip = document.querySelector('.notes-topic__slide')
    t.ok(chip, 'the topic cites its slide')
    t.is(chip.textContent, 'Shown at 0:04 · Page 3')
    chip.click()
    await app.settle(20)

    const rows = [...document.querySelectorAll('.notes-mark--slide')]
    t.is(rows.length, 3, 'every slide in the transcript')
    t.ok(rows[0].classList.contains('is-found'), 'the cited one, found')
    t.is(rows[0].querySelector('.notes-mark__kind').textContent, 'Page 3')
    t.is(rows[0].querySelector('.notes-mark__by').textContent, 'shown by Bo')
    t.ok(rows[0].querySelector('.notes__comment-line'), 'it opens the replay at its moment')
    const order = [...document.querySelectorAll('.notes-transcript > li')].map((node) =>
      node.classList.contains('notes-mark--slide') ? 'slide' : 'turn'
    )
    t.alike(order, ['turn', 'slide', 'slide', 'slide', 'turn'], 'by moment, between what was said')
    t.ok(
      rows[0].querySelector('.notes-slide__frame .privacy-veil'),
      'the privacy screen can veil it'
    )
  }
)
