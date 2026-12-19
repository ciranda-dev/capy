const ROOM = (h) => `After ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

const DECISION = 'Ship the beta on Friday'
const TASK = 'Write the installer'
const QUESTION = 'Who owns the migration budget?'
const TALK = {
  a: [
    [10000, 'Okay, so are we shipping the beta this week?'],
    [28000, QUESTION]
  ],
  b: [
    [16000, 'Yes, we ship the beta on Friday, no more changes.'],
    [22000, "I'll write the installer by Monday."],
    [34000, 'No idea, we need to check.']
  ]
}

module.exports = {
  order: 44,
  plan: [['a', 'b']],
  timeout: 420000,
  fakeQvac: true,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await quietInCall(h)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in')
      await talk(h, 'a')
      h.signal('a-talked')
      await h.untilFile('b-talked')
      await hangUpTogether(h, 'a', 'b')
      await notesWaiting(h)
      h.signal('a-done')
      await h.untilFile('b-done')
    },
    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await quietInCall(h)
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in')
      await h.untilFile('a-talked')
      await talk(h, 'b')
      h.signal('b-talked')
      await hangUpTogether(h, 'b', 'a')
      await notesWaiting(h)
      h.signal('b-done')
      await h.untilFile('a-done')
    }
  }
}

async function quietInCall(h) {
  await h.js(() =>
    localStorage.setItem('capy:found-timing', JSON.stringify({ minLines: 1000, followLines: 1000 }))
  )
}

async function hangUpTogether(h, me, other) {
  h.signal(me + '-ready')
  await h.untilFile(other + '-ready')
  await h.leaveCall()
}

async function notesWaiting(h) {
  await h.expect(
    () =>
      [...document.querySelectorAll('#pane-chat .call-card__chip')].some((el) =>
        /Minutes ready/.test(el.textContent)
      ),
    'the call’s card says the minutes are ready, with no click',
    { ms: 120000 }
  )
  await h.poll(
    () => h.js(() => !document.querySelector('#pane-chat .call-card__chip.is-writing')),
    'this computer finished preparing the notes',
    120000
  )
  const recap = await h.expect(
    () => {
      const box = document.querySelector('#pane-chat .recap-card__box')
      const line = box?.querySelector('.recap-card__suggest')
      if (!box || !line) return null
      return {
        tiles: box.querySelectorAll('.recap-card__tile').length,
        none: box.querySelector('.recap-card__none')?.textContent || '',
        line: line.textContent,
        text: box.textContent
      }
    },
    'the recap says what waits from the call',
    { ms: 60000 }
  )
  h.check(recap.tiles === 0, `no tiles of zeros (${recap.tiles})`)
  h.check(recap.none === 'Nothing was marked in this call', `one plain line: “${recap.none}”`)
  h.check(
    /AI on this computer/.test(recap.line) &&
      /\d+ suggestions from the call are waiting/.test(recap.line),
    `the suggestions, as this computer's: “${recap.line}”`
  )
  h.check(/Schedule the next one/.test(recap.text) && /Open notes/.test(recap.text), 'its actions')
  const one = await h.js(() => ({
    calls: document.querySelectorAll('#pane-chat li.call-card').length,
    lined: !!document.querySelector('#pane-chat li.call-card.recap-card .call-card__chip')
  }))
  h.check(one.calls === 1 && one.lined, `one card for the call (${one.calls})`)
  await h.shot('recap-nothing-marked')
  await h.click('Review', { within: '#pane-chat .recap-card' })
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
  const foot = await h.expect(
    () => document.querySelector('#pane-notes .notes-minutes__foot')?.textContent || null,
    'the minutes are there'
  )
  h.check(/^An AI wrote this and can make mistakes\./.test(foot), `with the AI notice: “${foot}”`)
  const source = await h.js(
    () => document.querySelector('#pane-notes .notes-source')?.textContent || null
  )
  h.check(
    !source || /written on your computer|The room’s minutes$/.test(source),
    `they are this person’s own, or the room’s in the same words: “${source || 'no row: only yours'}”`
  )
  const steps = await h.expect(
    () => {
      const rows = [...document.querySelectorAll('#pane-notes .notes-steps .notes-step')]
      if (rows.length !== 4 || rows.some((row) => !row.classList.contains('is-done'))) return null
      return rows.map(
        (row) => row.dataset.row + ': ' + row.querySelector('.notes-step__status')?.textContent
      )
    },
    'the notes say what this computer prepared, every row done',
    { ms: 60000 }
  )
  h.check(steps[0].startsWith('minutes:'), `the rows: ${steps.join(' | ')}`)
  const cards = await h.expect(() => {
    const list = [...document.querySelectorAll('#pane-notes .found-card')].map((card) => ({
      kind: card.dataset.found,
      title: card.querySelector('.found-card__title')?.textContent.trim() || '',
      add: !!card.querySelector('button')
    }))
    return list.length >= 3 ? list : null
  }, 'the suggestions are waiting in the notes')
  const titles = cards.map((card) => card.title).join(' | ')
  h.check(titles.includes(DECISION), `the decision waits: ${titles}`)
  h.check(titles.includes(TASK), 'the task waits')
  h.check(titles.includes(QUESTION), 'the question nobody answered waits')
  h.check(!/Lisbon|backend/.test(titles), 'none of what the model made up')
  h.check(
    cards.every((card) => card.add),
    'each with its one-click button: nothing was added by itself'
  )
  const badge = await h.js(
    () => document.querySelector('#pane-notes .notes__tab.is-on .notes__tab-count')?.textContent
  )
  h.check(Number(badge) >= 3, `the Minutes tab counts what waits: ${badge}`)
  await h.shot('notes-waiting')
  await h.js(() =>
    [...document.querySelectorAll('#pane-notes .notes__tab')]
      .find((tab) => /Transcript/.test(tab.textContent))
      .click()
  )
  const chapter = await h.expect(
    () => document.querySelector('#pane-notes .notes-chapters__name')?.textContent || null,
    'the transcript has its chapters'
  )
  h.check(chapter === 'Shipping the beta', `a chapter: “${chapter}”`)
}

async function talk(h, who) {
  const call = h.worker.messages.filter((m) => m.type === 'call' && m.callId).at(-1)
  await h.js(
    async (roomId, callId, script) => {
      const bus = await import('./js/bus.js')
      for (const [startMs, text] of script) {
        bus.send('add-segment', {
          roomId,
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
    TALK[who]
  )
}
