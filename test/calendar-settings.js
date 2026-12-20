// Settings · Calendar: the .ics files imported on this device ('get-calendars', 'import-calendar',
// 'remove-calendar' to capy-worker's calendars.js), and Answer from my calendar on a find-a-time
// card ('answer-from-calendar'): the whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const PID = '100000000000001-0a0b0c0d'
const DAY = 24 * 3600 * 1000

async function booted(t) {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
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
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, role: 'owner' },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2 }
    ]
  })
  await app.settle(20)
  return { app, sentOf }
}

const calendars = (list, locked = false) => ({ type: 'calendars', locked, calendars: list })
const WORK = {
  id: '0123456789abcdef',
  name: 'Work',
  at: Date.now() - 3 * DAY,
  events: 212,
  partial: 0
}
const ONE = {
  id: 'fedcba9876543210',
  name: 'A very long calendar name '.repeat(4),
  at: Date.now() - 60000,
  events: 1,
  partial: 2
}

test(
  'the Calendar tab: empty, imported, an import, a bad file, a removal',
  { skip: isBare },
  async (t) => {
    const { app, sentOf } = await booted(t)
    t.ok(sentOf('get-calendars').length > 0, 'asked once the rooms are here')
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'calendar' })
    await app.settle(50)
    const pane = () => document.querySelector('.set-main .set-panel')
    t.is(pane().querySelector('.set-hero__title').textContent, 'Calendar')
    t.ok(pane().textContent.includes('No calendars yet'))
    t.ok(
      pane().textContent.includes(
        'Nothing imported yet, so you answer each proposed time yourself.'
      )
    )
    t.ok(pane().querySelector('.set-hint').textContent.startsWith('To get the file:'))

    app.frame(calendars([], true))
    await app.settle(10)
    t.ok(
      pane().textContent.includes(
        'Your calendars couldn’t be opened on this device. Import them again.'
      )
    )

    app.frame(calendars([WORK, ONE]))
    await app.settle(10)
    t.ok(pane().textContent.includes('2 calendars'))
    t.ok(pane().textContent.includes('Last imported 1 minute ago.'), 'the newest import')
    const names = [...pane().querySelectorAll('.set-cal-name')]
    t.alike(
      names.map((name) => name.textContent),
      [WORK.name, ONE.name]
    )
    t.is(names[1].title, ONE.name, 'a long name in full on hover')
    const lines = [...pane().querySelectorAll('.set-item__sub')].map((line) => line.textContent)
    t.ok(lines.includes('212 events · Imported 3 days ago'))
    t.ok(
      lines.includes(
        '1 event · Imported 1 minute ago · 2 repeating events read at their first time only'
      )
    )

    // An import: the system's file picker gives a path; the worker reads the file
    const picker = pane().querySelector('input')
    t.is(picker.accept, '.ics,text/calendar')
    const add = [...pane().querySelectorAll('button')].find(
      (b) => b.textContent === 'Import .ics file'
    )
    window.bridge.pathForFile = (file) => '/Users/ana/' + file.name
    picker.files = [{ name: 'work.ics' }]
    picker.dispatchEvent(new window.Event('change'))
    await app.settle(10)
    const sent = sentOf('import-calendar').at(-1)
    t.is(sent.file, '/Users/ana/work.ics')
    t.ok(typeof sent.tz === 'string' && sent.tz.length > 0, 'with this device’s zone')
    t.ok(add.disabled, 'busy while it reads')
    t.is(add.textContent, 'Importing…')
    app.frame({ type: 'calendar-imported', ref: sent.ref, calendar: { ...WORK, replaced: true } })
    await app.settle(10)
    t.absent(add.disabled)
    t.is(add.textContent, 'Import .ics file')
    t.is(
      add.closest('.set-item').querySelector('.set-item__sub').textContent,
      'Work imported again: this copy replaces the older one.'
    )

    picker.files = [{ name: 'notes.txt' }]
    picker.dispatchEvent(new window.Event('change'))
    await app.settle(10)
    const bad = sentOf('import-calendar').at(-1)
    app.frame({
      type: 'error',
      request: 'import-calendar',
      message: 'This file isn’t a calendar Capy can read'
    })
    await app.settle(10)
    const line = add.closest('.set-item').querySelector('.set-item__sub')
    t.ok(bad.ref !== sent.ref)
    t.is(line.textContent, 'This file isn’t a calendar Capy can read')
    t.ok(line.classList.contains('set-item__sub--error'))
    t.is(line.getAttribute('role'), 'alert')

    window.bridge.pathForFile = () => ''
    picker.files = [{ name: 'cloud.ics' }]
    picker.dispatchEvent(new window.Event('change'))
    await app.settle(10)
    t.is(line.textContent, 'Capy couldn’t read this file. Choose an .ics file on this device.')

    // Remove asks first, then tells the worker
    const remove = pane().querySelectorAll('.set-item__actions button')
    ;[...remove].find((b) => b.textContent === 'Remove').click()
    await app.settle(20)
    const dialog = document.querySelector('dialog.set-modal')
    t.is(dialog.querySelector('.set-modal__title').textContent, 'Remove Work?')
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Remove calendar').click()
    dialog.dispatchEvent(new window.Event('close')) // the fake dialog's close() fires nothing
    await app.settle(20)
    t.alike(sentOf('remove-calendar').at(-1), { type: 'remove-calendar', id: WORK.id })
    app.frame(calendars([ONE]))
    await app.settle(20)
    t.alike(
      [...pane().querySelectorAll('.set-cal-name')].map((name) => name.textContent),
      [ONE.name]
    )
    t.alike(app.uncaught, [])
  }
)

