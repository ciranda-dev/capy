const kit = require('../lib/kit')

const ROOM = (h) => `Missed ${h.tag}`
const DECISION = 'Ship the beta on Friday'
const TASK = 'Write the release notes'
const QUESTION = 'Who owns the migration budget?'
const SAID = [
  [10000, 'Okay, are we shipping the beta this week?'],
  [18000, 'Yes, we ship the beta on Friday, no more changes after today.'],
  [26000, 'Bruno writes the release notes by Thursday.'],
  [34000, 'One more thing before we go: who owns the migration budget?']
]
const MINUTES = {
  title: 'Beta review',
  summary: 'The team agreed to ship the beta on Friday with no more changes.',
  topics: [{ title: 'Beta', summary: 'It ships on Friday.' }],
  decisions: [DECISION],
  actionItems: [{ owner: 'Bruno', task: TASK, due: 'Thursday' }],
  openQuestions: [QUESTION],
  nextSteps: []
}

module.exports = {
  order: 62,
  plan: [['a', 'b'], ['b-again']],
  timeout: 1800000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      const bruno = await h.untilFile('b-key', 300000)
      await h.js(async () => {
        const settings = await import('./js/settings.js')
        settings.set('transcribe', false)
        settings.set('autoMinutes', false)
      })
      await send(h, 'join-call', { roomId })
      const callId = await liveCallId(h, roomId)
      for (const [startMs, text] of SAID) {
        await send(h, 'add-segment', {
          roomId,
          callId,
          startMs,
          endMs: startMs + 3000,
          text,
          lang: 'en'
        })
      }
      await send(h, 'mark-decision', { roomId, text: DECISION, momentMs: 18000 })
      await send(h, 'set-task', {
        roomId,
        task: { title: TASK, owner: bruno, due: 'Thursday', callId }
      })
      await h.sleep(1500)
      await send(h, 'leave-call', { roomId })
      await send(h, 'set-minutes', { roomId, callId, minutes: MINUTES, model: 'e2e' })

      await h.expect(
        () => !!document.querySelector('#pane-chat .recap-card__box'),
        'the recap of her call',
        { ms: 300000 }
      )
      h.check(
        await h.js(() => !document.querySelector('#pane-chat .recap-missed')),
        'no “What you missed” for who ran the call'
      )
      await h.untilFile('b-summary', 900000)
      await h.click('Draft a follow-up', { within: '#pane-chat .recap-card' })
      const draft = await h.expect(
        () => {
          const field = document.querySelector('.modal-dialog.follow-up .follow-up__text')
          return field && !field.readOnly && field.value.length > 40 ? field.value : null
        },
        'a follow-up is drafted on this computer',
        { ms: 600000 }
      )
      h.log(`the draft: ${JSON.stringify(draft)}`)
      h.check(/friday/i.test(draft), 'the draft has the decision')
      h.check(/release notes/i.test(draft), 'and the task')
      await h.shot('follow-up')
      await h.click('Send to the room', { within: '.modal-dialog.follow-up' })
      await h.until(() => !document.querySelector('.modal-dialog.follow-up'), 'the draft to close')
      h.signal('a-sent', draft)
      await h.untilFile('b-got', 300000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      const me = await h.waitMessage('identity', (m) => m.state === 'ready' && m.me?.key)
      h.signal('b-key', me.me.key)
      const summary = await h.expect(
        () => {
          const text = document.querySelector('#pane-chat .recap-missed__text:not(.is-muted)')
          return text && text.textContent.length > 20 ? text.textContent : null
        },
        '“What you missed” is written on this computer',
        { ms: 900000 }
      )
      h.log(`what you missed: "${summary}"`)
      h.check(/friday/i.test(summary), 'it says what was decided')
      const questions = await h.js(() =>
        [...document.querySelectorAll('#pane-chat .recap-missed .recap-card__row--go')].map(
          (row) => row.textContent
        )
      )
      h.check(
        questions.length === 1 && questions[0].includes('migration budget'),
        `the open question, at its moment (${JSON.stringify(questions)})`
      )
      const heard = h.worker.messages
        .filter((m) => m.type === 'moments' && m.ask?.startsWith('missed:'))
        .at(-1)
      h.check(
        heard?.moments?.openQuestions?.[0]?.startMs === 34000,
        'the question is placed where it was asked'
      )
      await h.js(() =>
        document.querySelector('#pane-chat .recap-card').scrollIntoView({ block: 'center' })
      )
      await h.shot('missed')
      h.signal('b-summary', summary)
      await h.clickSelector('#pane-chat .recap-missed .recap-card__row--go')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane === 'notes',
        'the question opens the call’s notes'
      )
      await h.openRoom(ROOM(h))
      await h.untilFile('a-sent', 900000)
      const opening = (await h.untilFile('a-sent')).split('\n')[0]
      await h.expect(
        (line) =>
          [...document.querySelectorAll('#pane-chat .bubble__text')].some((el) =>
            el.textContent.includes(line)
          ),
        'ana’s follow-up is in the room',
        { args: [opening], ms: 120000 }
      )
      h.signal('b-got')
    },

    async 'b-again'(h) {
      await h.booted()
      await h.openRoom(ROOM(h))
      const kept = await h.expect(
        () => document.querySelector('#pane-chat .recap-missed__text')?.textContent || null,
        'the recap after a restart'
      )
      h.check(kept === (await h.untilFile('b-summary')), 'the summary kept on this computer')
      let wrote = false
      for (let i = 0; i < 20; i++) {
        wrote ||= await h.js(async () => (await import('./js/ai.js')).busy().llm)
        await h.sleep(500)
      }
      h.check(!wrote, 'not written again')
      const roomId = await kit.roomIdOf(h, ROOM(h))
      const me = (await h.waitMessage('identity', (m) => m.state === 'ready' && m.me?.key)).me.key
      await send(h, 'leave-room', { roomId })
      await h.waitMessage('room-left', (m) => m.roomId === roomId, 60000)
      const left = await h.js(
        (key) => JSON.parse(localStorage.getItem('capy:missed:' + key) || '{}'),
        me
      )
      h.check(
        !Object.values(left).some((entry) => entry.roomId === roomId),
        'leaving the room takes its summary off this computer'
      )
    }
  }
}

function send(h, type, payload) {
  return h.js(
    (message) => window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify(message)),
    { type, ...payload }
  )
}

function liveCallId(h, roomId) {
  return h.poll(
    () => {
      const found = h.worker.messages.filter(
        (m) => m.type === 'call' && m.roomId === roomId && m.callId && m.people?.some((p) => p.me)
      )
      return found.at(-1)?.callId || false
    },
    'the call you are in',
    120000
  )
}
