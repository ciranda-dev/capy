// The daily check-in: ana schedules a Standup and both say Going. Ana fills hers from the meeting's
// card (the room's messages): the card of answers has the size it will have with more of them, and
// says the room is waiting for bruno. Bruno reads hers, one person at a time, and turns her first
// blocker into a task with a click. Ana joins the call; bruno joins late and fills his from the
// call's Agenda tab: both see the answers one person at a time over the agenda, the box doesn't
// move when his arrive, and with everyone who is going in the call offers to be skipped. Ana skips
// it and finds the blocker among the room's tasks, saying where it came from. Once the call is over
// the check-in is closed: its fields can't be changed.
const ROOM = (h) => `Daily ${h.tag}`
const TITLE = 'Daily'
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const BLOCKERS = ['Waiting for the API keys', 'Need a review of the schema']

module.exports = {
  order: 42,
  plan: [['a', 'b']],
  timeout: 600000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-joined', 300000)

      // A Standup two minutes out
      await h.header('Schedule a meeting')
      await h.clickSelector('.sched-dialog .sched-template[data-template="standup"]')
      const start = new Date(Math.ceil(Date.now() / 60000) * 60000 + 2 * 60000)
      const date = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
      const time = `${pad(start.getHours())}:${pad(start.getMinutes())}`
      await h.type('.sched-dialog #sched-title', TITLE)
      await h.type('.sched-dialog input[type=date]', date)
      await h.type('.sched-dialog input[type=time]', time)
      await h.clickSelector('.sched-dialog button[type=submit]')
      await h.until(() => !document.querySelector('.sched-dialog'), 'the dialog to close')
      h.signal('scheduled')

      // Going, and the card offers the check-in
      await h.expect(
        () =>
          document.querySelector('#pane-chat .meeting-card .sched-rsvp [data-answer="yes"]')
            ?.disabled === false,
        'Going can be answered here'
      )
      await h.clickSelector('#pane-chat .meeting-card .sched-rsvp [data-answer="yes"]')
      await h.expect(
        () => !!document.querySelector('#pane-chat .meeting-card .checkin-btn'),
        "the card offers the standup's check-in"
      )
      await h.untilFile('b-going', 180000)

      // Fill hers in: an empty card first, the same size as with answers in it
      await h.clickSelector('#pane-chat .meeting-card .checkin-btn')
      await h.expect(
        () => !!document.querySelector('.modal-dialog.checkin .checkin-card.is-empty'),
        'the dialog opens with no answers yet'
      )
      const empty = await sizes(h)
      await h.type('#checkin-yesterday', 'Reviewed the pairing flow')
      await h.type('#checkin-today', 'Write the check-in tests')
      await h.type('#checkin-blockers', BLOCKERS.join('\n'))
      await h.expect(
        () => document.querySelector('.checkin-form__status')?.textContent === 'Not saved yet',
        'the form says it is not saved yet'
      )
      await h.clickSelector('.checkin-form__save')
      await h.expect(
        () => /^Saved\./.test(document.querySelector('.checkin-form__status')?.textContent),
        'saved'
      )
      await h.expect(
        (names) => {
          const card = document.querySelector('.modal-dialog.checkin .checkin-card')
          return (
            card?.querySelector('.checkin-card__name')?.textContent === 'You' &&
            card.querySelectorAll('.checkin-card__point').length === names &&
            /Reviewed the pairing flow/.test(card.textContent)
          )
        },
        'her answers show on the card, the blockers a line each',
        { args: [BLOCKERS.length] }
      )
      await h.expect(
        () =>
          /1 of 2 going have filled theirs/.test(
            document.querySelector('.checkin-reader__count')?.textContent
          ),
        'the room says 1 of 2 going have filled theirs'
      )
      await h.expect(
        () => /Waiting for/.test(document.querySelector('.checkin-foot')?.textContent),
        'and that it is waiting for bruno'
      )
      const filled = await sizes(h)
      h.check(
        JSON.stringify(empty) === JSON.stringify(filled),
        `the reader keeps its size when an answer arrives (${empty} → ${filled})`
      )
      await h.shot('filled')
      await h.key('.modal-dialog.checkin', 'Escape')
      await h.until(() => !document.querySelector('.modal-dialog.checkin'), 'the dialog to close')
      h.signal('a-filled')

      // Bruno has made her first blocker a task: it shows as made on her side too
      await h.untilFile('b-task', 180000)
      await h.clickSelector('#pane-chat .meeting-card .checkin-btn')
      await h.expect(
        () => document.querySelector('.checkin-task')?.classList.contains('is-done'),
        'her first blocker is a task already (bruno made it)',
        60000
      )
      await h.key('.modal-dialog.checkin', 'Escape')

      // The call: the answers over the agenda
      await h.clickSelector('#pane-chat .meeting-card__join', { timeout: 120000 })
      await call.lobbyReady()
      await call.joinFromLobby()
      await h.expect(
        () => !!document.querySelector('#pane .checkin-call .checkin-card'),
        "the call's Agenda tab has the check-in"
      )
      await h.expect(
        () =>
          document.querySelector('#pane .checkin-call .checkin-card__name')?.textContent === 'You',
        'her own answers show in the call'
      )
      const before = await sizes(h, '#pane .checkin-call')
      h.signal('a-in-call')

      // Bruno joins late and fills his
      await h.untilFile('b-filled', 300000)
      await h.expect(
        () =>
          document.querySelectorAll('#pane .checkin-call .checkin-nav__at')[0]?.textContent ===
          '1 of 2',
        'two people have answered'
      )
      await h.expect(
        () => !!document.querySelector('#pane .checkin-call .checkin-foot__skip'),
        'everyone going has filled theirs: the call can be skipped'
      )
      const after = await sizes(h, '#pane .checkin-call')
      h.check(
        JSON.stringify(before) === JSON.stringify(after),
        `the reader in the call keeps its size when his arrive (${before} → ${after})`
      )
      await h.clickSelector('#pane .checkin-call .checkin-nav__btn:last-child')
      await h.expect(
        () =>
          /Late but here/.test(
            document.querySelector('#pane .checkin-call .checkin-card')?.textContent
          ) &&
          /Bruno/.test(
            document.querySelector('#pane .checkin-call .checkin-card__name')?.textContent
          ),
        'next shows bruno’s card, one person at a time'
      )
      await h.shot('in-call')

      // The round's card shows the blockers a person wrote here: on ana's turn the two lines she
      // wrote, joined in one, and nothing on bruno's, who wrote none
      await h.click('Start a round', { within: '.round' })
      await h.expect(() => !!document.querySelector('.round.is-running'), 'a round is going')
      const turns = {}
      for (let turn = 0; turn < 2; turn++) {
        const seen = await h.js(() => ({
          who: document.querySelector('.round-speaker__name')?.textContent,
          words: document.querySelector('.round-blocker__text')?.textContent,
          lit: document.querySelector('.round-blocker')?.classList.contains('has-text'),
          title: document.querySelector('.round-blocker')?.title
        }))
        turns[seen.who.replace(/ \(you\)$/, '')] = seen
        if (/ \(you\)$/.test(seen.who)) await h.shot('round-blocker')
        await h.clickSelector('.round__next')
        // the card moves on to the next person (or, after the last, to done) before it is read
        await h.expect(
          (who) =>
            document.querySelector('.round.is-idle') ||
            document.querySelector('.round-speaker__name')?.textContent !== who,
          'the card moves on',
          { args: [seen.who] }
        )
      }
      const mine = turns[ANA(h)]
      h.check(!!mine, `ana had a turn (${Object.keys(turns).join(', ')})`)
      h.check(
        mine.words === BLOCKERS.join(' · ') && mine.lit && mine.title === BLOCKERS.join(' · '),
        `her blockers show on the round's card (${mine.words})`
      )
      h.check(
        turns[BRUNO(h)] && turns[BRUNO(h)].words === '' && !turns[BRUNO(h)].lit,
        'and nothing on the card of bruno, who wrote none'
      )
      await h.expect(
        () => document.querySelector('.round.is-idle'),
        'the round ended after both had their turn'
      )

      // Skipping the call: ana goes back to the room
      await h.clickSelector('#pane .checkin-call .checkin-foot__skip')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'the room')
      h.signal('a-left')
      await h.openPanel('Tasks', 'aside.tasks')
      await h.expect(
        (text) =>
          [...document.querySelectorAll('.task')].some(
            (task) =>
              task.querySelector('.task__title')?.textContent === text &&
              /check-in/.test(task.querySelector('.task__from')?.textContent || '')
          ),
        'the blocker is a task, from the check-in',
        { args: [BLOCKERS[0]], ms: 60000 }
      )
      await h.shot('tasks')

      // Once the call is over, the check-in is closed
      await h.untilFile('b-left', 300000)
      await h.clickSelector('#pane-chat .meeting-card .checkin-btn')
      await h.expect(
        () =>
          /closed/.test(document.querySelector('.checkin-form__status')?.textContent) &&
          document.getElementById('checkin-today')?.readOnly === true &&
          document.querySelector('.checkin-form__save')?.disabled === true,
        'the call is over, so the check-in is closed',
        60000
      )
      h.signal('a-done')
    },

    async b(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('b-joined')
      await h.untilFile('scheduled', 300000)
      await h.focus()
      await h.expect(
        () =>
          document.querySelector('#pane-chat .meeting-card .sched-rsvp [data-answer="yes"]')
            ?.disabled === false,
        'Going can be answered here',
        { ms: 120000 }
      )
      await h.clickSelector('#pane-chat .meeting-card .sched-rsvp [data-answer="yes"]')
      await h.expect(
        () =>
          document
            .querySelector('#pane-chat .meeting-card .sched-rsvp [data-answer="yes"]')
            ?.getAttribute('aria-checked') === 'true',
        'answered Going'
      )
      await h.waitMessage(
        'meetings',
        (m) =>
          m.meetings.some((meeting) =>
            Object.values(meeting.rsvps).some((answers) => Object.keys(answers).length === 1)
          ),
        60000,
        'the worker to take the answer'
      )
      h.signal('b-going')

      // Ana's answers, a card per person; the first blocker becomes a task
      await h.untilFile('a-filled', 300000)
      await h.expect(
        () =>
          /^Fill in your check-in$/.test(
            document.querySelector('#pane-chat .meeting-card .checkin-btn')?.textContent
          ),
        'the card asks for his check-in'
      )
      await h.clickSelector('#pane-chat .meeting-card .checkin-btn')
      await h.expect(
        (names) => {
          const card = document.querySelector('.modal-dialog.checkin .checkin-card')
          return (
            /^Ana/.test(card?.querySelector('.checkin-card__name')?.textContent) &&
            card.querySelectorAll('.checkin-card__point').length === names
          )
        },
        "ana's card shows, with her blockers",
        { args: [BLOCKERS.length], ms: 120000 }
      )
      await h.clickSelector('.checkin-task:not(.is-done)')
      await h.expect(
        () => document.querySelector('.checkin-task')?.classList.contains('is-done'),
        'the first blocker is a task'
      )
      h.signal('b-task')
      await h.key('.modal-dialog.checkin', 'Escape')

      // Late: he joins the call and fills his from the Agenda tab
      await h.untilFile('a-in-call', 300000)
      await h.clickSelector('#pane-chat .meeting-card__join', { timeout: 120000 })
      await call.lobbyReady()
      await call.joinFromLobby()
      await h.expect(
        () => !!document.querySelector('#pane .checkin-call .checkin-card'),
        "the call's Agenda tab has the check-in"
      )
      const before = await sizes(h, '#pane .checkin-call')
      await h.clickSelector('#pane .checkin-call .checkin-btn')
      await h.type('#checkin-today', 'Late but here')
      await h.clickSelector('.checkin-form__save')
      await h.expect(
        () => /^Saved\./.test(document.querySelector('.checkin-form__status')?.textContent),
        'saved, from inside the call'
      )
      await h.key('.modal-dialog.checkin', 'Escape')
      await h.until(() => !document.querySelector('.modal-dialog.checkin'), 'the dialog to close')
      await h.expect(
        () => !!document.querySelector('#pane .checkin-call .checkin-foot__skip'),
        'everyone going has filled theirs'
      )
      const after = await sizes(h, '#pane .checkin-call')
      h.check(
        JSON.stringify(before) === JSON.stringify(after),
        `the reader keeps its size (${before} → ${after})`
      )
      h.signal('b-filled')

      await h.untilFile('a-left', 300000)
      await h.clickSelector('#pane .call__leave')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'the room')
      h.signal('b-left')
      await h.untilFile('a-done', 300000)
    }
  }
}

function pad(n) {
  return String(n).padStart(2, '0')
}

// The reader's height and its card's, in whole pixels: they must not change as answers come
function sizes(h, within = '.modal-dialog.checkin') {
  return h.js((selector) => {
    const reader = document.querySelector(selector + ' .checkin-reader')
    const card = reader.querySelector('.checkin-card')
    return [
      Math.round(reader.getBoundingClientRect().height),
      Math.round(card.getBoundingClientRect().height)
    ]
  }, within)
}
