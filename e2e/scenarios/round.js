// A round with a timer per person: ana and bruno are in a call and open its Agenda tab, where the
// round's card waits (nobody hosts it). Ana picks 1:30 and starts it: both devices show the same
// order and the same speaker, and the timer starts from 1:30. Bruno presses Next and ana's card
// follows; ana pauses and bruno's card freezes; ana skips and the speaker goes to the end of the
// order on both; Finish ends it. Then bruno starts a round of 1 minute and the timer goes amber (20
// s left) and red (time is up) on both without the card, or anything under it, moving a pixel. Ana
// leaves and comes back to the call while the round goes, and her device gets it as it is (the same
// order, the same speaker, red).
const ROOM = (h) => `Round ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 125,
  plan: [['a', 'b']],
  timeout: 420000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      await call.untilTiles(2)
      await call.tab('agenda')
      await h.openFold('round')
      await idle(h)

      // The first round: 1:30 each
      await h.click('1:30', { within: '.round__times' })
      await h.expect(
        () => document.querySelector('.round__time[aria-checked="true"]')?.textContent === '1:30',
        'the time for each is 1:30'
      )
      await h.click('Start a round', { within: '.round' })
      await running(h, 1)
      const first = await state(h)
      h.check(first.order.length === 2, 'both are in the order')
      h.check(
        /^1:(1\d|2\d|30)$/.test(first.time),
        `the timer counts down from 1:30 (${first.time})`
      )
      h.signal('a-state-1', first)
      const b1 = JSON.parse(await h.untilFile('b-state-1'))
      h.check(
        same(first, b1),
        `bruno's device shows the same order and speaker (${first.order.join(' → ')})`
      )

      // Skip: the first speaker goes to the end, on both devices
      await h.clickSelector('.round__skip')
      await h.expect(
        (want) =>
          [...document.querySelectorAll('.round-order__item')].map((el) => el.title).join() ===
          want,
        'Skip put the first speaker at the end of the order',
        { args: [[first.order[1], first.order[0]].join()] }
      )
      h.signal('a-skipped')

      // Bruno presses Next: the speaker moves on here too
      await h.untilFile('b-pressed-next')
      await running(h, 2)
      const second = await state(h)
      h.check(
        second.speaker === first.order[0] && second.order[1] === first.order[0],
        `Next on the other device moved my card to ${second.speaker}`
      )
      h.check(second.next === 'Finish', 'the last turn offers Finish')

      // Pause here: the other card freezes and says so
      await h.clickSelector('.round__pause')
      await h.expect(() => document.querySelector('.round.is-paused'), 'the round is paused')
      const frozen = (await state(h)).time
      h.signal('a-paused')
      await h.untilFile('b-saw-paused')
      await h.sleep(2200)
      h.check((await state(h)).time === frozen, `the timer stands still at ${frozen}`)
      h.signal('a-held')
      await h.untilFile('b-resumed')
      await h.expect(() => !document.querySelector('.round.is-paused'), 'resumed from bruno')

      // Skip is off on the last turn
      h.check(
        await h.js(() => document.querySelector('.round__skip').disabled),
        'Skip is off for the last person'
      )
      await h.clickSelector('.round__next')
      await h.expect(
        () =>
          document.querySelector('.round.is-idle') &&
          /DONE/.test(document.querySelector('.round__eyebrow').textContent),
        'Finish ends the round'
      )
      h.signal('a-finished')

      // The second round, started by bruno: the colours
      await running(h, 1, 60000)
      const round2 = await state(h)
      h.check(
        /^(0:5\d|1:00)$/.test(round2.time),
        `the second round runs 1 minute each (${round2.time})`
      )
      const quiet = await layout(h)
      h.signal('a-round-2')
      await phase(h, 'is-warn', 60000)
      h.check(
        /s left$/.test(await h.js(() => document.querySelector('.round__status').textContent)),
        'amber says how many seconds are left'
      )
      await h.shot('amber')
      const amber = await layout(h)
      h.check(same2(quiet, amber), 'nothing moved when the timer turned amber')
      await phase(h, 'is-over', 60000)
      await h.shot('red')
      const red = await layout(h)
      h.check(same2(quiet, red), 'nothing moved when the timer turned red')
      h.check(
        /^\+/.test(await h.js(() => document.querySelector('.round__time-left').textContent)),
        'past the time it counts up from zero'
      )
      h.signal('a-red')
      await h.untilFile('b-red')

      // Out of the call and back in: the round is as bruno's device holds it
      const order = (await state(h)).order
      const speaker = (await state(h)).speaker
      await h.leaveCall()
      await h.joinCall()
      await call.untilTiles(2)
      await call.tab('agenda')
      await h.openFold('round')
      await h.expect(
        (want) => {
          const names = [...document.querySelectorAll('.round-order__item')].map((el) => el.title)
          return (
            document.querySelector('.round.is-running') &&
            names.join() === want.order.join() &&
            document.querySelector('.round-speaker__name')?.textContent.startsWith(want.speaker)
          )
        },
        'back in the call, the round is there with the same order and speaker',
        { ms: 60000, args: [{ order, speaker }] }
      )
      h.signal('a-back')
      await h.untilFile('b-done')
    },

    async b(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(BRUNO(h), { look: 1 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')
      await call.untilTiles(2)
      await call.tab('agenda')
      await h.openFold('round')
      await idle(h)

      // The first round, started on ana's device
      await running(h, 1, 60000)
      const mine = await state(h)
      h.signal('b-state-1', mine)
      const a1 = JSON.parse(await h.untilFile('a-state-1'))
      h.check(same(a1, mine), 'same order and speaker as ana’s device')
      h.check(/^1:(1\d|2\d|30)$/.test(mine.time), `1:30 each, as ana picked (${mine.time})`)
      await h.untilFile('a-skipped')
      await h.expect(
        (want) =>
          [...document.querySelectorAll('.round-order__item')].map((el) => el.title).join() ===
          want,
        'ana’s Skip shows here: the first speaker is last',
        { args: [[a1.order[1], a1.order[0]].join()] }
      )
      await h.clickSelector('.round__next')
      h.signal('b-pressed-next')
      await running(h, 2)

      await h.untilFile('a-paused')
      await h.expect(
        () =>
          document.querySelector('.round.is-paused') &&
          document.querySelector('.round__status').textContent === 'Paused',
        "ana's pause shows here"
      )
      h.signal('b-saw-paused')
      await h.untilFile('a-held')
      await h.clickSelector('.round__pause')
      await h.expect(() => !document.querySelector('.round.is-paused'), 'resumed')
      h.signal('b-resumed')
      await h.expect(
        () =>
          document.querySelector('.round.is-idle') &&
          /DONE/.test(document.querySelector('.round__eyebrow').textContent),
        'ana finished the round'
      )
      await h.untilFile('a-finished')

      // The second round: 1 minute, started here
      await h.click('1 min', { within: '.round__times' })
      await h.click('Start another round', { within: '.round' })
      await running(h, 1)
      await h.untilFile('a-round-2')
      await phase(h, 'is-warn', 60000)
      await phase(h, 'is-over', 60000)
      h.check(
        await h.js(() => document.querySelector('.round__status').textContent === "Time's up"),
        'red says the time is up'
      )
      h.signal('b-red')
      await h.untilFile('a-back')
      h.check(true, 'ana came back to the call and found the round')
      h.signal('b-done')
    }
  }
}

