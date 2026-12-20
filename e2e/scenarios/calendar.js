const fs = require('fs')
const path = require('path')

// Find a time from your own calendar: Settings → Calendar imports .ics files (a bad file says
// so), the list shows them, and a proposal's card answers every time from them; the room gets
// the answers only. Light and dark, Arabic, a small window, many calendars
const ROOM = (h) => `Calendar ${h.tag}`
const TITLE = 'Planning'
const CARD = '#pane-chat .meeting-card--proposal'
const PICKER = '.set-main input[type=file]'

module.exports = {
  order: 136,
  simple: true,
  plan: [['a']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      const files = writeFiles(h)

      await settings.open('Appearance')
      await h.clickSelector('.theme-card[data-theme="light"]')
      await h.until(() => document.documentElement.dataset.theme === 'light', 'light')
      await settings.open('Calendar')
      await h.expect(
        () =>
          document.querySelector('.set-main .set-hero__meta')?.textContent === 'No calendars yet',
        'empty: no calendars yet'
      )
      await settled(h)
      await h.shot('calendar-empty')

      await h.pick(files.bad, PICKER)
      await h.expect(
        () =>
          document.querySelector('.set-main .set-item__sub--error')?.textContent ===
          'This file isn’t a calendar Capy can read',
        'a bad file says so, beside the button'
      )
      await settled(h)
      await h.shot('calendar-error')

      await h.pick(files.work, PICKER)
      await h.expect(
        () => document.querySelector('.set-main .set-cal-name')?.textContent === 'Work',
        'Work is listed'
      )
      await h.expect(
        () =>
          !document.querySelector('.set-main .set-item__sub--error') &&
          [...document.querySelectorAll('.set-main .set-item__sub')].some(
            (line) => line.textContent === '3 events · Imported just now'
          ),
        'the error goes, and the count shows'
      )
      for (const file of files.many) await h.pick(file, PICKER)
      await h.expect(
        () => document.querySelectorAll('.set-main .set-cal-name').length === 9,
        'nine calendars, one with 600 events and a long name'
      )
      await settled(h)
      await h.shot('calendar-many')

      await settings.open('Appearance')
      await h.clickSelector('.theme-card[data-theme="dark"]')
      await h.until(() => document.documentElement.dataset.theme === 'dark', 'dark')
      await settings.open('Calendar')
      await settled(h)
      await h.shot('calendar-dark')
      h.win.setContentSize(760, 560)
      await h.sleep(600)
      await settled(h)
      await h.shot('calendar-small-dark')
      h.win.setContentSize(1280, 800)
      await settings.open('Appearance')
      await h.clickSelector('.theme-card[data-theme="light"]')
      await h.until(() => document.documentElement.dataset.theme === 'light', 'light')

      // Remove asks first
      await settings.open('Calendar')
      const removing = h.worker.messages.length
      await h.until(() => {
        const rows = [...document.querySelectorAll('.set-main .set-item')]
        const row = rows.find((r) => r.querySelector('.set-cal-name')?.textContent === 'Home 1')
        row?.querySelector('.set-item__actions button')?.click()
        return !!document.querySelector('dialog.set-modal[open]')
      }, 'the remove confirm')
      await settled(h)
      await h.shot('calendar-remove')
      await h.click('Remove calendar', { within: 'dialog.set-modal' })
      await since(h, removing, 'calendars', 'the list without it', (m) => m.calendars.length === 8)

      // The card answers from the calendars: busy, tentative and free
      await h.until(() => {
        if (document.getElementById('app').dataset.view === 'main') return true
        document.querySelector('.set-side__back')?.click()
        return false
      }, 'the rooms')
      await h.openRoom(ROOM(h))
      await h.header('Schedule a meeting')
      await h.clickSelector('.sched-dialog .sched-mode .seg__item:nth-child(2)')
      await h.type('.sched-dialog #sched-title', TITLE)
      await h.clickSelector('.sched-dialog .sched-slots__add')
      for (const [i, ahead] of [2, 3, 4].entries()) {
        await h.type(`.sched-dialog .sched-slot:nth-child(${i + 1}) input[type=date]`, day(ahead))
        await h.type(`.sched-dialog .sched-slot:nth-child(${i + 1}) input[type=time]`, '14:00')
      }
      const proposing = h.worker.messages.length
      await h.clickSelector('.sched-dialog button[type=submit]')
      await since(h, proposing, 'times-proposed', 'the room took the proposal')
      await h.expect(
        (sel) => !!document.querySelector(sel + ' .proposal__calendar'),
        'Answer from my calendar',
        {
          args: [CARD],
          ms: 60000
        }
      )
      await settled(h)
      await h.shot('card-before')
      const answering = h.worker.messages.length
      await h.clickSelector(`${CARD} .proposal__calendar`)
      const answered = await since(h, answering, 'calendar-answered', 'the worker answered')
      h.check(
        JSON.stringify(answered.answers) === '["no","if-needed","yes"]',
        'busy is No, tentative is If needed, free is Yes: ' + JSON.stringify(answered.answers)
      )
      await h.expect(
        (sel) =>
          [...document.querySelectorAll(sel + ' .proposal__tally')]
            .map((x) => x.textContent)
            .join('|') === '1 no|1 if needed|1 yes',
        'the card counts the answers',
        { args: [CARD], ms: 60000 }
      )
      await settled(h)
      await h.shot('card-answered')

      // Arabic, right to left
      await settings.open('Appearance')
      await h.clickSelector('.lang-option[data-code="ar"]')
      await h.until(() => document.documentElement.dir === 'rtl', 'Arabic, right to left')
      await h.until(() => {
        const rows = [...document.querySelectorAll('.set-nav')]
        const row = rows.find((r) => r.querySelector('.set-nav__name')?.textContent === 'التقويم')
        row?.click()
        return row?.getAttribute('aria-current') === 'page'
      }, 'the Calendar tab in Arabic')
      await h.sleep(400)
      await settled(h)
      await h.shot('calendar-ar')
    }
  }
}

