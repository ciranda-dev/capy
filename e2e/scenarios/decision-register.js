const { ipcMain } = require('electron')

const ROOM = (h) => `Register ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const FRIDAY = 'We ship the beta on Friday'
const MONDAY = 'We ship the beta on Monday'
const REASON = 'Marketing needs the Friday date'
const TASK = 'Review the launch post'

module.exports = {
  order: 137,
  plan: [['a', 'b']],
  timeout: 900000,
  speech: false,
  fakeQvac: true,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        "bruno's tile is in the call",
        { args: [BRUNO(h)], ms: 60000 }
      )
      await mark(h, FRIDAY)
      h.signal('a-marked')
      await h.untilFile('b-marked', 180000)
      await h.leaveCall()
      h.signal('a-left')
      await openLog(h)

      await h.untilFile('b-replaced', 180000)
      await h.expect(
        (friday, monday) => {
          const row = rowOf(friday)
          return (
            /No longer true/.test(row?.querySelector('.decision__review')?.textContent) &&
            row.querySelector('.decision__review').textContent.includes(`Replaced by “${monday}”`)
          )
        },
        'her decision says it is no longer true, replaced by his',
        { args: [FRIDAY, MONDAY], ms: 60000 }
      )

      await rowMenu(h, MONDAY, 'I disagree…')
      await h.type('#pane-chat .decisions .decision__edit', REASON)
      await h.key('#pane-chat .decisions .decision__edit', 'Enter')
      await h.expect(
        (monday, reason) =>
          rowOf(monday)?.querySelector('.decision__dissent')?.textContent ===
          'You disagree ' + reason,
        'her disagreement under his decision',
        { args: [MONDAY, REASON], ms: 30000 }
      )
      h.signal('a-dissented')

      await rowMenu(h, MONDAY, 'Ask “Still true?” on a day…')
      await h.until(() => !!document.querySelector('.decisions .decision__day'), 'the day field')
      const min = await h.js(() => document.querySelector('.decisions .decision__day').min)
      await h.key('#pane-chat .decisions .decision__day', 'Enter')
      await h.expect(
        (monday) =>
          /“Still true\?” on /.test(rowOf(monday)?.querySelector('.decision__review')?.textContent),
        `the day the room asks, ${min}`,
        { args: [MONDAY], ms: 30000 }
      )
      h.signal('a-asked')

      await h.untilFile('b-answered', 180000)
      await h.expect(
        (monday, bruno) => {
          const review = rowOf(monday)?.querySelector('.decision__review')?.textContent || ''
          return review.startsWith('Still true') && review.includes(bruno + ' checked it')
        },
        "bruno's answer reaches her: still true",
        { args: [MONDAY, BRUNO(h)], ms: 60000 }
      )
      await h.shot('answered-dark')

      const roomId = await roomIdOf(h, ROOM(h))
      const members = await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.length === 2
      )
      const bruno = members.members.find((m) => !m.me).key
      await send(h, 'set-task', { roomId, task: { title: TASK, owner: bruno } })
      await openLedger(h)
      await h.expect(
        (task, name) => {
          const part = document.querySelectorAll('#pane-upcoming .ledger__part')[1]
          const row = part?.querySelector('.ledger__row')
          return row?.textContent.includes(task) && row.textContent.includes('by ' + name)
        },
        'Upcoming: owed to her, by bruno',
        { args: [TASK, BRUNO(h)], ms: 60000 }
      )
      h.signal('a-tasked')

      await h.untilFile('b-ledger', 180000)
      const notifiedA = watchNotify(h)
      const start = new Date(Date.now() + 4 * 60000)
      await send(h, 'schedule-meeting', {
        roomId,
        ref: 'soon',
        meeting: {
          title: 'Launch sync',
          description: '',
          date: start.toISOString().slice(0, 10),
          time: start.toISOString().slice(11, 16),
          tz: 'UTC',
          minutes: 15,
          repeat: { freq: 'none', days: [], until: null },
          agenda: [],
          template: 'meeting'
        }
      })
      await h.poll(
        () =>
          notifiedA.find(
            (n) =>
              n.title?.startsWith('Launch sync') &&
              n.body?.includes(`${BRUNO(h)} owes you “${TASK}”`)
          ),
        "the meeting's reminder says what bruno owes her",
        120000
      )
      h.check(true, "the meeting's reminder says what bruno owes her")
      h.signal('a-done')
      await h.untilFile('b-done', 300000)
    },

    async b(h) {
      const notified = watchNotify(h)
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      const roomId = await roomIdOf(h, ROOM(h))
      await h.untilFile('calling')
      await h.answerRing()
      await h.untilFile('a-marked')
      await h.poll(
        async () => (await logOf(h, roomId)).some((d) => d.text === FRIDAY),
        'hers',
        60000
      )
      await mark(h, MONDAY)

      const written = await h.waitMessage('decision-written', (m) => m.text === MONDAY, 30000)
      h.check(
        written.others.some((other) => other.text === FRIDAY),
        'the worker hands his words over with the room’s other decisions'
      )
      await h.expect(
        () => /may contradict an earlier one/.test(document.getElementById('toasts')?.textContent),
        'a toast: his decision may contradict an earlier one',
        { ms: 120000, every: 100 }
      )
      h.signal('b-marked')
      await h.untilFile('a-left')
      await h.leaveCall()
      await openLog(h)

      const cite = await h.expect(
        (monday) => {
          const box = rowOf(monday)?.querySelector('.decision__conflict')
          const one = box?.querySelector('.decision__cite')
          return (
            one && {
              title: box.querySelector('.decision__conflict-title').textContent,
              text: one.querySelector('.decision__cite-text').textContent,
              who: one.querySelector('.decision__cite-who').textContent,
              moment: one.querySelector('.chip--mono')?.textContent,
              notice: box.querySelector('.ai-notice')?.textContent
            }
          )
        },
        'his decision is flagged, citing an earlier one',
        { args: [MONDAY], ms: 60000 }
      )
      h.check(cite.title === 'May contradict an earlier decision', cite.title)
      h.check(cite.text === `“${FRIDAY}”`, `it cites hers: ${cite.text}`)
      h.check(
        cite.who.includes(ANA(h)) && /^\d+:\d\d/.test(cite.moment),
        `who and when: ${cite.who}`
      )
      h.check(cite.notice === 'An AI wrote this and can make mistakes.', 'under the AI’s notice')
      await h.sleep(500)
      await h.shot('conflict-dark')

      await h.click('This one replaces it', { within: '#pane-chat .decisions .decision__conflict' })
      await h.expect(
        (friday) =>
          /No longer true/.test(rowOf(friday)?.querySelector('.decision__review')?.textContent),
        'hers is no longer true here too',
        { args: [FRIDAY], ms: 60000 }
      )
      h.check(
        await h.js(() => !document.querySelector('.decisions .decision__conflict')),
        'and the box is answered'
      )
      await h.expect(
        (monday) =>
          /^Replaces “/.test(rowOf(monday)?.querySelector('.decision__note')?.textContent),
        'his says what it replaces',
        { args: [MONDAY] }
      )
      h.signal('b-replaced')

      await h.untilFile('a-dissented', 180000)
      await h.expect(
        (monday, ana, reason) =>
          rowOf(monday)?.querySelector('.decision__dissent')?.textContent ===
          `${ana} disagrees ${reason}`,
        'who disagrees with his decision, and why',
        { args: [MONDAY, ANA(h), REASON], ms: 60000 }
      )

      await h.untilFile('a-asked', 180000)
      await h.expect(
        (monday) =>
          /“Still true\?” on /.test(rowOf(monday)?.querySelector('.decision__review')?.textContent),
        'the room asks "Still true?" on a day to come',
        { args: [MONDAY], ms: 60000 }
      )
      const stillTrue = () => notified.filter((n) => n.title === 'Still true?')
      h.check(stillTrue().length === 0, 'no reminder before its day')
      const decision = (await logOf(h, roomId)).find((d) => d.text === MONDAY)
      const today = await h.js(async () => (await import('./js/decision-register.js')).today())
      await send(h, 'review-decision', {
        roomId,
        callId: decision.callId,
        id: decision.id,
        due: today
      })
      await h.poll(
        () => notified.find((n) => n.title === 'Still true?' && n.body?.startsWith(MONDAY)),
        'the reminder notification',
        60000
      )
      h.check(true, 'asked main for the reminder notification')
      await h.expect(
        (monday) =>
          document.getElementById('toasts')?.textContent.includes(`Still true? “${monday}”`),
        'and a toast with the decision',
        { args: [MONDAY], ms: 10000, every: 100 }
      )
      await h.expect(
        (monday) => !!rowOf(monday)?.querySelector('.decision__ask'),
        'the question under the decision, with its two answers',
        { args: [MONDAY], ms: 30000 }
      )
      await h.sleep(500)
      await h.shot('still-true-dark')
      await h.click('Still true', { within: '#pane-chat .decisions .decision__ask' })
      await h.expect(
        (monday) =>
          rowOf(monday)?.querySelector('.decision__review')?.textContent.startsWith('Still true'),
        'answered: still true',
        { args: [MONDAY], ms: 30000 }
      )
      h.signal('b-answered')
      await h.untilFile('a-tasked', 180000)
      h.check(stillTrue().length === 1, 'the "still true?" reminder came once')
      await openLedger(h)
      await h.expect(
        (task, name) => {
          const part = document.querySelectorAll('#pane-upcoming .ledger__part')[0]
          return [...(part?.querySelectorAll('.ledger__row') || [])].some(
            (row) => row.textContent.includes(task) && row.textContent.includes('to ' + name)
          )
        },
        'Upcoming: he owes it, to ana',
        { args: [TASK, ANA(h)], ms: 60000 }
      )
      await h.sleep(500)
      await h.shot('ledger-dark')
      h.signal('b-ledger')
      await h.poll(
        () =>
          notified.find(
            (n) =>
              n.title?.startsWith('Launch sync') && n.body?.includes(`You owe ${ANA(h)} “${TASK}”`)
          ),
        "the meeting's reminder says what he owes ana",
        120000
      )
      h.check(true, "the meeting's reminder says what he owes ana")
      await h.expect(
        (task) =>
          document
            .querySelector('.reminder:not([hidden]) .reminder__owed')
            ?.textContent.includes(task),
        'and so does the strip over the app',
        { args: [TASK], ms: 10000 }
      )
      await h.shot('reminder-owed')
      await h.click(TASK, { within: '#pane-upcoming .ledger' })
      await h.expect(
        () =>
          document.getElementById('pane')?.dataset.pane === 'chat' &&
          !!document.querySelector('#pane-chat .tasks:not([hidden]) .task'),
        "a row opens its room's Tasks"
      )
      await h.header('Decisions')

      await h.js(async () => {
        const settings = await import('./js/settings.js')
        settings.set('theme', 'light')
        window.dispatchEvent(new Event('capy:look'))
      })
      await h.until(() => document.documentElement.dataset.theme === 'light', 'the light theme')
      await h.sleep(500)
      await h.shot('register-light')
      h.win.setContentSize(760, 560)
      await h.sleep(700)
      await h.shot('register-small')
      h.win.setContentSize(1200, 800)
      await h.js(async () => {
        const settings = await import('./js/settings.js')
        settings.set('theme', 'dark')
        window.dispatchEvent(new Event('capy:look'))
        settings.set('language', 'ar')
      })
      await h.until(() => document.documentElement.lang === 'ar', 'Arabic')
      await h.expect(
        () => !!document.querySelector('.decisions .decision__dissent'),
        'the register drawn again in Arabic'
      )
      await h.sleep(700)
      await h.shot('register-ar')
      h.signal('b-done')
    }
  }
}

function rowOf(text) {
  return [...document.querySelectorAll('#pane-chat .decisions .decision')].find(
    (row) => row.querySelector('.decision__text')?.textContent.trim() === text
  )
}

async function mark(h, text) {
  await h.clickSelector('#pane-call .call__mark--decision')
  await h.until(() => !!document.querySelector('.call-mark__input'), 'the box to open')
  await h.type('.call-mark__input', text)
  await h.click('Mark decision', { within: '.call-mark' })
  await h.until(() => !document.querySelector('.call-mark'), 'the box to close')
}

async function openLog(h) {
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back in the room')
  h.win.setContentSize(1200, 800)
  await h.sleep(500)
  await h.header('Decisions')
  await h.until(
    () => document.querySelectorAll('#pane-chat .decisions .decision').length === 2,
    'both decisions in the log',
    120000
  )
  await h.js(`window.rowOf = ${rowOf}; true`)
}

async function openLedger(h) {
  await h.clickSelector('#sidebar .side__upcoming')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'upcoming', 'Upcoming')
}

async function rowMenu(h, text, item) {
  await h.js((said) => rowOf(said).querySelector('.decision__more').click(), text)
  await h.click(item, { within: '.menu' })
}

async function logOf(h, roomId) {
  const before = h.worker.messages.length
  await send(h, 'get-decisions', { roomId })
  const reply = await h.poll(
    () =>
      h.worker.messages.slice(before).find((m) => m.type === 'decisions' && m.roomId === roomId),
    'the decisions',
    10000
  )
  return reply.groups.flatMap((group) =>
    group.decisions.map((d) => ({ callId: group.callId, id: d.id, text: d.text }))
  )
}

function send(h, type, payload) {
  return h.js(
    (message) => window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify(message)),
    { type, ...payload }
  )
}

async function roomIdOf(h, name) {
  const message = await h.waitMessage('rooms', (m) => m.rooms.some((r) => r.name === name), 60000)
  return message.rooms.find((r) => r.name === name).id
}

function watchNotify(h) {
  const seen = []
  ipcMain.on('app:notify', (evt, options) => {
    if (evt.sender !== h.win.webContents) return
    seen.push(options || {})
    h.log(`notification: ${options?.title} · ${options?.body}`)
  })
  return seen
}