test('a find-a-time card answers from your calendar', { skip: isBare }, async (t) => {
  const { app, sentOf } = await booted(t)
  const pad = (n) => String(n).padStart(2, '0')
  const at = new Date(Date.now() + 2 * DAY)
  const date = at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate())
  const proposal = {
    id: PID,
    organizer: BO,
    at: Date.now() - 60000,
    title: 'Design review',
    description: '',
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    minutes: 30,
    repeat: { freq: 'none', days: [], until: null },
    agenda: [],
    template: 'meeting',
    slots: [
      { date, time: '14:00' },
      { date, time: '15:00' }
    ],
    answers: {
      counts: [
        [0, 0, 0],
        [0, 0, 0]
      ],
      voters: [
        [[], [], []],
        [[], [], []]
      ],
      voted: 0,
      missing: 2,
      everyone: false,
      mine: null,
      closed: null
    },
    picked: null,
    mayPick: false,
    mayCancel: false
  }
  const line = {
    id: Date.now() - 50000 + '-00000001',
    at: Date.now() - 50000,
    from: BO,
    mine: false,
    verified: true,
    sealed: true,
    text: 'Proposed times for “Design review”',
    proposal: { id: PID }
  }
  app.frame({ type: 'proposals', roomId: ROOM, proposals: [proposal] })
  app.frame({ type: 'messages', roomId: ROOM, messages: [line] })
  await app.settle(40)
  const card = () => document.querySelector('.meeting-card--proposal')
  t.absent(card().querySelector('.proposal__calendar'), 'no calendar imported: no button')

  app.frame(calendars([WORK]))
  app.frame({ type: 'proposals', roomId: ROOM, proposals: [proposal] })
  await app.settle(40)
  const go = card().querySelector('.proposal__calendar')
  t.ok(go.textContent.includes('Answer from my calendar'))
  go.click()
  await app.settle(10)
  const asked = sentOf('answer-from-calendar').at(-1)
  t.is(asked.roomId, ROOM)
  t.is(asked.proposalId, PID)
  t.ok(go.disabled, 'busy until the worker says')
  app.frame({
    type: 'error',
    request: 'answer-from-calendar',
    roomId: ROOM,
    message: 'This is closed'
  })
  await app.settle(10)
  t.absent(go.disabled)
  t.ok(
    [...document.querySelectorAll('.toast, [role=status]')].some((n) =>
      n.textContent.includes('Couldn’t answer from your calendar')
    ),
    'a refusal says why'
  )
  go.click()
  await app.settle(10)
  const again = sentOf('answer-from-calendar').at(-1)
  app.frame({
    type: 'calendar-answered',
    roomId: ROOM,
    ref: again.ref,
    proposalId: PID,
    answers: ['no', 'yes']
  })
  await app.settle(10)
  t.absent(go.disabled)
  t.absent(sentOf('answer-times').length, 'the worker sent the answers itself')
  app.frame({
    type: 'proposals',
    roomId: ROOM,
    proposals: [{ ...proposal, answers: { ...proposal.answers, mine: [0, 2], voted: 1 } }]
  })
  await app.settle(40)
  t.absent(card().querySelector('.proposal__calendar'), 'answered: changes are made by hand')
  t.alike(app.uncaught, [])
})
