// Scheduled meetings: ana schedules a Standup two minutes out from its template (three agenda
// items, every weekday); bruno sees it in Upcoming, on the room's card and on the header chip, and
// answers Going; ana sees "1 going". The reminder strip shows on both and both ask the main process
// for the notification. The .ics is well formed (the weekday RRULE, DTSTART in its zone, bruno
// ACCEPTED, the agenda in DESCRIPTION). Both join from Upcoming: the lobby names the meeting and
// the call opens on its Agenda; ana checks item 1 off and bruno's agenda moves to item 2. After the
// call, the notes are named after the meeting and the minutes go item by item, covered or not
const fs = require('fs')
const path = require('path')
const { ipcMain, session } = require('electron')

const ROOM = (h) => `Standups ${h.tag}`
const TITLE = 'Standup'
const ITEMS = ['Yesterday', 'Today', 'Blockers']

module.exports = {
  order: 40,
  plan: [['a', 'b']],
  timeout: 900000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      const notified = watchNotify(h)
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-joined', 300000)
      await h.expect(
        () =>
          /2 members/.test(document.querySelector('#pane-chat .chat-header__meta')?.textContent),
        'bruno is in the room'
      )

      // The Standup template, two minutes from now
      await h.header('Schedule a meeting')
      await h.clickSelector('.sched-dialog .sched-template[data-template="standup"]')
      await h.expect(
        () =>
          document.querySelector('.sched-dialog [role="combobox"][aria-label="Repeats"]')?.value ===
            'weekdays' && document.querySelectorAll('.sched-dialog .sched-item').length === 3,
        'the template repeats on weekdays, with three agenda items'
      )
      // two minutes from the next whole minute: the reminder (10 minutes before by default) is due
      const start = new Date(Math.ceil(Date.now() / 60000) * 60000 + 2 * 60000)
      const date = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
      const time = `${pad(start.getHours())}:${pad(start.getMinutes())}`
      await h.type('.sched-dialog #sched-title', TITLE)
      await h.type('.sched-dialog input[type=date]', date)
      await h.type('.sched-dialog input[type=time]', time)
      await h.clickSelector('.sched-dialog button[type=submit]')
      const scheduled = await h.waitMessage(
        'meeting-scheduled',
        () => true,
        30000,
        'the meeting scheduled'
      )
      await h.until(() => !document.querySelector('.sched-dialog'), 'the dialog to close')
      h.check(true, `scheduled ${TITLE} for ${date} ${time}`)
      h.signal('scheduled', { meetingId: scheduled.meetingId, roomId: scheduled.roomId })

      // The reminder: the strip, and the notification asked of main
      await expectReminder(h)
      await h.poll(() => notified.find((n) => n.title?.startsWith(TITLE)), 'the notification')
      h.check(true, 'asked main for the reminder notification')

      // bruno's Going
      await h.untilFile('b-going', 180000)
      await h.clickSelector('#pane-chat .meeting-card__open')
      await h.expect(
        () =>
          [...document.querySelectorAll('.sched-detail h3')].some(
            (el) => el.textContent.trim() === '1 going'
          ),
        'the meeting says 1 going',
        60000
      )

      // The details' More (the calendar, Copy details, Edit) shows over the details (it
      // opened under them once), and Esc closes the menu alone
      await h.clickSelector('.sched-detail .sched-detail__more')
      await h.expect(() => {
        const item = document.querySelector('.menu .menu__item')
        const box = item?.getBoundingClientRect()
        const top = box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return !!top && item.contains(top)
      }, 'the calendar menu shows over the details')
      await h.key('.menu', 'Escape')
      await h.expect(
        () => !document.querySelector('.menu') && !!document.querySelector('.sched-detail'),
        'Esc closes the menu and leaves the details open'
      )

      // The .ics of the series, from the details' More
      const saved = saveDownloads(h)
      await h.clickSelector('.sched-detail .sched-detail__more')
      await h.click('Every one (.ics)', { within: '.menu' })
      const answer = await h.waitMessage('ics', (m) => m.meetingId === scheduled.meetingId)
      const file = await h.poll(() => saved.find((f) => fs.existsSync(f)), 'the .ics saved')
      checkIcs(h, answer.ics, fs.readFileSync(file, 'utf8'), `Bruno ${h.tag}`)
      await h.key('.sched-detail', 'Escape')
      await h.until(() => !document.querySelector('.sched-detail'), 'the details to close')

      // Joining from Upcoming
      await joinFromUpcoming(h, call, ROOM(h))
      h.signal('a-in-call')
      await call.untilTiles(2, 'bruno in the meeting', 120000)
      h.check(true, 'bruno joined the meeting')

      // The agenda: started, and item 1 checked off
      await h.untilFile('b-on-agenda')
      await h.clickSelector('#pane .agenda-now__start')
      await h.expect(
        () =>
          /NOW · 1 OF 3/.test(document.querySelector('#pane .agenda-now__eyebrow')?.textContent),
        'the agenda is on item 1'
      )
      await h.focus()
      await h.clickSelector('#pane .agenda-list__item:first-child .agenda-list__check')
      await h.expect(
        () =>
          document
            .querySelector('#pane .agenda-list__item:first-child')
            ?.classList.contains('is-done') &&
          /NOW · 2 OF 3/.test(document.querySelector('#pane .agenda-now__eyebrow')?.textContent),
        'item 1 checked off: on to item 2'
      )
      h.signal('a-checked')

      // They talk a while, bruno leaves, then ana: the last one out writes the minutes
      await h.untilFile('b-left', 300000)
      await call.untilTiles(1, 'bruno out of the meeting')
      await h.clickSelector('#pane .call__leave')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'the room')
      await meetingNotes(h)
      h.signal('a-done')
      await h.untilFile('b-done', 600000)
    },

    async b(h) {
      const call = require('../lib/calls')(h)
      const notified = watchNotify(h)
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('b-joined')
      await h.untilFile('scheduled', 300000)

      // In Upcoming, on the room's card and on the header's chip
      await h.focus()
      await h.expect(
        (title) =>
          [...document.querySelectorAll('#pane-chat .meeting-card .meeting-card__title')].some(
            (el) => el.textContent.trim() === title
          ),
        "the meeting's card in the room",
        { ms: 120000, args: [TITLE] }
      )
      await h.expect(
        (title) =>
          document
            .querySelector('#pane-chat .meeting-chip:not([hidden]) .meeting-chip__title')
            ?.textContent.trim() === title,
        "the header's chip names it",
        { args: [TITLE] }
      )
      await h.clickSelector('#sidebar .side__upcoming')
      await h.expect(
        (title) =>
          document.getElementById('pane')?.dataset.pane === 'upcoming' &&
          [
            ...document.querySelectorAll(
              '#pane-upcoming .upcoming-hero, #pane-upcoming .upcoming-row'
            )
          ].some((el) => el.textContent.includes(title)),
        'it shows in Upcoming',
        { args: [TITLE] }
      )
      await expectReminder(h)
      await h.poll(() => notified.find((n) => n.title?.startsWith(TITLE)), 'the notification')
      h.check(true, 'asked main for the reminder notification')

      // Going, from the room's card: its buttons are on (this device writes in the room), and
      // the worker takes the answer, which the card shows at once either way
      await h.openRoom(ROOM(h))
      await h.expect(
        () =>
          document.querySelector('#pane-chat .meeting-card .sched-rsvp [data-answer="yes"]')
            ?.disabled === false,
        'Going can be answered here'
      )
      const from = h.worker.messages.length
      await h.clickSelector('#pane-chat .meeting-card .sched-rsvp [data-answer="yes"]')
      await h.expect(
        () =>
          document
            .querySelector('#pane-chat .meeting-card .sched-rsvp [data-answer="yes"]')
            ?.getAttribute('aria-checked') === 'true',
        'answered Going'
      )
      const going = (m) =>
        m.type === 'meetings' &&
        m.meetings.some((meeting) =>
          Object.values(meeting.rsvps).some((answers) => Object.values(answers).includes('yes'))
        )
      const taken = await h.poll(
        () =>
          h.worker.messages
            .slice(from)
            .find((m) => going(m) || (m.type === 'error' && m.request === 'rsvp')),
        'the worker to take the answer',
        60000
      )
      h.check(taken.type === 'meetings', 'the worker took the answer ' + (taken.message || ''))
      h.signal('b-going')

      // Join from Upcoming once ana is in
      await h.untilFile('a-in-call', 300000)
      await joinFromUpcoming(h, call, ROOM(h))
      await call.untilTiles(2, 'ana and me in the meeting')
      h.signal('b-on-agenda')
      await h.untilFile('a-checked')
      await h.expect(
        () =>
          /NOW · 2 OF 3/.test(document.querySelector('#pane .agenda-now__eyebrow')?.textContent) &&
          document.querySelector('#pane .agenda-now__title')?.textContent.trim() === 'Today' &&
          document
            .querySelector('#pane .agenda-list__item:first-child')
            ?.classList.contains('is-done'),
        'my agenda moved to item 2, with item 1 done',
        30000
      )

      // Talk a while for the minutes, then leave first
      await h.sleep(45000)
      await h.clickSelector('#pane .call__leave')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'the room')
      h.signal('b-left')
      await meetingNotes(h)
      h.signal('b-done')
      await h.untilFile('a-done', 600000)
    }
  }
}

