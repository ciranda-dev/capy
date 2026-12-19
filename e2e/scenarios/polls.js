// Quick polls, planning poker and a fist of five: ana and bruno are in a call and open its Polls
// tab. Ana starts a poll (three options): both see the card, bruno's vote shows as a count with his
// face on ana's device, a person's vote changes until the poll closes (one vote each), and the last
// vote closes it for both. A hidden poll says how many voted, keeps each vote sealed until it ends
// and then shows the counts, never a face. A poker round keeps its votes hidden (no card on anyone's
// screen) until bruno reveals it with ana's vote in, then both see the same cards and the spread; a
// second round closes when both voted, with the highest and the lowest named. Bruno starts a fist
// of five and it reads "someone has concerns". The live card keeps its size while votes come and
// when they are revealed. After the call both open its notes and see the five polls under the
// call's Polls tab.
const ROOM = (h) => `Polls ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 130,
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
      await call.tab('polls')
      await composerReady(h)
      h.check(
        await h.js(() => document.querySelector('.poll-new__start').disabled),
        'Start is off until there is a question and two options'
      )
      await h.shot('composer')

      // ---- A quick poll with three options
      await startPoll(h, 'Ship on Friday?', ['Yes', 'No', 'Later'])
      await live(h, 'Ship on Friday?')
      await h.shot('poll-open')
      const quiet = await layout(h)
      h.signal('a-started-1')
      await h.untilFile('b-voted-yes')
      await countIs(h, 'Yes', 1, 'bruno’s vote shows as a count')
      h.signal('a-saw-yes')
      h.check(
        (await options(h)).find((o) => o.label === 'Yes').faces === 1,
        'with his face under the option'
      )
      h.check(same(quiet, await layout(h)), 'the card did not move when his vote came')
      await h.untilFile('b-voted-later')
      await countIs(h, 'Later', 1, 'bruno changed his vote: it moved to Later')
      await countIs(h, 'Yes', 0, 'one vote each: Yes lost his')
      h.signal('a-saw-later')
      await h.untilFile('b-voted-yes-again')
      await countIs(h, 'Yes', 1, 'and back to Yes')
      await h.clickSelector('.poll-opt__button[aria-label^="No:"]')
      await closed(h, 'the last vote closed the poll')
      h.check(
        JSON.stringify((await options(h)).map((o) => o.count)) === '[1,1,0]',
        'the counts are Yes 1, No 1, Later 0'
      )
      h.check(same(quiet, await layout(h)), 'and closing it left the card as big as it was')
      await h.shot('poll-closed')
      h.signal('a-closed-1')

      // ---- A hidden poll: sealed votes, counted once it closes, no faces
      await startPoll(h, 'How was the sprint?', ['Good', 'Bad'], { anon: true })
      await live(h, 'How was the sprint?')
      await earlier(h, 1)
      await h.untilFile('b-voted-hidden')
      await h.expect(
        () =>
          document.querySelector('.poll-card .poll-card__foot')?.textContent === '1 of 2 voted' &&
          [...document.querySelectorAll('.poll-card .poll-opt__count')].every(
            (el) => !el.textContent
          ),
        'a hidden poll says how many voted, and no count until it closes',
        60000
      )
      h.check(
        (await options(h)).every((o) => o.faces === 0) &&
          (await h.js(() => /Hidden poll/.test(document.querySelector('.poll-card').textContent))),
        'but nobody’s face is under an option, and the card says it is hidden'
      )
      await h.shot('poll-hidden')
      await h.clickSelector('.poll-card__end')
      await closed(h, 'ending the poll closed it for all')
      await countIs(h, 'Good', 1, 'then the votes open and the count shows')
      h.signal('a-closed-2')

      // ---- Planning poker: hidden until someone reveals
      await startPoker(h, 'Login page')
      await live(h, 'Login page')
      await h.click('8', { within: '.poll-deck' })
      await h.expect(
        () => document.querySelector('.poll-person.has-voted'),
        'my card is in, shown as voted'
      )
      h.check(
        (await people(h)).every((p) => !/^\d+$/.test(p.value)),
        'nobody’s card shows its value before the reveal, mine included'
      )
      const hiddenBox = await layout(h)
      await h.shot('poker-hidden')
      h.signal('a-voted-poker')
      await h.untilFile('b-revealed')
      await closed(h, 'bruno revealed the votes')
      const seen = await people(h)
      h.check(
        seen.filter((p) => p.value === '8').length === 1 && seen.some((p) => p.value === '–'),
        'my 8 shows, and the one who did not vote shows a dash'
      )
      h.check(
        same(hiddenBox, await layout(h)),
        'the reveal did not move the card or anything under it'
      )
      await h.shot('poker-revealed')

      // A second round closes when both voted, and names the highest and the lowest
      await startPoker(h, 'Checkout')
      await live(h, 'Checkout')
      await h.click('3', { within: '.poll-deck' })
      h.signal('a-voted-3')
      await h.untilFile('b-voted-13')
      await closed(h, 'the second round closed when both voted')
      const stats = await h.js(() => document.querySelector('.poll-stats').textContent)
      h.check(
        /Median 8 · Average 8 · Range 3–13/.test(stats),
        `the spread is shown (${stats.trim()})`
      )
      h.check(
        stats.includes(`Highest: ${BRUNO(h)}`) && stats.includes(`Lowest: ${ANA(h)}`),
        'with the highest and the lowest named'
      )
      await h.shot('poker-spread')
      h.signal('a-closed-poker-2')

      // ---- A fist of five, started by bruno
      await h.untilFile('b-started-fist')
      await live(h, 'Ready to ship?')
      await h.click('5', { within: '.poll-deck' })
      await closed(h, 'the fist of five closed when both voted')
      await h.expect(
        () => /Someone has concerns/.test(document.querySelector('.poll-stats__read').textContent),
        'one at 5 and one at 2 reads as concerns'
      )
      await h.shot('fist')
      h.signal('a-done')
      await h.untilFile('b-done')

      // ---- The call's notes show all five
      await h.leaveCall()
      await notesPolls(h, 'a')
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
      await call.tab('polls')
      await composerReady(h)

      // ---- The poll
      await h.untilFile('a-started-1')
      await live(h, 'Ship on Friday?')
      await vote(h, 'Yes')
      h.signal('b-voted-yes')
      await countIs(h, 'Yes', 1, 'my vote counts')
      await h.untilFile('a-saw-yes')
      await vote(h, 'Later')
      await countIs(h, 'Later', 1, 'and my changed vote counts, once')
      await countIs(h, 'Yes', 0, 'not twice')
      h.signal('b-voted-later')
      await h.untilFile('a-saw-later')
      await vote(h, 'Yes')
      await countIs(h, 'Yes', 1, 'and back')
      h.signal('b-voted-yes-again')
      await closed(h, 'ana’s vote closed the poll')
      await h.untilFile('a-closed-1')

      // ---- The hidden poll
      await live(h, 'How was the sprint?')
      await earlier(h, 1)
      await vote(h, 'Good')
      h.signal('b-voted-hidden')
      await closed(h, 'ana ended the hidden poll')
      await h.untilFile('a-closed-2')
      h.check(
        (await options(h)).every((o) => o.faces === 0),
        'a hidden poll shows no faces after it closed either'
      )

      // ---- Poker: ana's card is in, bruno reveals before voting
      await live(h, 'Login page')
      await h.untilFile('a-voted-poker')
      await h.expect(
        () => document.querySelector('.poll-person.has-voted'),
        'ana’s card is in, shown as voted'
      )
      h.check(
        (await people(h)).every((p) => !/^\d+$/.test(p.value)),
        'and its value is not on my screen'
      )
      await h.shot('poker-hidden')
      await h.clickSelector('.poll-card__end')
      await closed(h, 'I revealed the votes')
      h.check(
        (await people(h)).some((p) => p.value === '8'),
        'ana’s 8 shows now'
      )
      h.signal('b-revealed')

      // Second round
      await live(h, 'Checkout')
      await h.untilFile('a-voted-3')
      h.check(
        (await people(h)).every((p) => !/^\d+$/.test(p.value)),
        'ana’s 3 is not on my screen before I vote'
      )
      await h.click('13', { within: '.poll-deck' })
      h.signal('b-voted-13')
      await closed(h, 'the round closed')
      await h.untilFile('a-closed-poker-2')

      // ---- The fist of five
      await startFist(h, 'Ready to ship?')
      await live(h, 'Ready to ship?')
      h.signal('b-started-fist')
      await h.click('2', { within: '.poll-deck' })
      await closed(h, 'the fist of five closed')
      await h.expect(
        () => /Someone has concerns/.test(document.querySelector('.poll-stats__read').textContent),
        'it reads as concerns here too'
      )
      h.signal('b-done')
      await h.untilFile('a-done')
      await h.leaveCall()
      await notesPolls(h, 'b')
    }
  }
}

// ---- helpers

function composerReady(h) {
  return h.expect(
    () => document.querySelectorAll('.poll-kinds__kind').length === 3,
    'the Polls tab offers a poll, planning poker and a fist of five'
  )
}

async function startPoll(h, question, labels, { anon = false } = {}) {
  await h.click('Poll', { within: '.poll-kinds' })
  await h.type('.poll-new .poll-field__input', question)
  for (let i = 0; i < labels.length; i++) {
    if (i >= 2) {
      await h.click('Add an option', { within: '.poll-new' })
    }
    await h.type(`.poll-optlist__item:nth-child(${i + 1}) input`, labels[i])
  }
  if (anon) await h.clickSelector('.poll-anon input')
  await h.clickSelector('.poll-new__start')
}

async function startPoker(h, question) {
  await h.click('Poker', { within: '.poll-kinds' })
  await h.type('.poll-new .poll-field__input', question)
  await h.clickSelector('.poll-new__start')
}

async function startFist(h, question) {
  await h.click('Fist', { within: '.poll-kinds' })
  await h.type('.poll-new .poll-field__input', question)
  await h.clickSelector('.poll-new__start')
}

function live(h, question) {
  return h.expect(
    (q) => {
      const card = document.querySelector('.poll-card:not([hidden])')
      return card && card.querySelector('.poll-card__q').textContent === q
    },
    `the poll "${question}" is on the card`,
    { args: [question], ms: 60000 }
  )
}

function closed(h, what) {
  return h.expect(() => document.querySelector('.poll-card.is-closed'), what, { ms: 60000 })
}

function earlier(h, n) {
  return h.expect(
    (want) => document.querySelectorAll('.polls__list .poll-result').length >= want,
    `the call lists ${n} earlier poll${n === 1 ? '' : 's'} kept in the room`,
    { args: [n], ms: 60000 }
  )
}

async function vote(h, label) {
  await h.js((text) => {
    const button = [...document.querySelectorAll('.poll-opt__button')].find(
      (el) => el.querySelector('.poll-opt__label')?.textContent === text
    )
    button.click()
  }, label)
}

function options(h) {
  return h.js(() =>
    [...document.querySelectorAll('.poll-card .poll-opt')].map((li) => ({
      label: li.querySelector('.poll-opt__label').textContent,
      count: Number(li.querySelector('.poll-opt__count').textContent),
      faces: li.querySelectorAll('.poll-opt__who .avatar').length,
      mine: li.querySelector('.poll-opt__button').getAttribute('aria-pressed') === 'true'
    }))
  )
}

function countIs(h, label, count, what) {
  return h.expect(
    (l, n) => {
      const row = [...document.querySelectorAll('.poll-card .poll-opt')].find(
        (li) => li.querySelector('.poll-opt__label').textContent === l
      )
      return row && Number(row.querySelector('.poll-opt__count').textContent) === n
    },
    what,
    { args: [label, count], ms: 60000 }
  )
}

function people(h) {
  return h.js(() =>
    [...document.querySelectorAll('.poll-card .poll-person')].map((li) => ({
      name: li.title,
      value: li.querySelector('.poll-person__value').textContent.trim(),
      voted: li.classList.contains('has-voted')
    }))
  )
}

// The boxes of the card and its parts (what comes under it is the composer, which a closed
// poll brings back)
function layout(h) {
  return h.js(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect()
      return [r.top, r.left, r.width, r.height].map((n) => Math.round(n * 10) / 10)
    }
    const card = document.querySelector('.poll-card')
    return {
      card: box(card),
      parts: [
        ...card.querySelectorAll('.poll-card__q, .poll-opts, .poll-deck, .poll-people, .poll-stats')
      ].map(box)
    }
  })
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// The call's notes: five polls under the Polls tab, in the order they were started
async function notesPolls(h, me) {
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back in the room')
  h.win.setContentSize(1200, 800)
  await h.clickSelector('#pane-chat li.call-card button.call-card__open', { timeout: 60000 })
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
  await h.click('Polls', { within: '#pane-notes .notes__tabs' })
  const cards = await h.poll(
    async () => {
      const list = await h.js(() =>
        [...document.querySelectorAll('#pane-notes .poll-result')].map((card) => ({
          kind: card.querySelector('.poll-result__kind').textContent,
          q: card.querySelector('.poll-result__q').textContent,
          text: card.textContent
        }))
      )
      return list.length === 5 ? list : null
    },
    'the notes to list the five polls',
    120000
  )
  h.check(
    cards.map((c) => c.q).join('|') ===
      'Ship on Friday?|How was the sprint?|Login page|Checkout|Ready to ship?',
    'in the order they were started'
  )
  h.check(
    cards.map((c) => c.kind).join() === 'POLL,POLL,PLANNING POKER,PLANNING POKER,FIST OF FIVE',
    'a poll, a hidden poll, two poker rounds and a fist of five'
  )
  h.check(
    cards[1].text.includes('hidden poll') &&
      (await h.js(
        () =>
          document.querySelectorAll('#pane-notes .poll-result')[1].querySelectorAll('.avatar')
            .length
      )) === 0,
    'the hidden poll kept its counts and nobody’s face'
  )
  h.check(
    (await h.js(
      () =>
        document.querySelectorAll('#pane-notes .poll-result')[0].querySelectorAll('.avatar').length
    )) >= 2,
    'the open poll kept who voted what'
  )
  h.check(
    /Median 8 · Average 8 · Range 3–13/.test(cards[3].text) && /concerns/.test(cards[4].text),
    'the spread and the read of the fist of five are there'
  )
  await h.shot(`${me}-notes-polls`)
}
