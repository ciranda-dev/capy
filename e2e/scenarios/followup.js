// Follow up: a call in which ana and bruno say their action items ("Bruno will prepare the Linux
// build by Friday", "Ana will write the release notes by Wednesday"; the speech fixtures), then the
// minutes, written by the last one out. The minutes' action items are the AI's words and no task by
// themselves: ana adds the two tasks the AI found in the call, each with the line it comes from,
// with a click, and both apps see them as live tasks, owners matched to the room's members and dues
// as said (a day only when the words name it); bruno checks one off and ana sees it done; ana adds a
// task and assigns it to bruno, who sees it, his Tasks button counting it. Search finds a word and
// opens the transcript at that moment; Ask answers "What did we decide?" with citations
// (EmbeddingGemma and the LLM, on this computer), and a citation opens the notes at that moment
const ROOM = (h) => `Release ${h.tag}`
const ADDED = 'Send the beta invites'

module.exports = {
  order: 50,
  plan: [['a', 'b']],
  timeout: 1200000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(`Ana ${h.tag}`)
      h.signal('key-a', await myKey(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-joined', 300000)
      const bruno = await h.untilFile('key-b')

      // The call: both say their action items, then bruno leaves and ana is the last out
      await call.start()
      h.signal('a-calling')
      await call.untilTiles(2, 'bruno in the call', 120000)
      await call.tab('transcript')
      await h.expect(
        () => {
          const lines = [...document.querySelectorAll('#pane .call-live__line')].map(
            (li) => li.textContent
          )
          const said = (who, re) => lines.some((line) => line.startsWith(who) && re.test(line))
          return (
            said('Ana', /release notes/i) &&
            said('Ana', /camera on Windows/i) &&
            said('Bruno', /Linux build/i) &&
            said('Bruno', /Monday/i)
          )
        },
        'the transcript has what both said, action items included',
        240000
      )
      h.signal('a-heard-all')
      await call.untilTiles(1, 'bruno out of the call', 60000)
      await h.clickSelector('#pane .call__leave')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'the room')
      await minutesReady(h)

      // The tasks the AI found, added with a click: the room's tasks, owners and dues matched
      await addFoundTasks(h)
      const tasks = await liveTasks(h, bruno, await myKey(h))
      await openTasks(h)
      await expectTaskRow(h, tasks.linux.id, `Bruno ${h.tag}`, 'the Linux build is bruno’s here')
      await expectTaskRow(h, tasks.notes.id, 'You', 'the release notes are mine here')
      await inNotes(h, tasks)

      // bruno checks the Linux build off: done here too
      h.signal('tasks-seen')
      await h.untilFile('b-checked', 120000)
      await h.waitMessage(
        'tasks',
        (m) => m.tasks?.some((task) => task.id === tasks.linux.id && task.done),
        60000,
        'the Linux build done'
      )
      await h.clickSelector('#pane-chat aside.tasks .tasks__done-toggle')
      await h.expect(
        (id) => !!document.querySelector(`#pane-chat aside.tasks .task--done[data-id="${id}"]`),
        'bruno checked the Linux build off: done here',
        { ms: 30000, args: [tasks.linux.id] }
      )

      // A task of ana's, assigned to bruno
      await h.type('#pane-chat aside.tasks .tasks__input', ADDED)
      await h.js(() => document.querySelector('#pane-chat aside.tasks .tasks__add').requestSubmit())
      const added = await h.waitMessage(
        'tasks',
        (m) => m.tasks?.some((task) => task.title === ADDED),
        30000,
        'my new task'
      )
      const id = added.tasks.find((task) => task.title === ADDED).id
      await expectTaskRow(h, id, 'You', 'my new task, mine until assigned')
      await h.clickSelector(`#pane-chat aside.tasks .task[data-id="${id}"] .task__owner`)
      await h.click(`Bruno ${h.tag}`, { within: '.menu' })
      await expectTaskRow(h, id, `Bruno ${h.tag}`, 'assigned to bruno')
      h.signal('a-assigned', id)

      // Search: a word, then the transcript at that moment
      await h.untilFile('b-done', 300000)
      await openAsk(h)
      await h.type('#pane-chat aside.ask .ask__input', 'Linux')
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane-chat aside.ask .ask-hit')].some(
            (el) => !el.querySelector('.ask-hit__who--field') && /linux/i.test(el.textContent)
          ),
        'search finds "Linux" in the transcript',
        30000
      )
      const said = await h.js(() => {
        const hit = [...document.querySelectorAll('#pane-chat aside.ask .ask-hit')].find(
          (el) => !el.querySelector('.ask-hit__who--field') && /linux/i.test(el.textContent)
        )
        const text = hit.querySelector('.ask-hit__text').textContent
        hit.click()
        return text
      })
      await h.expect(
        (want) => {
          const found = document.querySelector('#pane-notes .is-found')
          return (
            document.getElementById('pane')?.dataset.pane === 'notes' &&
            document.querySelector('#pane-notes .notes__tab.is-on .notes__tab-label')
              ?.textContent === 'Transcript' &&
            found &&
            /linux/i.test(found.textContent) &&
            found.textContent
              .replace(/\s+/g, ' ')
              .includes(want.replace(/^…|…$/g, '').replace(/\s+/g, ' ').trim().slice(0, 30))
          )
        },
        'a result opens the transcript at that moment',
        { args: [said] }
      )

      // Ask: an answer with citations, and a citation opens the notes there
      await h.clickSelector('#pane-notes .notes__back')
      await h.roomOpen(ROOM(h))
      await openAsk(h)
      // nothing is read until EmbeddingGemma's terms are accepted on this computer
      await h.click('Read and accept', { within: '#pane-chat aside.ask .ask__status' })
      await h.click('Accept', { within: 'dialog.terms-modal' })
      await h.expect(
        () =>
          /1 call ready to ask about/.test(
            document.querySelector('#pane-chat aside.ask .ask__status')?.textContent
          ),
        'the call is indexed on this computer',
        300000
      )
      await h.type('#pane-chat aside.ask .ask__input', 'What did we decide?')
      await h.js(() => document.querySelector('#pane-chat aside.ask .ask__form').requestSubmit())
      const cited = await h.expect(
        () => {
          const card = document.querySelector('#pane-chat aside.ask .ask-answer')
          const text = card?.querySelector('.ask-answer__text:not(.ask-answer__text--muted)')
          const cite = text?.querySelector('.ask-cite')
          if (!cite || !card.querySelector('.ask-answer__foot')) return null
          const n = cite.textContent.trim()
          const source = [...card.querySelectorAll('.ask-source')].find(
            (el) => el.querySelector('.ask-cite')?.textContent.trim() === n
          )
          return {
            n,
            answer: text.textContent.trim(),
            where: source?.querySelector('.ask-source__where')?.textContent || ''
          }
        },
        '"What did we decide?" is answered with citations',
        300000
      )
      h.log(`answer: "${cited.answer.slice(0, 300)}" · [${cited.n}] ${cited.where}`)
      await h.js(() =>
        document
          .querySelector(
            '#pane-chat aside.ask .ask-answer__text:not(.ask-answer__text--muted) .ask-cite'
          )
          .click()
      )
      const minutes = /Minutes/.test(cited.where)
      await h.expect(
        (inMinutes) => {
          if (document.getElementById('pane')?.dataset.pane !== 'notes') return false
          // the label only: the Minutes tab may count the AI's suggestions waiting
          const tab = document.querySelector(
            '#pane-notes .notes__tab.is-on .notes__tab-label'
          )?.textContent
          return inMinutes
            ? tab === 'Minutes'
            : tab === 'Transcript' && !!document.querySelector('#pane-notes .is-found')
        },
        `citation [${cited.n}] opens the notes at that moment (${cited.where})`,
        { args: [minutes] }
      )
      h.signal('a-done')
    },

    async b(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      h.signal('key-b', await myKey(h))
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('b-joined')
      const ana = await h.untilFile('key-a')

      await h.untilFile('a-calling', 180000)
      await call.joinFromRing()
      await h.untilFile('a-heard-all', 300000)
      await h.clickSelector('#pane .call__leave')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'the room')
      await minutesReady(h)

      const tasks = await liveTasks(h, await myKey(h), ana)
      await openTasks(h)
      await expectTaskRow(h, tasks.linux.id, 'You', 'the Linux build is mine here')
      await expectTaskRow(h, tasks.notes.id, `Ana ${h.tag}`, 'the release notes are ana’s here')
      await inNotes(h, tasks)

      // The Linux build, checked off
      await h.untilFile('tasks-seen')
      await h.clickSelector(`#pane-chat aside.tasks .task[data-id="${tasks.linux.id}"] .task__box`)
      await h.waitMessage(
        'tasks',
        (m) => m.tasks?.some((task) => task.id === tasks.linux.id && task.done),
        30000,
        'the Linux build done'
      )
      h.check(true, 'checked the Linux build off')
      h.signal('b-checked')

      // ana's task, assigned to me: in my list, and on my Tasks button's count
      const id = await h.untilFile('a-assigned', 180000)
      await expectTaskRow(h, id, 'You', 'ana’s new task is mine here')
      const me = await myKey(h)
      const latest = await h.waitMessage(
        'tasks',
        (m) => m.tasks?.some((task) => task.id === id && task.owner === me),
        30000,
        'the task assigned to me'
      )
      const mine = latest.tasks.filter((task) => !task.done && task.owner === me).length
      await h.expect(
        (count) => {
          const button = document.querySelector('#pane-chat .chat-header__room')
          const badge = button?.querySelector('.btn__badge')
          return (
            badge &&
            !badge.hidden &&
            badge.textContent === String(count) &&
            button.getAttribute('aria-label') ===
              `Tasks, decisions and meetings, ${count} tasks open for you`
          )
        },
        `the Room button counts it (${mine} open for me)`,
        { args: [mine] }
      )
      h.signal('b-done')
      await h.untilFile('a-done', 900000)
    }
  }
}

