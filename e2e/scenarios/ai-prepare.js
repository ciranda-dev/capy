// Getting ready with the AI on this computer (11.14 "Prepare me", 11.23 the daily written for you,
// 11.25 asking the past from a call). Two apps in a room with a daily Standup. The models are QVAC's
// own, from ~/.qvac/models (the minutes' Qwen3 1.7B and EmbeddingGemma): no fake AI worker, so the
// prompts are what a real small model reads. What the scenario seeds it seeds through the worker's
// own messages, as the app's views send them (an earlier call of the daily with what was said, its
// minutes and a decision marked; tasks; check-ins), because speech through Whisper is 8.4's
// followup scenario, not this one: the mic's transcription is off here.
//
//  - Prepare me, from the meeting's details: the last time (its minutes), the open tasks, the
//    decisions and the message since show in cards of a fixed size, a "Since last time" is written on
//    this computer, nothing is posted to the room and nothing moves when it arrives.
//  - Ask the past, in a call that is the next occurrence: the call's Ask tab answers from the
//    earlier call, a source opens right there (the call is still the pane) and a word only the
//    live call has is not found: the call you are in is left out.
//  - The daily written for you, in that call: bruno also says things (his own words, with a passphrase
//    that must never show in ana's draft); ana's draft comes from her lines only (the worker's
//    `checkin-source`), is not a record until she presses Save, fills the form on Use, and bruno
//    sees her check-in only once saved.
//  - On a Friday: the week's dailies of the daily, what each person reported, a summary written on
//    this computer and posted to the room with a click, which bruno receives as ana's message.
const ROOM = (h) => `Prep ${h.tag}`
const TITLE = 'Daily'
const MINUTES = (bruno) => ({
  title: 'API freeze',
  summary:
    'The team agreed to freeze the API on Friday and ship the beta on macOS and Linux first.',
  topics: [{ title: 'API', summary: 'The API is frozen on Friday.' }],
  decisions: ['Freeze the API on Friday'],
  actionItems: [{ owner: bruno, task: 'Prepare the Linux build', due: 'Friday' }],
  openQuestions: ['Who reviews the API change?'],
  nextSteps: ['Send the beta invites']
})
const SAID_BEFORE = [
  'We should freeze the API on Friday so the beta can ship.',
  'Agreed, the API freeze is on Friday and Linux comes right after macOS.'
]
const ANA_SAYS = [
  'Yesterday I finished the invite emails and the pricing page.',
  'Today I will send the beta invites to the first twenty people.',
  "I am stuck waiting for the API review from Bruno, so I can't test the signup."
]
const BRUNO_SAYS = ['My secret passphrase is marmalade and I will not share it.']