// The round card is waiting: not started
function idle(h) {
  return h.expect(
    () =>
      document.querySelector('.round.is-idle') &&
      document.querySelector('.round__start')?.textContent.includes('Start a round'),
    'the Agenda tab has a round card, not started'
  )
}

// The round is running, on this person's turn number `n`
function running(h, n, ms = 30000) {
  return h.expect(
    (turn) =>
      document.querySelector('.round.is-running') &&
      new RegExp(`ROUND · ${turn} OF 2`).test(
        document.querySelector('.round__eyebrow').textContent
      ),
    `the round is on turn ${n} of 2`,
    { ms, args: [n] }
  )
}

function phase(h, name, ms) {
  return h.expect((cls) => document.querySelector('.round.' + cls), `the timer is ${name}`, {
    ms,
    args: [name]
  })
}

// What the card shows
function state(h) {
  return h.js(() => ({
    order: [...document.querySelectorAll('.round-order__item')].map((el) => el.title),
    speaker: document.querySelector('.round-speaker__name')?.textContent.replace(/ \(you\)$/, ''),
    time: document.querySelector('.round__time-left')?.textContent,
    next: document.querySelector('.round__next')?.textContent.trim()
  }))
}

const same = (a, b) => a.order.join() === b.order.join() && a.speaker === b.speaker

// The boxes of the card and of what is under it
function layout(h) {
  return h.js(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect()
      return [r.top, r.left, r.width, r.height].map((n) => Math.round(n * 10) / 10)
    }
    const card = document.querySelector('.round')
    return {
      card: box(card),
      parts: [
        ...card.querySelectorAll(
          '.round-speaker, .round__bar, .round__clock, .round__controls, .round-order'
        )
      ].map(box),
      below: [...card.parentElement.children].slice(1).map(box)
    }
  })
}

const same2 = (a, b) => JSON.stringify(a) === JSON.stringify(b)
