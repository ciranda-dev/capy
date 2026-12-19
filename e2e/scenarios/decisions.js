// Decision and Task buttons in the call: ana and bruno are in a call; ana presses Decision and
// types what was decided, bruno presses Decision and leaves the line empty, then presses Task.
// Opening the box moves nothing in the call. After the call both open the room's Decisions log and
// see the same two decisions under the call's meeting, each at its moment of the call; the search
// narrows them, a decision opens the call's notes at its moment with the mark among the lines, only
// its author sees the menu to edit or withdraw it, and an edit reaches the other app. The task is
// in Tasks, from the call, at its moment. After each mark a line over the bar says when it was
// marked and where it went.
const ROOM = (h) => `Decide ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const SAID = 'We ship on Friday'

module.exports = {
  order: 42,
  plan: [['a', 'b']],
  timeout: 420000,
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
      await h.sleep(1500)
      await markDecision(h, SAID)
      h.signal('a-marked')
      await h.untilFile('b-marked')
      await h.leaveCall()
      h.signal('a-left')
      await h.untilFile('b-left')
      await afterTheCall(h, 'a')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      await h.untilFile('a-marked')
      await markDecision(h, '')
      await markTask(h, 'Send the deck')
      h.signal('b-marked')
      await h.untilFile('a-left')
      await h.leaveCall()
      h.signal('b-left')
      await afterTheCall(h, 'b')
    }
  }
}

// Where the call's controls and tiles are, to see that the box moves none of them
function layout(h) {
  return h.js(() =>
    [...document.querySelectorAll('#pane-call .call__control, #pane-call .call__grid')].map(
      (el) => {
        const box = el.getBoundingClientRect()
        return [el.className, Math.round(box.left), Math.round(box.top), Math.round(box.width)]
      }
    )
  )
}

async function mark(h, kind, text, submitLabel) {
  const before = JSON.stringify(await layout(h))
  await h.clickSelector(`#pane-call .call__mark--${kind}`)
  await h.until(() => !!document.querySelector('.call-mark__input'), 'the box to open')
  const at = await h.js(() => document.querySelector('.call-mark__at').textContent)
  h.check(/\d+:\d\d/.test(at), `the box says the moment of the call (${at})`)
  if (text) await h.type('.call-mark__input', text)
  h.check(
    JSON.stringify(await layout(h)) === before,
    'opening the box moves no control and no tile'
  )
  await h.shot(`${kind}-box`)
  await h.click(submitLabel, { within: '.call-mark' })
  await h.until(() => !document.querySelector('.call-mark'), 'the box to close')
  await h.expect(
    (k) => document.querySelector(`#pane-call .call__mark--${k}`)?.classList.contains('is-done'),
    `the ${kind} button shows it marked`,
    { args: [kind], ms: 5000, every: 50 }
  )
  await h.expect(
    (k) =>
      new RegExp((k === 'decision' ? 'Decision' : 'Task') + ' marked at \\d+:\\d\\d').test(
        document.querySelector('.call-marks-note')?.textContent || ''
      ),
    `a line over the bar says the ${kind} was marked, and where it went`,
    { args: [kind], ms: 5000, every: 50 }
  )
  await h.until(
    (k) => !document.querySelector(`#pane-call .call__mark--${k}`)?.classList.contains('is-done'),
    'the button to go back to itself',
    { args: [kind], ms: 8000 }
  )
  h.check(JSON.stringify(await layout(h)) === before, 'and nothing moved')
}

const markDecision = (h, text) => mark(h, 'decision', text, 'Mark decision')
const markTask = (h, text) => mark(h, 'task', text, 'Mark task')