module.exports = {
  order: 61,
  plan: [['a', 'b']],
  timeout: 1800000,
  speech: false,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-joined', 300000)
      const roomId = await roomIdOf(h, ROOM(h))
      const me = await myKey(h)
      await h.js(async () => {
        // no transcription from the mic, and no minutes written for the calls of this scenario
        const settings = await import('./js/settings.js')
        settings.set('transcribe', false)
        settings.set('autoMinutes', false)
      })

      // A daily from three weeks ago, every day, at 09:00 UTC
      const start = daysFrom(new Date(), -21)
      await send(h, 'schedule-meeting', {
        roomId,
        ref: 'prep',
        meeting: {
          title: TITLE,
          description: '',
          date: start,
          time: '09:00',
          tz: 'UTC',
          minutes: 15,
          repeat: { freq: 'daily', days: [], until: null },
          agenda: [],
          template: 'standup'
        }
      })
      const scheduled = await h.waitMessage('meeting-scheduled', (m) => m.ref === 'prep', 30000)
      const meetingId = scheduled.meetingId
      const upcoming = await h.waitMessage(
        'upcoming',
        (m) => m.items?.some((i) => i.meetingId === meetingId && i.end > Date.now()),
        60000,
        'the next occurrence'
      )
      const next = upcoming.items
        .filter((i) => i.meetingId === meetingId && i.end > Date.now())
        .sort((a, b) => a.start - b.start)[0]
      const before = daysFrom(new Date(next.occurrence + 'T12:00:00Z'), -1)
      const friday = lastFriday(next.occurrence)
      h.signal('meeting', JSON.stringify({ meetingId, next: next.occurrence, friday }))
      h.log(`the daily: next ${next.occurrence}, held before ${before}, the Friday ${friday}`)

      // The earlier call of the daily: what was said, a decision marked, the minutes
      await send(h, 'join-call', { roomId, meeting: { meetingId, occurrence: before } })
      const old = await liveCallId(h, roomId, null)
      let at = 0
      for (const text of SAID_BEFORE) {
        await send(h, 'add-segment', {
          roomId,
          callId: old,
          startMs: at,
          endMs: at + 100, // the call ends in a moment: the time is real
          text,
          lang: 'en'
        })
        at += 200
      }
      await send(h, 'mark-decision', { roomId, text: 'Freeze the API on Friday', momentMs: 2000 })
      await h.sleep(500)
      await send(h, 'leave-call', { roomId })
      await send(h, 'set-minutes', {
        roomId,
        callId: old,
        minutes: MINUTES(`Bruno ${h.tag}`),
        model: 'e2e'
      })
      await send(h, 'set-task', { roomId, task: { title: 'Send the beta invites', owner: me } })
      await h.sleep(1500) // past the earlier call's own clock
      await h.sendMessage('The Linux build is ready for review')
      const messagesBefore = (await h.messageTexts()).length

      // ---- Prepare me, from the meeting's details
      await h.clickSelector('#pane-chat .meeting-card .meeting-card__open')
      await h.clickSelector('.sched-detail .sched-detail__prepare')
      await h.expect(
        () =>
          document.querySelectorAll('.modal-dialog.prepare .prepare__card:not(.is-waiting)')
            .length === 4,
        'Prepare me has its four cards'
      )
      const cards = await h.js(() =>
        [...document.querySelectorAll('.modal-dialog.prepare .prepare__card')].map((card) => ({
          label: card.querySelector('.prepare__label').textContent,
          text: card.textContent
        }))
      )
      h.check(/API freeze/.test(cards[0].text), 'the last minutes are the earlier call’s')
      h.check(
        /Send the beta invites/.test(cards[1].text) &&
          !/Prepare the Linux build/.test(cards[1].text),
        'the open tasks: hers, and not the minutes’ action item (no task until someone adds it)'
      )
      h.check(/Freeze the API on Friday/.test(cards[2].text), 'the decision')
      h.check(/Linux build is ready/.test(cards[3].text), 'the message since')
      const sizeOf = () =>
        h.js(() =>
          [
            '.modal-dialog.prepare',
            '.prepare__summary',
            ...[1, 2, 3, 4].map((n) => `.prepare__card:nth-child(${n})`)
          ].map((selector) => {
            const rect = document.querySelector(selector).getBoundingClientRect()
            return [Math.round(rect.width), Math.round(rect.height)]
          })
        )
      const early = await sizeOf()
      await h.expect(
        () => {
          const text = document.querySelector(
            '.modal-dialog.prepare .prepare__summary .prepare__text'
          )
          return text && !text.classList.contains('is-muted') && text.textContent.length > 20
        },
        '"Since last time" is written on this computer',
        { ms: 600000 }
      )
      const late = await sizeOf()
      h.check(
        JSON.stringify(early) === JSON.stringify(late),
        `nothing moves when the summary arrives (${JSON.stringify(early)} → ${JSON.stringify(late)})`
      )
      const summary = await h.js(
        () =>
          document.querySelector('.modal-dialog.prepare .prepare__summary .prepare__text')
            .textContent
      )
      h.log(`since last time: "${summary}"`)
      await h.shot('prepare')
      await h.key('.modal-dialog.prepare', 'Escape')
      await h.until(() => !document.querySelector('.modal-dialog.prepare'), 'Prepare me to close')
      h.check((await h.messageTexts()).length === messagesBefore, 'Prepare me posted nothing')
      h.signal('a-prepared')

      // ---- The call that is the next occurrence: Ask the past, then the daily written for you
      await h.js(
        async (item) => {
          const events = await import('./js/events.js')
          events.emit('open-call', {
            roomId: item.roomId,
            meeting: { meetingId: item.meetingId, occurrence: item.occurrence, title: item.title }
          })
        },
        { roomId, meetingId, occurrence: next.occurrence, title: TITLE }
      )
      await call.lobbyReady()
      await call.joinFromLobby()
      const live = await liveCallId(h, roomId, old)
      await send(h, 'add-segment', {
        roomId,
        callId: live,
        startMs: 0,
        endMs: 3000,
        text: 'The release codename today is pelican.',
        lang: 'en'
      })
      await send(h, 'add-segment', {
        roomId,
        callId: live,
        startMs: 4000,
        endMs: 9000,
        text: ANA_SAYS[0],
        lang: 'en'
      })
      await send(h, 'add-segment', {
        roomId,
        callId: live,
        startMs: 10000,
        endMs: 15000,
        text: ANA_SAYS[1],
        lang: 'en'
      })
      await send(h, 'add-segment', {
        roomId,
        callId: live,
        startMs: 16000,
        endMs: 22000,
        text: ANA_SAYS[2],
        lang: 'en'
      })
      h.signal('a-in-call')
      await h.untilFile('b-said', 300000)

      await call.tab('ask')
      const askSize = await h.js(() => {
        const panel = document.querySelector('#pane .call-ins').getBoundingClientRect()
        return [Math.round(panel.width), Math.round(panel.height)]
      })
      // nothing is read until EmbeddingGemma's terms are accepted on this computer
      await h.click('Read and accept', { within: '#pane .call-ask__status' })
      await h.click('Accept', { within: 'dialog.terms-modal' })
      await h.expect(
        () => /Ready/.test(document.querySelector('#pane .call-ask__status')?.textContent),
        'the Ask tab has read the room’s calls',
        { ms: 600000 }
      )
      await h.shot('ask-ready')
      await h.type('#pane .call-ask__input', 'What did we decide about the API?')
      await h.js(() => document.querySelector('#pane .call-ask__form').requestSubmit())
      const answered = await h.expect(
        () => {
          const card = document.querySelector('#pane .call-ask__answer')
          const text = card?.querySelector('.call-ask__text:not(.is-muted)')
          if (!text || !card.querySelector('.call-ask__foot')) return null
          return {
            answer: text.textContent.trim(),
            sources: card.querySelectorAll('.call-ask__source').length
          }
        },
        '"What did we decide about the API?" is answered in the call',
        { ms: 600000 }
      )
      h.log(`answer: "${answered.answer.slice(0, 300)}" (${answered.sources} sources)`)
      h.check(/friday|freeze|api/i.test(answered.answer), 'the answer is about the API freeze')
      h.check(!/pelican/i.test(answered.answer), 'the call you are in is left out of the past')
      if (answered.sources > 0) {
        await h.clickSelector('#pane .call-ask__source')
        await h.expect(
          () => document.querySelectorAll('#pane .call-ask__quote .call-ask__line').length > 0,
          'a source opens right there with the lines it read'
        )
      } else {
        h.log('the model cited nothing this time')
      }
      h.check(
        (await h.js(() => document.getElementById('pane')?.dataset.pane)) === 'call',
        'still in the call, the notes did not open'
      )
      const askAfter = await h.js(() => {
        const panel = document.querySelector('#pane .call-ins').getBoundingClientRect()
        return [Math.round(panel.width), Math.round(panel.height)]
      })
      h.check(
        JSON.stringify(askSize) === JSON.stringify(askAfter),
        `the panel keeps its size when the answer comes (${askSize} → ${askAfter})`
      )
      await h.shot('ask-answer')
      // the word only the live call has is not in the past
      await h.type('#pane .call-ask__input', 'What is the release codename?')
      await h.js(() => document.querySelector('#pane .call-ask__form').requestSubmit())
      await h.expect(
        () => {
          const card = document.querySelector('#pane .call-ask__answer')
          return (
            /codename/.test(card?.querySelector('.call-ask__question')?.textContent || '') &&
            !!card.querySelector('.call-ask__foot, .call-ask__text.is-muted:not(:only-child)') &&
            !/Reading the calls/.test(card.textContent)
          )
        },
        'the codename question is answered',
        { ms: 600000 }
      )
      const codename = await h.js(() =>
        [...document.querySelectorAll('#pane .call-ask__answer .call-ask__text')]
          .map((el) => el.textContent)
          .join(' ')
      )
      h.check(
        !/pelican/i.test(codename),
        `no pelican from the call you are in ("${codename.slice(0, 120)}")`
      )

      // ---- The daily written for you: her own words only
      await call.tab('agenda')
      await h.clickSelector('#pane .checkin-call .checkin-btn')
      await h.expect(
        () => !!document.querySelector('.modal-dialog.checkin .checkin-draft'),
        'her check-in has a place for a draft'
      )
      const idle = await h.js(() => {
        const box = document.querySelector('.checkin-draft').getBoundingClientRect()
        return [Math.round(box.width), Math.round(box.height)]
      })
      h.check(
        (await h.js(() => document.querySelector('.checkin-draft').dataset.phase)) === 'idle',
        'the draft waits for her click'
      )
      await h.clickSelector('.checkin-draft__go')
      await h.expect(
        () => document.querySelectorAll('.checkin-draft__point').length > 0,
        'a draft is written from what she said',
        { ms: 600000 }
      )
      const draftSize = await h.js(() => {
        const box = document.querySelector('.checkin-draft').getBoundingClientRect()
        return [Math.round(box.width), Math.round(box.height)]
      })
      h.check(
        JSON.stringify(idle) === JSON.stringify(draftSize),
        `the draft's box keeps its size (${idle} → ${draftSize})`
      )
      const points = await h.js(() =>
        [...document.querySelectorAll('.checkin-draft__point')].map((el) => [
          el.textContent,
          el.title
        ])
      )
      h.log(`the draft: ${JSON.stringify(points)}`)
      h.check(!/marmalade/i.test(JSON.stringify(points)), 'bruno’s words are not in her draft')
      const hers = [...ANA_SAYS, 'The release codename today is pelican.']
      const inHers = (title) => {
        const quote = (title.match(/“(.*)”/s) || [])[1] || ''
        const need = quote.toLowerCase().split(/\W+/).filter(Boolean)
        return (
          need.length > 0 &&
          hers.some((line) => {
            const have = new Set(line.toLowerCase().split(/\W+/))
            return need.filter((word) => have.has(word)).length / need.length >= 0.6
          })
        )
      }
      h.check(
        points.every(([, quote]) => inHers(quote)),
        'every point carries words she said'
      )
      const source = h.worker.messages.filter((m) => m.type === 'checkin-source').pop()
      h.check(
        !!source &&
          source.lines.length === 4 &&
          source.lines.every((line) => !/secret/.test(line.text)),
        'the worker handed over her lines only (not bruno’s)'
      )
      await h.shot('draft')
      h.check(
        !h.worker.messages.some(
          (m) =>
            m.type === 'checkins' &&
            m.entries?.some((e) => e.key === me && e.occurrence === next.occurrence)
        ),
        'the draft is not a check-in: nothing was saved'
      )
      h.check(
        (await h.js(() => document.querySelector('#checkin-today').value)) === '',
        'the form is still empty'
      )
      await h.clickSelector('.checkin-draft__use')
      await h.expect(
        () =>
          document.querySelector('#checkin-today').value.length > 0 &&
          document.querySelector('.checkin-form__status')?.textContent === 'Not saved yet',
        'Use this draft fills the form and says it is not saved yet'
      )
      h.check(
        !h.worker.messages.some(
          (m) =>
            m.type === 'checkins' &&
            m.entries?.some((e) => e.key === me && e.occurrence === next.occurrence)
        ),
        'using it saves nothing'
      )
      // closing the dialog does not write a draft either
      await h.key('.modal-dialog.checkin', 'Escape')
      await h.until(() => !document.querySelector('.modal-dialog.checkin'), 'the dialog to close')
      await h.sleep(1500)
      h.check(
        !h.worker.messages.some(
          (m) =>
            m.type === 'checkins' &&
            m.entries?.some((e) => e.key === me && e.occurrence === next.occurrence)
        ),
        'closing the dialog saves nothing of the draft'
      )
      await h.clickSelector('#pane .checkin-call .checkin-btn')
      await h.clickSelector('.checkin-draft__go')
      await h.expect(
        () => document.querySelectorAll('.checkin-draft__point').length > 0,
        'a second draft is written',
        { ms: 600000 }
      )
      await h.clickSelector('.checkin-draft__use')
      await h.clickSelector('.checkin-form__save')
      await h.expect(
        () => /^Saved\./.test(document.querySelector('.checkin-form__status')?.textContent),
        'saved by her click'
      )
      h.signal('a-saved')
      await h.key('.modal-dialog.checkin', 'Escape')
      await h.untilFile('b-saw-draft', 300000)
      await h.leaveCall() // bruno may still be in it: Leave call, not End for everyone

      // ---- On a Friday: the week's dailies
      for (const [i, day] of weekDays(friday).entries()) {
        await send(h, 'set-checkin', {
          roomId,
          meetingId,
          occurrence: day,
          yesterday: i === 0 ? 'Wrote the pricing page' : 'Invite emails',
          today: 'Beta invites',
          blockers: ''
        })
      }
      await h.waitMessage(
        'checkin-set',
        (m) => m.occurrence === weekDays(friday)[3],
        30000,
        'her dailies of the week saved'
      )
      await h.js(
        async (item) => {
          const checkin = await import('./js/views/schedule/checkin.js')
          checkin.openCheckin(item)
        },
        { roomId, meetingId, occurrence: friday, title: TITLE }
      )
      await h.expect(
        () => document.querySelectorAll('.checkin-week__person').length === 2,
        'the week shows what the two of them reported',
        { ms: 60000 }
      )
      const week = await h.js(() => document.querySelector('.checkin-week').textContent)
      h.check(
        /Fixed the sign-up/.test(week) && /Waiting for the API keys/.test(week),
        'their points are the check-ins’, as saved'
      )
      const weekIdle = await h.js(() => {
        const box = document.querySelector('.checkin-week').getBoundingClientRect()
        return [Math.round(box.width), Math.round(box.height)]
      })
      await h.clickSelector('.checkin-week__go')
      await h.expect(
        () => !!document.querySelector('.checkin-week__post'),
        'a summary of the week is written on this computer',
        { ms: 600000 }
      )
      const weekDone = await h.js(() => {
        const box = document.querySelector('.checkin-week').getBoundingClientRect()
        return [Math.round(box.width), Math.round(box.height)]
      })
      h.check(
        JSON.stringify(weekIdle) === JSON.stringify(weekDone),
        `the week's box keeps its size (${weekIdle} → ${weekDone})`
      )
      await h.js(() => document.querySelector('.checkin-week').scrollIntoView({ block: 'center' }))
      await h.shot('week')
      await h.clickSelector('.checkin-week__post')
      h.signal('a-posted')
      await h.key('.modal-dialog.checkin', 'Escape')
      await h.untilFile('b-done', 300000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('b-joined')
      const roomId = await roomIdOf(h, ROOM(h))
      const me = await myKey(h)
      const { meetingId, next, friday } = JSON.parse(await h.untilFile('meeting', 300000))

      // His dailies of the Friday's week (Monday to Thursday)
      const days = weekDays(friday)
      for (const [i, day] of days.entries()) {
        await send(h, 'set-checkin', {
          roomId,
          meetingId,
          occurrence: day,
          yesterday: i === 0 ? 'Fixed the sign-up' : 'Linux build',
          today: 'Tests',
          blockers: i === 1 ? 'Waiting for the API keys' : ''
        })
      }
      await h.sleep(500)

      // He joins the call that is the next occurrence and says things of his own
      await h.untilFile('a-in-call', 600000)
      await h.poll(
        () => {
          const calls = h.worker.messages.filter((m) => m.type === 'call' && m.roomId === roomId)
          return calls.length > 0 && calls[calls.length - 1].people.length > 0
        },
        'ana in her call',
        120000
      )
      await send(h, 'join-call', { roomId, meeting: { meetingId, occurrence: next } })
      const live = await liveCallId(h, roomId, null)
      await send(h, 'add-segment', {
        roomId,
        callId: live,
        startMs: 30000,
        endMs: 36000,
        text: BRUNO_SAYS[0],
        lang: 'en'
      })
      h.signal('b-said')

      await h.untilFile('a-saved', 600000)
      await h.waitMessage(
        'checkins',
        (m) =>
          m.roomId === roomId &&
          m.entries?.some(
            (e) => e.occurrence === next && e.key !== me && /invite/i.test(e.yesterday + e.today)
          ),
        120000,
        'her check-in, saved from the draft'
      )
      h.check(true, 'her check-in is in the room once she saved it')
      h.signal('b-saw-draft')
      await send(h, 'leave-call', { roomId })

      await h.untilFile('a-posted', 600000)
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane-chat .bubble__text')].some((el) =>
            /^Written by the AI .*The week in dailies/s.test(el.textContent)
          ),
        'ana’s posted summary of the week is in the room, as her message, the AI’s mark first',
        { ms: 120000 }
      )
      h.signal('b-done')
    }
  }
}