function pad(n) {
  return String(n).padStart(2, '0')
}

// Every notification the window asks main for, from now on
function watchNotify(h) {
  const seen = []
  ipcMain.on('app:notify', (evt, options) => {
    if (evt.sender !== h.win.webContents) return
    seen.push(options || {})
    h.log(`notification: ${options?.title} · ${options?.body}`)
  })
  return seen
}

// Downloads go to <work>/downloads instead of a Save dialog; the paths they're saved to
function saveDownloads(h) {
  const dir = path.join(h.work, 'downloads', h.role)
  fs.mkdirSync(dir, { recursive: true })
  const saved = []
  session.defaultSession.on('will-download', (event, item) => {
    const file = path.join(dir, item.getFilename())
    item.setSavePath(file)
    item.once('done', () => saved.push(file))
  })
  return saved
}

function expectReminder(h) {
  return h.expect(
    (title) => {
      const strip = document.querySelector('#pane .reminder:not([hidden])')
      return (
        strip && strip.textContent.includes(title) && /starts in|is on now/.test(strip.textContent)
      )
    },
    'the reminder strip shows',
    { ms: 60000, args: [TITLE] }
  )
}

function checkIcs(h, ics, file, bruno) {
  h.check(file === ics, 'the saved .ics is what get-ics answered')
  const text = ics.replace(/\r?\n[ \t]/g, '') // unfolded
  const lines = text.split(/\r?\n/)
  h.check(/^BEGIN:VCALENDAR\r\n/.test(ics) && /END:VCALENDAR\r?\n?$/.test(ics), 'a VCALENDAR')
  h.check(lines.includes('BEGIN:VEVENT') && lines.includes('END:VEVENT'), 'with a VEVENT')
  h.check(lines.includes('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'), 'RRULE every weekday')
  h.check(
    lines.some((line) => /^DTSTART;TZID=[\w/+-]+:\d{8}T\d{6}$/.test(line)),
    'DTSTART;TZID= in its zone'
  )
  h.check(lines.includes('BEGIN:VTIMEZONE'), 'with its VTIMEZONE')
  h.check(
    lines.some((line) => line.startsWith('SUMMARY:' + TITLE)),
    'SUMMARY is the title'
  )
  const attendee = lines.find((line) => line.startsWith('ATTENDEE') && line.includes(bruno))
  h.check(!!attendee && /PARTSTAT=ACCEPTED/.test(attendee), 'bruno ACCEPTED')
  const description = lines.find((line) => line.startsWith('DESCRIPTION:')) || ''
  h.check(
    ITEMS.every((item) => description.includes(item)),
    'the agenda in DESCRIPTION'
  )
  h.check(
    ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75),
    'lines folded at 75 octets'
  )
  h.log('ics: ' + JSON.stringify(ics.slice(0, 600)))
}

