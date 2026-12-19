// Find a time: ana opens Schedule a meeting, picks Propose times and proposes two times for "Design
// review" in her own zone; the room shows the proposal's card on both apps (not a meeting: nothing
// in the calendar). Bruno marks the first Yes and the second If needed (his answers go once both
// are marked); ana marks hers; both see the tally and who answered. Bruno has no Pick. Ana picks
// the first time from Pick a time, after a confirm: the worker writes the usual meeting under the
// proposal's id, both cards say it was picked, the meeting is in Upcoming, and a late answer is
// refused.
const ROOM = (h) => `Find a time ${h.tag}`
const TITLE = 'Design review'
const WORKER = '/workers/main.js'
const CARD = '#pane-chat .meeting-card--proposal'

module.exports = {
  order: 135,
  simple: true,
  plan: [['a', 'b']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      const roomId = await roomIdOf(h)
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.length === 2,
        240000,
        'bruno in the members list'
      )

      // Schedule a meeting → Propose times: two times, two and three days out, at 14:00
      await h.header('Schedule a meeting')
      await h.clickSelector('.sched-dialog .sched-mode .seg__item:nth-child(2)')
      await h.expect(
        () =>
          document.querySelector('.sched-dialog .sched-when')?.hidden &&
          document.querySelectorAll('.sched-dialog .sched-slot').length === 2,
        'Propose times: two rows of times, and no single time'
      )
      await h.type('.sched-dialog #sched-title', TITLE)
      await h.type('.sched-dialog .sched-slot:nth-child(1) input[type=date]', day(2))
      await h.type('.sched-dialog .sched-slot:nth-child(1) input[type=time]', '14:00')
      await h.type('.sched-dialog .sched-slot:nth-child(2) input[type=date]', day(3))
      await h.type('.sched-dialog .sched-slot:nth-child(2) input[type=time]', '14:00')
      await h.shot('propose')
      const from = h.worker.messages.length
      await h.clickSelector('.sched-dialog button[type=submit]')
      const proposed = await since(h, from, 'times-proposed', 'the room took the proposal')
      await h.until(() => !document.querySelector('.sched-dialog'), 'the dialog closes')
      h.signal('proposed', proposed.proposalId)
      await h.expect((sel) => !!document.querySelector(sel + ' .proposal__slot'), 'the card', {
        args: [CARD],
        ms: 60000
      })
      h.check(
        !(await h.js(() =>
          document.querySelector('#pane-chat .meeting-card:not(.meeting-card--proposal)')
        )),
        'a proposal is no meeting yet'
      )

      // Ana marks hers, then waits for bruno's
      await h.clickSelector(`${CARD} .proposal__level[data-slot="0"][data-level="2"]`)
      await h.clickSelector(`${CARD} .proposal__level[data-slot="1"][data-level="0"]`)
      await h.untilFile('b-answered', 300000)
      await h.expect(
        (sel) =>
          [...document.querySelectorAll(sel + ' .proposal__tally')]
            .map((x) => x.textContent)
            .join('|') === '2 yes|1 if needed · 1 no',
        'ana sees both answers: 2 yes · 1 if needed and 1 no',
        { args: [CARD], ms: 120000 }
      )

      // Pick the first time, after the confirm
      await h.clickSelector(`${CARD} .proposal__pick`)
      await h.clickSelector('.menu .menu__item')
      await h.expect(
        () =>
          /^Pick /.test(document.querySelector('.modal-dialog .modal__title')?.textContent || ''),
        'the pick asks first'
      )
      const picking = h.worker.messages.length
      await h.click('Schedule it', { within: '.modal-dialog' })
      const picked = await since(h, picking, 'time-picked', 'the meeting written from the pick')
      h.check(picked.meetingId === proposed.proposalId, 'the meeting takes the proposal’s id')
      await h.expect(
        (sel) =>
          /picked a time/.test(document.querySelector(sel + ' .meeting-card__by')?.textContent),
        'the card says the time was picked',
        { args: [CARD], ms: 60000 }
      )
      await h.waitMessage(
        'upcoming',
        (m) => m.items?.some((item) => item.meetingId === proposed.proposalId),
        120000,
        'the meeting in Upcoming'
      )
      h.check(true, 'the picked meeting is in Upcoming')
      h.signal('picked')
      await h.untilFile('b-done', 240000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      const roomId = await roomIdOf(h)
      const proposalId = await h.untilFile('proposed', 300000)
      await h.expect(
        (sel) => !!document.querySelector(sel + ' .proposal__slot'),
        'the card reaches bruno',
        {
          args: [CARD],
          ms: 120000
        }
      )
      h.check(
        !(await h.js((sel) => document.querySelector(sel + ' .proposal__pick'), CARD)),
        'only the organizer picks'
      )
      const from = h.worker.messages.length
      await h.clickSelector(`${CARD} .proposal__level[data-slot="0"][data-level="2"]`)
      await h.sleep(1500)
      h.check(
        !h.worker.messages
          .slice(from)
          .some((m) => m.type === 'proposals' && m.proposals.some((p) => p.answers.mine)),
        'one time marked: nothing sent yet'
      )
      await h.clickSelector(`${CARD} .proposal__level[data-slot="1"][data-level="1"]`)
      await since(h, from, 'proposals', 'bruno’s answers in the room', (m) =>
        m.proposals.some((p) => p.id === proposalId && JSON.stringify(p.answers.mine) === '[2,1]')
      )
      h.signal('b-answered')
      await h.untilFile('picked', 300000)
      await h.expect(
        (sel) =>
          /picked a time/.test(document.querySelector(sel + ' .meeting-card__by')?.textContent) &&
          document.querySelector(sel + ' .proposal__slot.is-picked'),
        'bruno sees the time picked',
        { args: [CARD], ms: 120000 }
      )
      const late = h.worker.messages.length
      await send(h, 'answer-times', { roomId, proposalId, answers: ['no', 'no'] })
      const refused = await since(
        h,
        late,
        'error',
        'an answer after the pick is refused',
        (m) => m.request === 'answer-times'
      )
      h.check(refused.message === 'This is closed', 'refused: ' + refused.message)
      h.signal('b-done')
    }
  }
}

function pad(n) {
  return String(n).padStart(2, '0')
}

function day(ahead) {
  const at = new Date(Date.now() + ahead * 24 * 3600 * 1000)
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

async function roomIdOf(h) {
  const message = await h.waitMessage(
    'rooms',
    (m) => m.rooms.some((room) => room.name === ROOM(h)),
    60000,
    'the room in the list'
  )
  return message.rooms.find((room) => room.name === ROOM(h)).id
}

function send(h, type, payload) {
  return h.js(
    (worker, message) => window.bridge.writeWorkerIPC(worker, JSON.stringify(message)),
    WORKER,
    { type, ...payload }
  )
}

function since(h, from, type, what, pred = () => true, ms = 60000) {
  return h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === type && pred(m)),
    what,
    ms
  )
}