function send(h, type, payload) {
  return h.js(
    (message) => window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify(message)),
    {
      type,
      ...payload
    }
  )
}

async function myKey(h) {
  const message = await h.waitMessage('identity', (m) => m.state === 'ready' && m.me?.key)
  return message.me.key
}

async function roomIdOf(h, name) {
  const message = await h.waitMessage('rooms', (m) => m.rooms.some((r) => r.name === name), 60000)
  return message.rooms.find((r) => r.name === name).id
}

// The id of the call this device is in, other than `not`
function liveCallId(h, roomId, not) {
  return h.poll(
    () => {
      const found = h.worker.messages.filter(
        (m) => m.type === 'call' && m.roomId === roomId && m.callId && m.people?.some((p) => p.me)
      )
      const last = found[found.length - 1]
      return last && last.callId !== not ? last.callId : false
    },
    'the call you are in',
    120000
  )
}

const pad = (n) => String(n).padStart(2, '0')

// The UTC date `days` from `date`, 'YYYY-MM-DD'
function daysFrom(date, days) {
  const at = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days))
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`
}

// The Friday before a date (always a week earlier or less, at least a day before it)
function lastFriday(occurrence) {
  let day = daysFrom(new Date(occurrence + 'T12:00:00Z'), -2)
  while (new Date(day + 'T12:00:00Z').getUTCDay() !== 5) {
    day = daysFrom(new Date(day + 'T12:00:00Z'), -1)
  }
  return day
}

// Monday to Thursday of the week a Friday is in
function weekDays(friday) {
  return [4, 3, 2, 1].map((back) => daysFrom(new Date(friday + 'T12:00:00Z'), -back))
}