async function myKey(h) {
  const message = await h.waitMessage('identity', (m) => m.state === 'ready' && m.me?.key)
  return message.me.key
}

function minutesReady(h) {
  return h.expect(
    () =>
      [...document.querySelectorAll('#pane-chat .call-card__chip')].some((el) =>
        /Minutes ready/.test(el.textContent)
      ),
    "the call's minutes are written",
    600000
  )
}

// The tasks ana added: the Linux build (bruno's, due on a Friday) and the release notes (ana's,
// due on a Wednesday)
async function liveTasks(h, bruno, ana) {
  const message = await h.waitMessage(
    'tasks',
    (m) =>
      !m.open &&
      ['linux', 'release notes'].every((word) =>
        m.tasks?.some((task) => task.callId && task.title.toLowerCase().includes(word))
      ),
    600000,
    'the tasks the AI found, added, in the room'
  )
  const fromCall = message.tasks.filter((task) => task.callId)
  h.log(
    'tasks: ' +
      fromCall
        .map((task) => `"${task.title}" ${task.owner.slice(0, 8)} ${task.due} ${task.dueAt}`)
        .join(' · ')
  )
  const linux = fromCall.find((task) => /linux/i.test(task.title))
  const notes = fromCall.find((task) => /release notes/i.test(task.title))
  h.check(!!linux && !!notes, 'the Linux build and the release notes are tasks')
  if (!linux || !notes) throw Object.assign(new Error('stopped at: the tasks'), { e2e: true })
  h.check(linux.owner === bruno, 'the Linux build’s owner is bruno, matched by name')
  h.check(notes.owner === ana, 'the release notes’ owner is ana, matched by name')
  // the due is the words said, and a day only when the model read one those words name
  const due = (task, word, weekday) =>
    task.due.includes(word) && (task.dueAt === 0 || new Date(task.dueAt).getDay() === weekday)
  h.check(due(linux, 'Friday', 5), 'the Linux build is due Friday')
  h.check(due(notes, 'Wednesday', 3), 'the release notes are due Wednesday')
  return { linux, notes }
}

