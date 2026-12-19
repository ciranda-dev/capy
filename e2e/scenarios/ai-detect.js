// What the AI finds in a call (decisions and tasks, the agenda, questions nobody answered), with a
// FAKE QVAC worker (e2e/lib/fake-qvac.js, `fakeQvac`): the app's own prompts, parsers and checks
// run on a "model" that is a few rules, which also says things the talk doesn't hold. No real model
// is used here. ana and bruno are in the call of a scheduled meeting with a three-item agenda;
// their talk is given to the room as the transcript would be. In the Found tab each sees a decision
// and a task, each next to the words it comes from, and none of what the model made up; nothing is
// in the room's Decisions or Tasks until a click. The Agenda tab suggests item 2 (the talk has
// moved on to the budget) without moving it, in a box that keeps its size, and moves only when ana
// clicks Go to item 2, for both. Ana adds the decision and the task; bruno's card for the same
// decision says it is in the log already. After the call the notes list the one question nobody
// answered; ana makes it a task and keeps another for the next meeting, and bruno, whose computer
// looked through the call by itself when he left, sees both as done.
const ROOM = (h) => `Found ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const flows = require('../lib/flows')

const DECISION = 'Ship the beta on Friday'
const TASK = 'Write the installer'
const QUESTION = 'Who owns the migration budget?'
const LATER = 'Do we still support Windows 10?'
const MADE_UP = /Lisbon|backend/
const TALK = {
  a: [
    [10000, 'Okay, so are we shipping the beta this week?'],
    [28000, QUESTION],
    [44000, LATER]
  ],
  b: [
    [16000, 'Yes, we ship the beta on Friday, no more changes.'],
    [22000, "I'll write the installer by Monday."],
    [25000, 'Sure, thanks.'],
    [34000, 'No idea, we need to check.']
  ]
}

module.exports = {
  order: 43,
  plan: [['a', 'b']],
  timeout: 600000,
  fakeQvac: true,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await schedule(h)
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
      // the meeting's agenda, started: item 1 is on
      await tab(h, 'agenda')
      await h.expect(
        () => document.querySelectorAll('#pane-call .agenda-list__item').length === 3,
        "the meeting's agenda has its three items"
      )
      await h.clickSelector('#pane-call .agenda-now__start')
      await onItem(h, 1)
      const before = await strip(h)
      h.check(
        before.exists && !before.hint && before.height === 96,
        `the smart agenda is listening in a box of ${before.height} px`
      )
      h.signal('agenda-started')

      await talk(h, 'a')
      h.signal('a-talked')
      await h.untilFile('b-talked')
      await lines(h, 7)

      // Found: a decision and a task, with the words they come from, and not what was made up
      await tab(h, 'found')
      const empty = await ask(h, 'get-decisions')
      h.check(empty.groups.length === 0, 'nothing is in the room’s Decisions yet')
      await h.clickSelector('#pane-call .found__look')
      const cards = await cardsOf(h, 2)
      h.check(
        cards.some(
          (c) => c.kind === 'decision' && c.title === DECISION && c.who.startsWith('Bruno')
        ),
        `a decision card: “${DECISION}”, said by Bruno (${cards.map((c) => c.title).join(' | ')})`
      )
      h.check(
        cards.some(
          (c) =>
            c.kind === 'task' &&
            c.title === TASK &&
            /Owner · Bruno/.test(c.chips) &&
            /Due · Monday/.test(c.chips)
        ),
        `a task card: “${TASK}”, owner Bruno, due Monday`
      )
      h.check(
        cards.every((c) => /^Yes, we ship|^“?I’ll write|I'll write/.test(c.said.replace(/^“/, ''))),
        'each card quotes the transcript’s own words'
      )
      h.check(
        cards.length === 2 && !cards.some((c) => MADE_UP.test(c.title)),
        'what the model made up is not shown'
      )
      h.check(
        cards.every((c) => /AI SUGGESTION/.test(c.eyebrow)),
        'each is labelled an AI suggestion'
      )
      await h.shot('a-found')
      const noTasks = await ask(h, 'get-tasks')
      h.check(
        !noTasks.tasks.some((task) => task.title === TASK),
        'and no task yet: nothing is written without a click'
      )

      // The Agenda: item 2 suggested, nothing moved, the box and the list where they were
      await tab(h, 'agenda')
      await h.expect(
        () => /item 2 · Budget/.test(document.querySelector('.agenda-smart.has-hint')?.textContent),
        'the strip says it sounds like item 2 · Budget'
      )
      const after = await strip(h)
      h.check(
        after.height === before.height && after.listTop === before.listTop,
        'the box kept its size and nothing moved'
      )
      await onItem(h, 1)
      h.check(true, 'the agenda is still on item 1')
      await h.shot('a-agenda')
      h.signal('hint')
      await h.untilFile('b-hint')
      await onItem(h, 1)
      await h.clickSelector('#pane-call .agenda-smart__go')
      await onItem(h, 2)
      h.signal('moved')

      // Add the decision and the task with a click
      await tab(h, 'found')
      await h.click('Add to decisions', { within: '#pane-call .found-card--decision' })
      await h.expect(
        () =>
          /Added to decisions/.test(document.querySelector('.found-card--decision')?.textContent),
        'the decision card says it was added'
      )
      await h.click('Add as task', { within: '#pane-call .found-card--task' })
      await h.expect(
        () => /Task added/.test(document.querySelector('.found-card--task')?.textContent),
        'the task card says it was added'
      )
      const log = await h.poll(async () => {
        const found = await ask(h, 'get-decisions')
        return found.groups[0]?.decisions.length === 1 ? found : null
      }, 'the decision in the log')
      const decision = log.groups[0].decisions[0]
      h.check(decision.text === DECISION, `the log has “${decision.text}”`)
      const tasks = await ask(h, 'get-tasks')
      const task = tasks.tasks.find((one) => one.title === TASK)
      h.check(
        !!task && task.due === 'Monday' && task.dueAt > 0 && task.owner.length === 64,
        'and the task, with its owner and a day for Monday'
      )
      h.signal('a-added')
      await h.untilFile('b-done-in-call')

      // bruno leaves, then ana: the last one out writes the minutes and looks through the talk
      await h.untilFile('b-left')
      await h.leaveCall()
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane-chat .call-card__chip')].some((el) =>
            /Minutes ready/.test(el.textContent)
          ),
        'the call card says Minutes ready',
        120000
      )
      await h.clickSelector('#pane-chat .call-card__open')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
      const open = await h.expect(
        (first, second) => {
          const rows = [...document.querySelectorAll('#pane-notes .found-card--question')]
          return rows.length === 2 &&
            rows[0].textContent.includes(first) &&
            rows[1].textContent.includes(second)
            ? rows.length
            : 0
        },
        'the notes list the two questions nobody answered',
        { args: [QUESTION, LATER], ms: 60000 }
      )
      h.check(open === 2, 'and not the one that was answered')
      const noted = await h.js(() =>
        [...document.querySelectorAll('#pane-notes .found-card:not(.found-card--question)')].map(
          (c) => c.textContent
        )
      )
      h.check(
        noted.length === 2 && noted.every((text) => /Added|added/.test(text)),
        'the decision and task read as added'
      )
      await h.js(() => document.querySelector('#pane-notes .found-notes')?.scrollIntoView())
      await h.shot('a-notes')
      await h.click('Make a task', { within: '#pane-notes .found-card--question:nth-child(1)' })
      await h.expect(
        () =>
          /Task added/.test(
            document.querySelector('#pane-notes .found-card--question')?.textContent
          ),
        'the first question became a task'
      )
      h.check(
        (await ask(h, 'get-tasks')).tasks.some(
          (one) => one.title === QUESTION && one.callId.length > 0
        ),
        'a task of the call, in the room'
      )
      // the call was a scheduled meeting, so a question can be kept for its next one
      await h.click('Task for next meeting', {
        within: '#pane-notes .found-card--question:nth-child(2)'
      })
      await h.expect(
        () =>
          /Added as a task for the next meeting/.test(
            document.querySelector('#pane-notes .found-card--question:nth-child(2)')?.textContent
          ),
        'the second question was kept for the next meeting'
      )
      const kept = (await ask(h, 'get-tasks')).tasks.find((one) => one.title === LATER)
      h.check(
        !!kept &&
          kept.callId === '' &&
          /^\d{15}-[0-9a-f]{8}@\d{4}-\d{2}-\d{2}$/.test(kept.meetingId),
        `an open task of the next meeting (${kept?.meetingId.split('@')[1]}), with no owner`
      )
      await h.js(() =>
        document.querySelector('#pane-notes .found-notes')?.scrollIntoView({ block: 'start' })
      )
      await h.sleep(600)
      await h.shot('a-notes-done')
      h.signal('a-made')
      await h.untilFile('b-looked')
      h.signal('a-done')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      await h.untilFile('agenda-started')
      await h.untilFile('a-talked')
      await talk(h, 'b')
      h.signal('b-talked')
      await lines(h, 7)

      await tab(h, 'found')
      await h.clickSelector('#pane-call .found__look')
      const cards = await cardsOf(h, 2)
      h.check(
        cards.some((c) => c.title === DECISION) && cards.some((c) => c.title === TASK),
        'bruno’s own computer finds the same decision and task'
      )
      // he sends the task suggestion away: it is his own, on his computer alone
      await h.click('Dismiss', { within: '#pane-call .found-card--task' })
      await h.expect(
        () => !document.querySelector('.found-card--task'),
        'a dismissed task card is gone'
      )
      await tab(h, 'agenda')
      await h.expect(
        () => /item 2 · Budget/.test(document.querySelector('.agenda-smart.has-hint')?.textContent),
        'and the same suggestion for the agenda'
      )
      await onItem(h, 1)
      h.check(true, 'nothing moved for him either')
      h.signal('b-hint')
      await h.untilFile('moved')
      await onItem(h, 2)
      h.check(true, 'ana’s move reached bruno’s agenda')

      // the decision is in the log once ana added it; bruno adding it too makes no second one
      await h.untilFile('a-added')
      await h.poll(
        async () => (await ask(h, 'get-decisions')).groups[0]?.decisions.length === 1,
        'the decision in the log'
      )
      await tab(h, 'found')
      await h.expect(
        () =>
          /Already in the decisions/.test(
            document.querySelector('.found-card--decision')?.textContent
          ),
        'the decision card tells him it is already in the decisions, with no Add to click'
      )
      h.check(
        (await ask(h, 'get-decisions')).groups[0].decisions.length === 1,
        'and the log has the one decision'
      )
      h.check(
        !(await h.js(() => !!document.querySelector('.found-card--task'))),
        'bruno’s dismissed task card stays gone, though ana added the task'
      )
      h.signal('b-done-in-call')
      await h.leaveCall()
      h.signal('b-left')

      // bruno's computer looked through the call by itself when he left (each device does it for
      // itself, with no click); after ana made the question a task, his notes say so
      await h.untilFile('a-made')
      await h.poll(
        async () => (await ask(h, 'get-tasks')).tasks.some((one) => one.title === LATER),
        'ana’s kept question in the room'
      )
      await h.clickSelector('#pane-chat .call-card__open')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
      await h.expect(
        (first, second) => {
          const rows = [...document.querySelectorAll('#pane-notes .found-card--question')]
          return (
            rows.length === 2 &&
            rows[0].textContent.includes(first) &&
            /Task added/.test(rows[0].textContent) &&
            rows[1].textContent.includes(second) &&
            /Added as a task for the next meeting/.test(rows[1].textContent)
          )
        },
        'the questions he finds are already a task and kept',
        { args: [QUESTION, LATER], ms: 60000 }
      )
      h.signal('b-looked')
      await h.untilFile('a-done')
    }
  }
}

// The meeting that is on now, daily, with a three-item agenda
async function schedule(h) {
  const rooms = h.worker.messages.filter((m) => m.type === 'rooms').at(-1).rooms
  const roomId = rooms.find((room) => room.name === ROOM(h)).id
  const at = new Date(Date.now() - 60000)
  const pad = (n) => String(n).padStart(2, '0')
  await flows.ask(
    h,
    'schedule-meeting',
    {
      roomId,
      ref: 'planning',
      meeting: {
        title: 'Planning',
        date: `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`,
        time: `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}`,
        tz: 'UTC',
        minutes: 60,
        repeat: { freq: 'daily' },
        agenda: [
          { id: 'a', title: 'Release plan', minutes: 5 },
          { id: 'b', title: 'Budget', minutes: 5 },
          { id: 'c', title: 'Installer', minutes: 5 }
        ]
      }
    },
    'meeting-scheduled'
  )
}

function ask(h, type) {
  const roomId = h.worker.messages
    .filter((m) => m.type === 'rooms')
    .at(-1)
    .rooms.find((r) => r.name === ROOM(h)).id
  const answer = { 'get-decisions': 'decisions', 'get-tasks': 'tasks' }[type]
  return flows.ask(h, type, { roomId }, answer, (m) => m.roomId === roomId && m.open !== true)
}

// A person's lines of the talk, given to the room as their transcript would be
async function talk(h, who) {
  const call = h.worker.messages.filter((m) => m.type === 'call' && m.callId).at(-1)
  await h.js(
    async (roomId, callId, script) => {
      const bus = await import('./js/bus.js')
      for (const [startMs, text] of script) {
        bus.send('add-segment', {
          roomId,
          callId,
          startMs,
          endMs: startMs + 3000,
          text,
          lang: 'en'
        })
      }
    },
    call.roomId,
    call.callId,
    TALK[who]
  )
}

// The call's panel tab; Found is a view of the Transcript tab, next to the transcript and its "so far"
async function tab(h, id) {
  const view = ['found', 'transcript'].includes(id) ? id : null
  await h.panelTab(view ? 'transcript' : id)
  if (view) {
    await h.clickSelector(`#pane-call .follow-mode__btn[data-view="${view}"]`)
    await h.until(
      (name) =>
        document.querySelector('#pane-call .follow-mode__btn[aria-checked="true"]')?.dataset
          .view === name,
      `the ${id} view`,
      { args: [view] }
    )
  }
}