function writeFiles(h) {
  const dir = path.join(h.work, 'calendars')
  fs.mkdirSync(dir, { recursive: true })
  const event = (date, time, minutes, extra = []) => [
    'BEGIN:VEVENT',
    'DTSTART:' + date.replace(/-/g, '') + 'T' + time.replace(':', '') + '00',
    'DURATION:PT' + minutes + 'M',
    ...extra,
    'END:VEVENT'
  ]
  const calendar = (name, events) =>
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'X-WR-CALNAME:' + name,
      ...events.flat(),
      'END:VCALENDAR'
    ].join('\r\n')
  const write = (name, text) => {
    const file = path.join(dir, name)
    fs.writeFileSync(file, text)
    return file
  }
  const many = []
  for (let i = 1; i <= 7; i++) {
    many.push(write('home' + i + '.ics', calendar('Home ' + i, [event(day(30 + i), '09:00', 30)])))
  }
  const big = []
  for (let i = 0; i < 600; i++) big.push(event(day(40 + (i % 60)), '08:00', 15))
  many.push(
    write(
      'long.ics',
      calendar(
        'Family, school, doctors and the public holidays of Brazil and Portugal 2026–2027',
        big
      )
    )
  )
  return {
    bad: write('notes.ics', 'These are my notes, not a calendar'),
    work: write(
      'work.ics',
      calendar('Work', [
        event(day(2), '13:30', 60),
        event(day(3), '14:15', 30, ['STATUS:TENTATIVE']),
        event(day(4), '16:00', 60)
      ])
    ),
    many
  }
}

// the tab fades in: shoot once it has
function settled(h) {
  return h.sleep(800)
}

function pad(n) {
  return String(n).padStart(2, '0')
}

function day(ahead) {
  const at = new Date(Date.now() + ahead * 24 * 3600 * 1000)
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

function since(h, from, type, what, pred = () => true, ms = 60000) {
  return h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === type && pred(m)),
    what,
    ms
  )
}
