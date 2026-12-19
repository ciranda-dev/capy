// The end of a meeting and the start of the next, with two apps. Ana schedules a daily "Weekly
// sync" and both open a call that is yesterday's occurrence: the lobby has a "Last time" card (the
// first, so nothing before it) of one size before and after its answer. In the call the item on
// counts down; ana makes it run over and both devices say "Roadmap review: 1 min over" in a box
// that was already there (nothing moves), with a Move on vote that needs both: ana votes (1 of 2),
// bruno votes and the agenda moves on for both, the item checked off. Ana adds an item on the fly
// and ends the agenda; the ones nobody got to are listed on both, ana (the organizer) puts them on
// the next meeting and bruno is told they wait under Last time. The call has a decision, a task and
// a note's checkbox. Bruno leaves first and ana last: both rooms get one recap card with what the
// call has (and nothing else), and "Schedule the next one" opens the dialog with the agenda and the
// people who came. Then the call after the next one (tomorrow's, or the day after's late in this
// computer's day): the lobby's Last time shows yesterday's decision, open task, notes and what it
// left out, and in the call the one item its agenda lacks is offered with a click.
const { ask, latest, roomIdOf } = require('../lib/kit')

const ROOM = (h) => `Sync ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const DAY = 86400000
const iso = (at) => new Date(at).toISOString().slice(0, 10)
// A daily UTC meeting at `time` for `minutes`: the first occurrence after `after` that hasn't
// ended before the start of this computer's day (what Upcoming lists, so what the app takes for
// the next meeting), and the one after it
function nextOccurrences(after, time, minutes) {
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  let day = Date.parse(after + 'T00:00:00Z') + DAY
  while (Date.parse(iso(day) + 'T' + time + ':00Z') + minutes * 60000 <= startOfDay.getTime()) {
    day += DAY
  }
  return { next: iso(day), later: iso(day + DAY) }
}
const AGENDA = [
  { id: 'r1', title: 'Roadmap review', minutes: 1, owner: null, notes: '' },
  { id: 'h2', title: 'Hiring plan', minutes: 5, owner: null, notes: '' },
  { id: 'b3', title: 'Budget', minutes: 5, owner: null, notes: '' }
]

module.exports = {
  order: 128,
  plan: [['a', 'b']],
  timeout: 600000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-joined', 300000)
      const roomId = await roomIdOf(h, ROOM(h))

      // A daily meeting that began two days ago
      const at = Date.now() - 3 * 3600000
      const time = new Date(at).toISOString().slice(11, 16)
      const ref = 'sched-' + h.tag
      const { meetingId } = await ask(
        h,
        {
          type: 'schedule-meeting',
          roomId,
          ref,
          meeting: {
            title: 'Weekly sync',
            description: '',
            date: iso(Date.now() - 2 * DAY),
            time,
            tz: 'UTC',
            minutes: 30,
            repeat: { freq: 'daily', days: [], until: null },
            agenda: AGENDA,
            template: 'meeting'
          }
        },
        'meeting-scheduled',
        (m) => m.ref === ref
      )
      const yesterday = iso(Date.now() - DAY)
      // The occurrence "Put on the next meeting" edits, and the one after it for the second call:
      // the first after yesterday's that Upcoming still lists, from the start of this computer's
      // day (an occurrence 3 h ago may already be before it, then the next is tomorrow's)
      const { next: putOn, later } = nextOccurrences(yesterday, time, 30)
      h.signal('scheduled', JSON.stringify({ meetingId, yesterday, later }))

      // The lobby of the first occurrence: a Last time card that says it is the first
      await openCall(h, roomId, meetingId, yesterday)
      await h.expect(
        () => /first/.test(document.querySelector('.lobby__last .last-time__body')?.textContent),
        'the lobby’s Last time says nothing came before'
      )
      await h.shot('lobby-first')
      await call.joinFromLobby()
      h.signal('a-in-call')
      await h.untilFile('b-in-call')
      await call.untilTiles(2)
      await call.tab('agenda')
      const callId = latest(h, 'agenda').callId
      await h.expect(
        () =>
          document.querySelector('.agenda > .last-time:first-child.is-folded') &&
          /none before/.test(document.querySelector('.agenda .last-time__when').textContent),
        'the Agenda tab has the Last time card at its top, folded, saying nothing came before'
      )

      // The item on counts down
      await h.click('Start the agenda', { within: '.agenda-now' })
      await h.expect(
        () => /^0:\d\d left$/.test(document.querySelector('.agenda-now__timer')?.textContent),
        'the item counts down its minute'
      )
      const calm = await layout(h)
      h.signal('a-started')
      await h.untilFile('b-calm')

      // It runs over: the warning and the vote were in the box already
      await send(h, {
        type: 'set-agenda',
        roomId,
        callId,
        agenda: {
          items: AGENDA.map((item) => ({ ...item, done: false, spent: 0 })),
          current: 0,
          since: Date.now() - 130000
        }
      })
      await h.expect(
        () => document.querySelector('.agenda-now.is-over .agenda-now__warn-text')?.textContent,
        'the item is over time'
      )
      h.check(
        (await text(h, '.agenda-now__warn-text')) === 'Roadmap review: 1 min over',
        'the warning names the item and how long it is over: ' +
          (await text(h, '.agenda-now__warn-text'))
      )
      const over = await layout(h)
      h.check(same(calm, over), 'nothing moved when the item ran over')
      await h.shot('over')
      h.signal('a-over')

      // Ana votes: 1 of 2, which is not more than half
      await h.click('Move on', { within: '.agenda-now__warn' })
      await h.expect(
        () => /^1 of 2 needed$/.test(document.querySelector('.agenda-now__count')?.textContent),
        'one vote of two'
      )
      h.check(
        (await h.js(() =>
          document.querySelector('.agenda-now__move').getAttribute('aria-pressed')
        )) === 'true',
        'her button is pressed'
      )
      h.check(
        (await text(h, '.agenda-now__eyebrow')).startsWith('NOW · 1 OF 3'),
        'the agenda has not moved'
      )
      h.signal('a-voted')

      // Bruno's vote makes it more than half: the item is checked off and the next one is on
      await h.expect(
        () => /^NOW · 2 OF \d/.test(document.querySelector('.agenda-now__eyebrow')?.textContent),
        'both voted: on to the second item',
        60000
      )
      await h.expect(
        () =>
          document.querySelector('.agenda-list__item.is-done .agenda-list__title')?.textContent ===
          'Roadmap review',
        'the item they left is checked off'
      )
      h.signal('a-moved-on')

      // An item on the fly, a decision, a task and a note; then the agenda ends with items left
      await h.type('.agenda-add__input', 'Security review')
      await h.clickSelector('.agenda-add__btn')
      await h.expect(
        () => document.querySelectorAll('.agenda-list__item').length === 4,
        'the added item is in the list'
      )
      await ask(h, { type: 'mark-decision', roomId, text: 'Ship the invite QR' }, 'decision-marked')
      await ask(h, { type: 'mark-task', roomId, title: 'Write the release notes' }, 'task-marked')
      await ask(
        h,
        {
          type: 'note-save',
          roomId,
          callId,
          ref: 'n1',
          ops: [
            { id: 'c1', kind: 'check', text: 'Book the QA day', pos: 'i' },
            { id: 'c2', kind: 'check', text: 'Send the deck', done: true, pos: 'r' }
          ]
        },
        'note-saved',
        (m) => m.ref === 'n1'
      )
      await h.untilFile('b-saw-item')
      await h.click('End the agenda here', { within: '.agenda-now' })
      await h.expect(
        () =>
          document.querySelector('.agenda-now__eyebrow')?.textContent === 'AGENDA ENDED' &&
          document.querySelectorAll('.agenda-left__item').length === 3,
        'the agenda ended with three items left'
      )
      h.check(
        (await h.js(() =>
          [...document.querySelectorAll('.agenda-left__item')].map((el) => el.textContent).join()
        )) === 'Hiring plan,Budget,Security review',
        'the ones nobody got to are listed'
      )
      await h.shot('left')
      h.signal('a-ended')

      // The organizer puts them on the next meeting (the ones it lacks)
      await h.click('Put on the next meeting', { within: '.agenda-left' })
      const next = await h.poll(
        () =>
          latest(h, 'meetings', (m) =>
            m.meetings.some((one) => one.id === meetingId && one.changes[putOn]?.agenda)
          ),
        'the next occurrence has an agenda of its own now',
        60000
      )
      const agenda = next.meetings.find((one) => one.id === meetingId).changes[putOn].agenda
      h.check(
        agenda.map((item) => item.title).join() ===
          'Roadmap review,Hiring plan,Budget,Security review',
        'the next meeting’s agenda has Security review added once: ' +
          agenda.map((item) => item.title).join()
      )
      h.signal('a-put')

      // Bruno leaves first, ana last: one recap each
      await h.untilFile('b-left')
      await h.leaveCall()
      await h.expect(
        () => document.querySelectorAll('#pane-chat .recap-card').length === 1,
        'one recap card in the room',
        { ms: 90000 }
      )
      await recapChecks(h)
      await h.shot('recap')
      h.signal('a-recap')

      // Schedule the next one: the dialog opens with the agenda and the people who came
      await h.click('Schedule the next one', { within: '.recap-card' })
      await h.expect(
        () =>
          document.querySelector('.sched-dialog #sched-title')?.value === 'Weekly sync' &&
          document.querySelectorAll('.sched-dialog .sched-item').length === 4,
        'the dialog has the title and the four items of the agenda'
      )
      const people = await h.js(() => document.querySelector('.sched-dialog textarea')?.value)
      h.check(
        people.includes(ANA(h)) && people.includes(BRUNO(h)),
        'and the people who came in the description: ' + people
      )
      await h.shot('schedule-next')
      await h.key('.sched-dialog', 'Escape')
      await h.until(() => !document.querySelector('.sched-dialog'), 'the dialog to close')

      // The call after the next one: Last time is yesterday's
      await h.untilFile('b-recap')
      await openCall(h, roomId, meetingId, later)
      await lastTimeChecks(h, '.lobby__last .last-time')
      await h.shot('lobby-last-time')
      await call.joinFromLobby()
      h.signal('a-in-call-2')
      await h.untilFile('b-in-call-2')
      await call.untilTiles(2)
      await call.tab('agenda')
      await lastTimeChecks(h, '.agenda .last-time')
      await h.expect(
        () => document.querySelectorAll('.agenda-list__item').length === 3,
        'the later call’s agenda has its own three items'
      )
      await h.clickSelector('.agenda .last-time .last-time__fold') // it comes folded
      await h.expect(
        () => !document.querySelector('.agenda .last-time.is-folded'),
        'Last time opens when asked'
      )
      await h.click('Add to this agenda', { within: '.agenda .last-time' })
      await h.expect(
        () =>
          document.querySelectorAll('.agenda-list__item').length === 4 &&
          [...document.querySelectorAll('.agenda-list__title')].some(
            (el) => el.textContent === 'Security review'
          ),
        'Security review, the one it lacked, is on the agenda'
      )
      await h.shot('last-time-call')
      h.signal('a-added')
      await h.untilFile('b-done')
    },

    async b(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(BRUNO(h), { look: 1 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('b-joined')
      const roomId = await roomIdOf(h, ROOM(h))
      const { meetingId, yesterday, later } = JSON.parse(await h.untilFile('scheduled'))
      await h.waitMessage(
        'meetings',
        (m) => m.roomId === roomId && m.meetings.some((one) => one.id === meetingId),
        60000,
        'the meeting in his list'
      )

      await h.untilFile('a-in-call')
      await openCall(h, roomId, meetingId, yesterday)
      await call.joinFromLobby()
      h.signal('b-in-call')
      await call.untilTiles(2)
      await call.tab('agenda')

      await h.untilFile('a-started')
      await h.expect(
        () => /^0:\d\d left$/.test(document.querySelector('.agenda-now__timer')?.textContent),
        'the countdown shows here too'
      )
      const calm = await layout(h)
      h.signal('b-calm')
      await h.untilFile('a-over')
      await h.expect(
        () => document.querySelector('.agenda-now.is-over .agenda-now__warn-text')?.textContent,
        'the warning shows here'
      )
      h.check(
        (await text(h, '.agenda-now__warn-text')) === 'Roadmap review: 1 min over',
        'the same words: ' + (await text(h, '.agenda-now__warn-text'))
      )
      h.check(same(calm, await layout(h)), 'nothing moved here either')
      await h.untilFile('a-voted')
      await h.expect(
        () => /^1 of 2 needed$/.test(document.querySelector('.agenda-now__count')?.textContent),
        "ana's vote shows here"
      )
      h.check(
        (await h.js(() =>
          document.querySelector('.agenda-now__move').getAttribute('aria-pressed')
        )) === 'false',
        'and my button is not pressed'
      )
      await h.click('Move on', { within: '.agenda-now__warn' })
      await h.expect(
        () => /^NOW · 2 OF \d/.test(document.querySelector('.agenda-now__eyebrow')?.textContent),
        'the agenda moved on here too',
        60000
      )
      await h.untilFile('a-moved-on')
      await h.expect(
        () => document.querySelectorAll('.agenda-list__item').length === 4,
        "ana's added item shows here",
        60000
      )
      h.signal('b-saw-item')
      await h.untilFile('a-ended')
      await h.expect(
        () => document.querySelectorAll('.agenda-left__item').length === 3,
        'the three items left show here'
      )
      h.check(
        /under Last time/.test(await text(h, '.agenda-left__note')),
        'bruno is told they wait under Last time (only the organizer puts them on the next meeting)'
      )
      h.check(
        !(await h.js(() => !!document.querySelector('.agenda-left .btn'))),
        'and has no button for it'
      )
      await h.untilFile('a-put')
      await h.leaveCall()
      h.signal('b-left')

      await h.expect(
        () => document.querySelectorAll('#pane-chat .recap-card').length === 1,
        'one recap card in the room here too',
        { ms: 90000 }
      )
      await recapChecks(h)
      h.signal('b-recap')

      await h.untilFile('a-in-call-2')
      await openCall(h, roomId, meetingId, later)
      await call.joinFromLobby()
      h.signal('b-in-call-2')
      await call.untilTiles(2)
      await call.tab('agenda')
      await lastTimeChecks(h, '.agenda .last-time')
      await h.untilFile('a-added')
      await h.expect(
        () => document.querySelectorAll('.agenda-list__item').length === 4,
        'the item ana added from Last time shows here',
        60000
      )
      h.signal('b-done')
    }
  }
}

// What the recap card says: what the call had and nothing else
async function recapChecks(h) {
  const card = await h.js(() => {
    const box = document.querySelector('#pane-chat .recap-card__box')
    return {
      text: box.textContent,
      tiles: [...box.querySelectorAll('.recap-card__num')].map((el) => el.textContent),
      count: document.querySelectorAll('#pane-chat .recap-card').length
    }
  })
  h.check(card.count === 1, 'exactly one recap')
  for (const want of [
    'Ship the invite QR',
    'Write the release notes',
    'Book the QA day',
    'Hiring plan',
    'Budget',
    'Security review',
    'Schedule the next one'
  ]) {
    h.check(card.text.includes(want), `the recap has “${want}”`)
  }
  h.check(card.tiles.join() === '1,1,1/2', `the tiles count what is there: ${card.tiles.join(' ')}`)
  h.check(
    /(\d+ min|under a minute) of 30 min planned/.test(card.text),
    'it says how long against the plan'
  )
  h.check(/came/.test(card.text), 'it says who came')
}

// Yesterday's call, as Last time shows it
async function lastTimeChecks(h, root) {
  await h.expect(
    (selector) => {
      const body = document.querySelector(selector + ' .last-time__body')
      return /Ship the invite QR/.test(body?.textContent)
    },
    'Last time has yesterday’s decision',
    { args: [root], ms: 30000 }
  )
  const body = await h.js(
    (selector) => document.querySelector(selector + ' .last-time__body').textContent,
    root
  )
  h.check(body.includes('Write the release notes'), 'and its open task')
  h.check(body.includes('Book the QA day'), 'and its notes')
  h.check(body.includes('Security review'), 'and the item it left out')
}

// Opens the lobby of a call that is an occurrence of the meeting, as the schedule's Join does
function openCall(h, roomId, meetingId, occurrence) {
  return h.js(
    async (room, ref) => {
      const events = await import('./js/events.js')
      events.emit('open-call', { roomId: room, meeting: ref })
      return true
    },
    roomId,
    { meetingId, occurrence }
  )
}

function send(h, message) {
  return h.js(
    (worker, text) => window.bridge.writeWorkerIPC(worker, text),
    '/workers/main.js',
    JSON.stringify(message)
  )
}

function text(h, selector) {
  return h.js((sel) => document.querySelector(sel)?.textContent || '', selector)
}

// The boxes of the current card, the list under it and the box for the warning
function layout(h) {
  return h.js(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect()
      return [r.top, r.left, r.width, r.height].map((n) => Math.round(n * 10) / 10)
    }
    return ['.agenda-now', '.agenda-now__over', '.agenda-now__row', '.agenda-list'].map(
      (selector) => box(document.querySelector(selector))
    )
  })
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