async function openTasks(h) {
  await h.openPanel('Tasks', 'aside.tasks')
}

async function openAsk(h) {
  await h.until(() => {
    const button = document.querySelector(
      '#pane-chat .chat-header button[aria-label="Search and ask"]'
    )
    if (button?.getAttribute('aria-pressed') !== 'true') button?.click()
    return !document.querySelector('#pane-chat aside.ask')?.hidden
  }, 'the Search & ask panel')
}

// A task in the open Tasks panel, with whose it is on its owner chip and its due day
function expectTaskRow(h, id, owner, what) {
  return h.expect(
    (taskId, name) => {
      const row = document.querySelector(`#pane-chat aside.tasks .task[data-id="${taskId}"]`)
      const chip = row?.querySelector('.task__owner')
      return (
        // the chip's name, after its avatar's initial
        !!chip &&
        chip.lastChild?.textContent.trim() === name &&
        !chip.classList.contains('task__owner--said')
      )
    },
    what,
    { ms: 60000, args: [id, owner] }
  )
}

// What the AI found in the call, in its notes: the Linux build and the release notes, each added
// with a click, as nothing of the minutes becomes a task by itself
async function addFoundTasks(h) {
  await h.clickSelector('#pane-chat .call-card__open')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
  for (const word of ['linux', 'release notes']) {
    await h.expect(
      (want) =>
        [...document.querySelectorAll('#pane-notes .found-card--task')].some((one) =>
          one.querySelector('.found-card__title')?.textContent.toLowerCase().includes(want)
        ),
      'the AI found the task: ' + word,
      { ms: 600000, args: [word] }
    )
    await h.js((want) => {
      const one = [...document.querySelectorAll('#pane-notes .found-card--task')].find((item) =>
        item.querySelector('.found-card__title')?.textContent.toLowerCase().includes(want)
      )
      one.querySelector('.found-card__yes').click()
    }, word)
  }
  await h.clickSelector('#pane-notes .notes__back')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back to the room')
}

// The call's tasks in its notes are the same tasks, live
async function inNotes(h, tasks) {
  await h.clickSelector('#pane-chat .call-card__open')
  await h.expect(
    (ids) => {
      const items = [...document.querySelectorAll('#pane-notes .notes-action--live')]
      return (
        document.getElementById('pane')?.dataset.pane === 'notes' &&
        ids.every((want) => items.some((li) => li.textContent.includes(want)))
      )
    },
    'the call’s tasks are the live tasks',
    { ms: 30000, args: [[tasks.linux.title, tasks.notes.title]] }
  )
  await h.clickSelector('#pane-notes .notes__back')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back to the room')
  await openTasks(h)
}