async function afterTheCall(h, me) {
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back in the room')
  // the app's usual size, so the panel and the header show as they do on a computer
  h.win.setContentSize(1200, 800)
  await h.sleep(500)

  // The log: both decisions, under the call's meeting, at their moments
  await h.header('Decisions')
  await h.expect(() => {
    const panel = document.querySelector('#pane-chat .decisions')
    const box = panel.getBoundingClientRect()
    return !panel.hidden && box.width > 300 && box.right <= window.innerWidth + 1
  }, 'the Decisions panel open, on screen')
  const read = () =>
    h.js(() =>
      [...document.querySelectorAll('#pane-chat .decisions .decision')].map((row) => ({
        at: row.querySelector('.decision__moment')?.textContent.trim(),
        text: row.querySelector('.decision__text')?.textContent.trim(),
        by: row.querySelector('.decision__by')?.textContent.trim(),
        menu: !!row.querySelector('.decision__more')
      }))
    )
  let rows
  await h.poll(async () => (rows = await read()).length === 2, 'both decisions in the log', 120000)
  h.check(
    rows.every((row) => /^\d+:\d\d/.test(row.at)),
    `each at its moment of the call (${rows.map((r) => r.at).join(', ')})`
  )
  h.check(
    rows.some((row) => row.text === SAID) && rows.some((row) => /^Decision at /.test(row.text)),
    'the line typed, and a bare moment for the one left empty'
  )
  const groups = await h.js(
    () => document.querySelectorAll('#pane-chat .decisions .decisions__group').length
  )
  h.check(groups === 1, 'both under one meeting')
  const mine = rows.filter((row) => row.menu)
  h.check(mine.length === 1, 'only the decisions you marked have a menu')
  await h.sleep(700)
  await h.shot(`${me}-log`)

  // Search narrows the log
  await h.type('#pane-chat .decisions input[type=search]', 'friday')
  await h.expect(
    () => document.querySelectorAll('#pane-chat .decisions .decision').length === 1,
    'the search to narrow the log to one decision'
  )
  await h.type('#pane-chat .decisions input[type=search]', 'nothing like this')
  await h.expect(
    () => !!document.querySelector('#pane-chat .decisions .members__empty'),
    'a search with no match says so'
  )
  await h.type('#pane-chat .decisions input[type=search]', '')

  // A decision opens the call's notes at its moment, with the mark among the lines
  await h.js((said) => {
    const row = [...document.querySelectorAll('#pane-chat .decisions .decision')].find((el) =>
      el.textContent.includes(said)
    )
    row.querySelector('.decision__moment').click()
  }, SAID)
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
  await h.expect(
    (said) => {
      const found = document.querySelector('#pane-notes .notes-mark.is-found')
      return !!found && found.textContent.includes(said)
    },
    'the notes open on the decision, among the lines',
    { args: [SAID], ms: 30000 }
  )
  await h.shot(`${me}-notes`)
  await h.clickSelector('#pane-notes .notes__back')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back in the room')

  // The author edits theirs, and the other app has the new words
  if (me === 'a') {
    await h.clickSelector('#pane-chat .decisions .decision__more')
    await h.click('Edit', { within: '.menu' })
    await h.type('#pane-chat .decisions .decision__edit', 'We ship on Monday')
    await h.key('#pane-chat .decisions .decision__edit', 'Enter')
    h.signal('a-edited')
    await h.untilFile('b-saw')
  } else {
    await h.untilFile('a-edited')
    await h.expect(
      () =>
        [...document.querySelectorAll('#pane-chat .decisions .decision__text')].some(
          (el) => el.textContent.trim() === 'We ship on Monday'
        ),
      "ana's edit to reach this app",
      { ms: 60000 }
    )
    h.signal('b-saw')
  }

  // The task is in the room's Tasks, from the call, at its moment
  await h.clickSelector('#pane-chat .decisions button[aria-label="Close decisions"]')
  await h.header('Tasks')
  await h.expect(
    () => {
      const task = [...document.querySelectorAll('#pane-chat .tasks .task')].find((el) =>
        el.textContent.includes('Send the deck')
      )
      return !!task && /call, at \d+:\d\d/.test(task.querySelector('.task__from')?.textContent)
    },
    'the task in Tasks, from the call, at its moment',
    { ms: 60000 }
  )
  h.signal(`${me}-done`)
  await h.untilFile(`${me === 'a' ? 'b' : 'a'}-done`)
}
