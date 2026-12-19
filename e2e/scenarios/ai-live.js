// The AI that follows a call (11.11 Catch me up, 11.12 So far, 11.24 Chapters), with the real
// models on this computer (Whisper and Qwen3 1.7B from ~/.qvac/models). Ana starts a call and
// talks; once it is a few minutes old and she has said enough, Bruno joins late. His app puts a
// "Catch me up" card over the stage, written on his computer: a summary and the decisions and
// open questions, under a mark that says it is an AI's and with the model's name, nothing like a
// line somebody said; it moves nothing (the stage keeps its place) and a click dismisses it.
// The Transcript tab then has a "So far" next to the transcript: the topics, decisions and open
// questions up to now, written again when asked. When they have left, Bruno opens the call's
// notes: his computer writes the transcript's chapters by itself after the minutes (no click),
// each stretch gets a title, a click on one jumps to its heading in the transcript, and they are there again when the notes are reopened (kept on
// his device only).
const ROOM = (h) => `Follow ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 42,
  plan: [['a', 'b'], ['b-again']],
  timeout: 1200000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      await h.clickSelector('.call-ins__tabs [data-panel-tab="transcript"]')

      // The call is a few minutes old, with enough said in it, before Bruno comes
      await h.until(
        () => {
          const time = document.querySelector('#pane-call .call__time')?.textContent || ''
          const [m, s] = time.split(':').map(Number)
          const words = [...document.querySelectorAll('#pane-call .call-live__text')]
            .map((el) => el.textContent.trim().split(/\s+/).length)
            .reduce((sum, n) => sum + n, 0)
          return m * 60 + s >= 105 && words >= 75 ? words : null
        },
        'the call to be 105 s old with 75 words in its transcript',
        { ms: 300000 }
      )
      h.signal('late')
      await h.untilFile('b-left')
      await h.leaveCall()
      h.check(true, 'left the call last')
      await h.untilFile('b-done')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('late', 600000)
      await h.openRoom(ROOM(h))
      await h.joinCall()

      // The card appears over the stage and writes the summary on this computer
      await h.until(
        () => {
          const card = document.querySelector('#pane-call .follow:not([hidden]) .follow-card')
          return card ? card.dataset.phase : null
        },
        'the Catch me up card',
        { ms: 120000 }
      )
      const stage = await h.js(() => {
        const r = document.querySelector('#pane-call .call__grid')?.getBoundingClientRect()
        return r ? [r.x, r.y, r.width, r.height].map(Math.round) : null
      })
      const done = await h.until(
        () => {
          const card = document.querySelector('#pane-call .follow:not([hidden]) .follow-card')
          if (!card || card.dataset.phase === 'writing') return null
          return {
            phase: card.dataset.phase,
            title: card.querySelector('.follow-card__title')?.textContent.trim(),
            meta: card.querySelector('.follow-card__meta')?.textContent.trim(),
            text: card.querySelector('.follow-card__text')?.textContent.trim() || '',
            lists: [...card.querySelectorAll('.follow-list__title')].map((el) =>
              el.textContent.trim()
            ),
            foot: card.querySelector('.follow-card__foot')?.textContent.trim() || '',
            persons: card.querySelectorAll('.avatar, .call-live__line').length
          }
        },
        'the catch-up to be written',
        { ms: 300000 }
      )
      await h.shot('catch-me-up')
      h.check(done.phase === 'done', `the catch-up is written: "${done.text.slice(0, 120)}"`)
      h.check(done.title === 'Catch me up', `the card is titled "${done.title}"`)
      h.check(/\d+ min missed/.test(done.meta), `it says how much was missed: ${done.meta}`)
      h.check(done.text.length > 20, 'with a summary')
      h.check(
        done.lists.join() === 'Decided,Still open',
        `with the decisions and what is open: ${done.lists.join(', ')}`
      )
      h.check(
        /^An AI wrote this and can make mistakes\./.test(done.foot),
        `and says an AI wrote it: "${done.foot}"`
      )
      h.check(done.persons === 0, 'no avatar or transcript line: it is not something somebody said')
      const after = await h.js(() => {
        const r = document.querySelector('#pane-call .call__grid')?.getBoundingClientRect()
        return r ? [r.x, r.y, r.width, r.height].map(Math.round) : null
      })
      h.check(
        JSON.stringify(stage) === JSON.stringify(after),
        `the stage did not move when the card came: ${after}`
      )
      await h.clickSelector('#pane-call .follow-card__close')
      await h.expect(
        () => document.querySelector('#pane-call .follow')?.hidden === true,
        'Dismiss closes the card'
      )

      // So far, next to the transcript
      await h.clickSelector('.call-ins__tabs [data-panel-tab="transcript"]')
      const switchTexts = await h.js(() =>
        [...document.querySelectorAll('#pane-call .follow-mode__btn')].map((b) =>
          b.textContent.trim()
        )
      )
      h.check(
        switchTexts.join() === 'Transcript,So far,Found',
        `the tab offers ${switchTexts.join(', ')} (Found is 11.13's)`
      )
      await h.clickSelector('#pane-call .follow-mode__btn[data-view="sofar"]')
      const sofar = await h.until(
        () => {
          const body = document.querySelector('#pane-call .follow-sofar')
          if (!body) return null
          const topics = [...body.querySelectorAll('.follow-topic__title')].map((el) =>
            el.textContent.trim()
          )
          if (topics.length === 0) return null
          return {
            topics,
            sections: [...body.querySelectorAll('.follow-list__title')].map((el) =>
              el.textContent.trim()
            ),
            when: body.querySelector('.follow-sofar__when')?.textContent.trim(),
            badge: body.querySelector('.follow-ai')?.textContent.trim(),
            note: body.querySelector('.follow-sofar__note')?.textContent.trim() || '',
            lines: body.querySelectorAll('.call-live__line, .avatar').length
          }
        },
        'the "so far" to be written',
        { ms: 300000 }
      )
      await h.shot('so-far')
      h.check(true, `so far: ${sofar.topics.join(' | ').slice(0, 160)}`)
      h.check(
        sofar.sections.join() === 'Topics,Decisions,Open questions',
        `with ${sofar.sections.join(', ')}`
      )
      h.check(/^Updated \d/.test(sofar.when), `and when: ${sofar.when}`)
      h.check(sofar.badge === 'AI summary', 'under the AI summary mark')
      h.check(/^An AI wrote this/.test(sofar.note), 'with the AI notice, no model name')
      h.check(sofar.lines === 0, 'and no transcript line or person among it')
      // Back to the transcript
      await h.clickSelector('#pane-call .follow-mode__btn[data-view="transcript"]')
      await h.expect(
        () => document.querySelectorAll('#pane-call .call-live__line').length > 0,
        'the transcript is back'
      )

      await h.leaveCall()
      h.signal('b-left')

      // The notes of the call: chapters
      await h.clickSelector('#pane-chat li.call-card button.call-card__open', { timeout: 120000 })
      await h.until(
        () => document.getElementById('pane')?.dataset.pane === 'notes',
        'the notes to open'
      )
      await h.click('Transcript', { within: '#pane-notes .notes__tabs' })
      await h.until(() => !!document.querySelector('#pane-notes .notes-chapters'), 'the chapters')
      const before = await h.js(() => ({
        items: document.querySelectorAll('#pane-notes .notes-chapters__item').length,
        after: document.querySelector('#pane-notes .notes-chapters__after')?.textContent.trim()
      }))
      h.check(
        before.items > 0 || /chapters .*on this computer/.test(before.after),
        `this computer writes the chapters by itself: ${before.after || before.items + ' written'}`
      )
      const made = await h.until(
        () => {
          const items = [...document.querySelectorAll('#pane-notes .notes-chapters__item')]
          if (items.length === 0) return null
          return {
            items: items.map((item) => item.textContent.trim()),
            headings: document.querySelectorAll('#pane-notes li.notes-chapter').length,
            mark: document.querySelector('#pane-notes .notes-chapters .follow-ai')?.textContent,
            note: document.querySelector('#pane-notes .notes-chapters__note')?.textContent
          }
        },
        'the chapters to be written',
        { ms: 300000 }
      )
      await h.shot('chapters')
      h.check(true, `chapters: ${made.items.join(' | ').slice(0, 200)}`)
      h.check(made.headings === made.items.length, 'each one is a heading among the lines')
      h.check(/AI chapters/.test(made.mark), 'under the AI mark')
      h.check(/^An AI wrote this/.test(made.note), 'and the AI notice, no model name')
      await h.clickSelector('#pane-notes .notes-chapters__item')
      const jumped = await h.until(() => {
        const heading = document.querySelector('#pane-notes li.notes-chapter.is-found')
        if (!heading) return null
        const r = heading.getBoundingClientRect()
        return {
          focused: document.activeElement === heading,
          visible: r.bottom > 0 && r.top < window.innerHeight
        }
      }, 'a click to jump to the chapter')
      h.check(jumped.focused && jumped.visible, 'a click jumps to its heading, in view and focused')

      // Kept on this device: the notes, left and opened again, have them
      await h.clickSelector('#pane-notes .notes__back')
      await h.clickSelector('#pane-chat li.call-card button.call-card__open')
      await h.click('Transcript', { within: '#pane-notes .notes__tabs' })
      await h.expect(
        () => document.querySelectorAll('#pane-notes .notes-chapters__item').length > 0,
        'the chapters are there again when the notes are opened again'
      )
      h.signal('b-done')
    },

    // The app restarted: the chapters were kept on this device, and read without any model
    async 'b-again'(h) {
      await h.booted()
      await h.openRoom(ROOM(h))
      await h.clickSelector('#pane-chat li.call-card button.call-card__open', { timeout: 120000 })
      await h.click('Transcript', { within: '#pane-notes .notes__tabs' })
      const kept = await h.until(
        () => {
          const items = [...document.querySelectorAll('#pane-notes .notes-chapters__item')]
          return items.length ? items.map((item) => item.textContent.trim()) : null
        },
        'the chapters to come back after a restart',
        { ms: 60000 }
      )
      h.check(
        true,
        `after a restart the chapters are there again: ${kept.join(' | ').slice(0, 160)}`
      )
    }
  }
}