// Upcoming's Join, then the lobby: it names the meeting, and the call opens on its Agenda
async function joinFromUpcoming(h, call, room) {
  await h.clickSelector('#sidebar .side__upcoming')
  await h.clickSelector('#pane-upcoming .upcoming-hero__join, #pane-upcoming .upcoming-row__join', {
    timeout: 60000
  })
  await call.lobbyReady()
  await h.expect(
    (want) =>
      document.querySelector('#pane .lobby')?.parentElement &&
      document.querySelector('#pane .call__header .call__room')?.textContent.trim() === want,
    `the lobby says "${room} · ${TITLE}"`,
    { args: [`${room} · ${TITLE}`] }
  )
  await call.joinFromLobby()
  await h.expect(
    () =>
      document.querySelector('#pane [data-panel-tab="agenda"]')?.getAttribute('aria-selected') ===
      'true',
    'the call opens on its Agenda'
  )
}

// After the call: its card in the room, the minutes, and its notes named after the meeting
// with the agenda item by item
async function meetingNotes(h) {
  await h.expect(
    () =>
      [...document.querySelectorAll('#pane-chat .call-card__chip')].some((el) =>
        /Minutes ready/.test(el.textContent)
      ),
    "the call's card says Minutes ready",
    600000
  )
  await h.clickSelector('#pane-chat .call-card__open')
  await h.expect(
    (title) =>
      document.getElementById('pane')?.dataset.pane === 'notes' &&
      document.querySelector('#pane-notes .notes__eyebrow')?.textContent.trim() ===
        `MEETING NOTES · ${title}`,
    'the notes are named after the meeting',
    { ms: 30000, args: [TITLE] }
  )
  const rows = await h.expect(() => {
    const items = [...document.querySelectorAll('#pane-notes .notes-agenda__item')]
    return items.length === 3
      ? items.map((li) => ({
          title: li.querySelector('.notes-agenda__text')?.textContent.trim() || '',
          covered: li.classList.contains('is-covered'),
          missed: li.classList.contains('is-missed')
        }))
      : null
  }, 'the minutes go item by item')
  h.check(
    rows.every((row, i) => row.title.startsWith(ITEMS[i]) && row.covered !== row.missed),
    'each item says covered or not: ' +
      rows.map((row) => `${row.title.split(/\s/)[0]} ${row.covered ? 'covered' : 'not'}`).join(', ')
  )
  h.check(rows[0].covered, 'item 1, checked off in the call, is covered')
  const count = await h.js(
    () => document.querySelector('#pane-notes .notes-agenda__count')?.textContent.trim() || ''
  )
  h.check(
    count === `${rows.filter((row) => row.covered).length} of 3 covered`,
    `the agenda says ${count}`
  )
}
