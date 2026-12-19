const flows = require('../lib/flows')
const fs = require('fs')
const os = require('os')
const path = require('path')

const ROOM = (h) => `Real ${h.tag}`
const SAYS = [
  [10000, "Okay, let's plan the release. Are we shipping the beta this week?"],
  [18000, 'Yes. We agreed the beta goes out on Friday, with no new features after today.'],
  [26000, 'I will write the installer by Monday.'],
  [34000, "Let's leave the budget for later and look at the demo."],
  [42000, 'One more thing before we go: who owns the migration budget?']
]

module.exports = {
  order: 44,
  plan: [['a']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      const cached = fs.existsSync(path.join(os.homedir(), '.qvac', 'models'))
        ? fs.readdirSync(path.join(os.homedir(), '.qvac', 'models'))
        : []
      h.check(
        cached.some((name) => /Qwen3-1\.7B-Q4_0/.test(name)),
        'the small model is on this computer'
      )
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      const roomId = h.worker.messages
        .filter((m) => m.type === 'rooms')
        .at(-1)
        .rooms.find((r) => r.name === ROOM(h)).id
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
      await h.startCall()
      await h.clickSelector('#pane-call .call-ins__tabs [data-panel-tab="agenda"]')
      await h.clickSelector('#pane-call .agenda-now__start')
      const call = h.worker.messages.filter((m) => m.type === 'call' && m.callId).at(-1)
      await h.js(
        async (room, callId, script) => {
          const bus = await import('./js/bus.js')
          for (const [startMs, text] of script) {
            bus.send('add-segment', {
              roomId: room,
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
        SAYS
      )
      await h.clickSelector('#pane-call .call-ins__tabs [data-panel-tab="transcript"]')
      await h.clickSelector('#pane-call .follow-mode__btn[data-view="transcript"]')
      await h.expect(
        () => document.querySelectorAll('#pane-call ol.call-live li.call-live__line').length >= 5,
        'the call’s transcript has the five lines'
      )
      await h.clickSelector('#pane-call .follow-mode__btn[data-view="found"]')
      await h.clickSelector('#pane-call .found__look')
      const cards = await h.expect(
        () => {
          const found = [...document.querySelectorAll('#pane-call .found-card')].map((card) => ({
            kind: card.dataset.found,
            title: card.querySelector('.found-card__title')?.textContent.trim(),
            said: card.querySelector('.found-card__said')?.textContent.trim()
          }))
          return found.some((card) => card.kind === 'decision') ? found : null
        },
        'a decision found by the real model',
        { ms: 180000, every: 1000 }
      )
      h.log('real cards: ' + JSON.stringify(cards))
      h.check(
        cards.some((card) => card.kind === 'decision' && /Friday/i.test(card.said)),
        'the decision card quotes the line about Friday'
      )
      const empty = await flows.ask(h, 'get-decisions', { roomId }, 'decisions')
      h.check(
        empty.groups.length === 0,
        'and nothing is in the room’s Decisions: it waits for a click'
      )
      await h.shot('real-found')
      await h.clickSelector('#pane-call .call-ins__tabs [data-panel-tab="agenda"]')
      await h.sleep(4000)
      const hint = await h.js(() =>
        document.querySelector('#pane-call .agenda-smart')?.textContent.trim()
      )
      h.log('real agenda strip: ' + hint)

      await h.leaveCall()
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane-chat .call-card__chip')].some((el) =>
            /Minutes ready/.test(el.textContent)
          ),
        'the call card says Minutes ready',
        300000
      )
      await h.clickSelector('#pane-chat .call-card__open')
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane-notes .found-card--question')].some((card) =>
            /budget/i.test(card.textContent)
          ),
        'the notes list the budget question nobody answered',
        { ms: 240000, every: 1000 }
      )
      await h.js(() => document.querySelector('#pane-notes .found-notes')?.scrollIntoView())
      await h.shot('real-notes')
    }
  }
}