// The call's transcript has this many lines
async function lines(h, count) {
  await tab(h, 'transcript')
  await h.expect(
    (n) => document.querySelectorAll('#pane-call ol.call-live li.call-live__line').length >= n,
    `the call’s transcript has ${count} lines`,
    { args: [count], ms: 60000, every: 500 }
  )
}

function cardsOf(h, count) {
  return h.expect(
    (n) => {
      const cards = [...document.querySelectorAll('#pane-call .found-card')].map((card) => ({
        kind: card.dataset.found,
        eyebrow: card.querySelector('.found-card__eyebrow')?.textContent.trim() || '',
        title: card.querySelector('.found-card__title')?.textContent.trim() || '',
        chips: card.querySelector('.found-card__chips')?.textContent.trim() || '',
        who: card.querySelector('.found-card__who')?.textContent.trim() || '',
        said: card.querySelector('.found-card__said')?.textContent.trim() || ''
      }))
      return cards.length >= n ? cards : null
    },
    `${count} cards in the Found tab`,
    { args: [count], ms: 60000 }
  )
}

function onItem(h, n) {
  return h.expect(
    (item) =>
      new RegExp(`NOW · ${item} OF 3`).test(
        document.querySelector('#pane-call .agenda-now__eyebrow')?.textContent
      ),
    `the agenda is on item ${n}`,
    { args: [n], ms: 30000 }
  )
}

// The smart agenda's box: whether it is there, with a suggestion, how tall, and where the list is
function strip(h) {
  return h.js(() => {
    const box = document.querySelector('#pane-call .agenda-smart')
    const list = document.querySelector('#pane-call .agenda-list')
    return {
      exists: !!box,
      hint: !!box?.classList.contains('has-hint'),
      height: box ? Math.round(box.getBoundingClientRect().height) : 0,
      listTop: list ? Math.round(list.getBoundingClientRect().top) : 0
    }
  })
}
