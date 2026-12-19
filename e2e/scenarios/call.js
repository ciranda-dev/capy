// Calls (phase 2, 8.2): ana calls, bruno's app rings and he joins, and ana's ringback stops.
// Each tile turns green while its person talks (ana's and bruno's speech as their
// microphones); the live insights give both a talk share adding up to 100% and count bruno
// cutting in on ana. The header's Messages opens the call's Messages tab; the room in the rail
// shows the room with the call docked, and the dock goes back. The owner's hang-up menu offers
// "Leave call" and "End call for everyone": ana leaves (no ring for the call she just left, and
// "Join call" in her room), joins again, then ends it for everyone.
const ROOM = (h) => `Call ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 20,
  plan: [['a', 'b']],
  timeout: 420000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')

      await h.listenTones()
      const called = Date.now()
      await h.startCall()
      await h.expect(
        () => !!document.querySelector('#pane-call .call__tile.is-me.is-calling'),
        'my tile shows the call ringing'
      )
      await h.poll(
        async () => (await h.tones(called)).some((tone) => tone.hz === 440),
        'the ringback (440 Hz)'
      )
      h.check(true, 'the ringback plays while nobody else is in')
      h.signal('calling')

      // bruno answers: the ringback stops
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        "bruno's tile is in the call",
        { args: [BRUNO(h)], ms: 60000 }
      )
      const answered = Date.now()
      await h.until(
        () => !document.querySelector('#pane-call .call__tile.is-me.is-calling'),
        'my tile to stop ringing'
      )
      await h.sleep(4000) // a ringback round comes every 3 s
      const late = (await h.tones(answered + 1000)).filter(
        (tone) => tone.hz === 440 || tone.hz === 480
      )
      h.check(late.length === 0, 'the ringback stopped once bruno joined')

      await speaking(h, ANA(h), BRUNO(h))
      await insights(h, ANA(h), BRUNO(h))
      await h.untilFile('b-insights')

      // The header's panel button (S3): it closes the panel, and opens it again on the tab it
      // names; the Messages tab is in the panel's row
      const panelOpen = () => h.js(() => !!document.querySelector('#pane-call .call-ins__tabs'))
      if (!(await panelOpen())) await h.clickSelector('#pane-call .call__panel-btn')
      await h.until(() => !!document.querySelector('#pane-call .call-ins__tabs'), 'the panel')
      await h.clickSelector('#pane-call .call__panel-btn')
      await h.until(() => !document.querySelector('#pane-call .call-ins__tabs'), 'the panel shut')
      const named = await h.js(() =>
        document
          .querySelector('#pane-call .call__panel-btn .fit__v:not(.is-off)')
          ?.textContent.trim()
      )
      await h.clickSelector('#pane-call .call__panel-btn')
      await h.expect(
        (want) =>
          document
            .querySelector('#pane-call .call-ins__tabs [aria-selected="true"]')
            ?.textContent.trim() === want ||
          document
            .querySelector('#pane-call .call-ins__tabs [aria-selected="true"]')
            ?.getAttribute('aria-label')
            ?.endsWith(want),
        `the panel button opens the tab it names (${named})`,
        { args: [named] }
      )
      await h.panelTab('messages')
      await h.expect(
        () =>
          document
            .querySelector('.call-ins__tabs [data-panel-tab="messages"]')
            ?.getAttribute('aria-selected') === 'true' &&
          !!document.querySelector('#pane-call section.call-msgs'),
        "the Messages tab shows the call's messages"
      )

      // The room in the rail: the room, with the call docked; the dock goes back
      await h.js((name) => {
        const rail = document.querySelector(
          `.rail__rooms button.rail-room[title="${window.CSS.escape(name)}"]`
        )
        const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
          (el) => el.querySelector('.room-row__name')?.textContent.trim() === name
        )
        ;(rail || row).click()
      }, ROOM(h))
      await h.expect(
        () =>
          document.getElementById('pane')?.dataset.pane === 'chat' &&
          (document.getElementById('call-dock')?.hidden === false ||
            document.getElementById('call-dock-rail')?.hidden === false),
        'the room in the rail shows the room with the call docked'
      )
      await h.js(() => {
        const back = [...document.querySelectorAll('.call-dock__back, .rail-call')].find(
          (el) => el.getClientRects().length > 0
        )
        ;(back || document.querySelector('.call-dock__back')).click()
      })
      await h.expect(
        () => document.getElementById('pane')?.dataset.pane === 'call',
        'the dock goes back to the call'
      )

      // The owner's hang-up menu, while bruno is in the call
      await h.clickSelector('#pane-call .call__leave')
      const items = await h.until(() => {
        const labels = [...document.querySelectorAll('.menu [role=menuitem]')].map((el) =>
          el.textContent.trim()
        )
        return labels.length ? labels : null
      }, 'the hang-up menu')
      h.check(
        items.includes('Leave call') && items.includes('End call for everyone'),
        `the owner's hang-up menu offers Leave call and End call for everyone (${items.join(', ')})`
      )
      await h.click('Leave call', { within: '.menu' })
      await h.until(
        () => document.getElementById('pane')?.dataset.pane === 'chat',
        'back in the room'
      )
      const left = Date.now()
      await h.expect(() => {
        const join = document.querySelector('#pane-chat .chat-header button.join-call')
        return join && !join.hidden && /Join call/.test(join.textContent)
      }, 'after leaving, the room shows Join call (bruno is still in it)')
      h.signal('a-left')
      await h.sleep(5000)
      const rang = await h.js(() => document.querySelector('.ring')?.hidden === false)
      const ringtone = (await h.tones(left)).filter((tone) => tone.hz > 600 && tone.hz < 1400)
      h.check(!rang && ringtone.length === 0, 'no ring for the call I just left')

      // Back in, then the call ends for everyone
      await h.joinCall()
      h.check(true, 'joined the call again from the room')
      await h.untilFile('b-sees-a-back')
      await h.leaveCall('End call for everyone')
      h.check(true, 'ended the call for everyone')
      await h.untilFile('b-done')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      await h.listenTones()
      h.signal('joined-room')

      await h.untilFile('calling')
      await h.expect(
        (name) => {
          const ring = document.querySelector('.ring')
          return (
            ring && !ring.hidden && ring.querySelector('#ring-title')?.textContent.includes(name)
          )
        },
        'my app rings: Ana is in a call',
        { args: [ANA(h)], ms: 60000 }
      )
      await h.poll(
        async () => (await h.tones()).some((tone) => tone.hz > 600),
        'the ringtone',
        10000
      )
      h.check(true, 'the ringtone plays')
      await h.answerRing()
      h.check(true, 'joined from the ring')

      await speaking(h, BRUNO(h), ANA(h))
      await insights(h, BRUNO(h), ANA(h))
      h.signal('b-insights')

      // ana leaves: bruno stays, alone
      await h.untilFile('a-left')
      await h.expect(
        (name) =>
          ![...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        "ana's tile leaves my call",
        { args: [ANA(h)] }
      )
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        'ana is back in the call',
        { args: [ANA(h)], ms: 60000 }
      )
      h.signal('b-sees-a-back')

      await h.expect(
        (name) =>
          document.getElementById('pane')?.dataset.pane !== 'call' &&
          [...document.querySelectorAll('#toasts .toast')].some((el) =>
            el.textContent.includes(`${name} ended the call for everyone`)
          ),
        'ana ended the call for everyone: I am out, and told so',
        { args: [ANA(h)], ms: 30000 }
      )
      const ended = Date.now()
      await h.expect(() => {
        const join = document.querySelector('#pane-chat .chat-header button.join-call')
        return !join || join.hidden || join.getClientRects().length === 0
      }, 'the room has no call to join')
      await h.sleep(4000)
      const rang = await h.js(() => document.querySelector('.ring')?.hidden === false)
      const ringtone = (await h.tones(ended)).filter((tone) => tone.hz > 600 && tone.hz < 1400)
      h.check(!rang && ringtone.length === 0, 'no ring for the call that just ended')
      h.signal('b-done')
    }
  }
}

// Both tiles turn green, each while its person's own voice detector hears them
async function speaking(h, me, other) {
  await h.poll(async () => (await h.tile(me))?.speaking, `my tile to turn green (${me})`, 60000)
  h.check(true, 'my tile turns green while I talk')
  await h.poll(
    async () => (await h.tile(other))?.speaking,
    `the other tile to turn green (${other})`,
    60000
  )
  h.check(true, `${other.split(' ')[0]}'s tile turns green while they talk`)
}

// Live insights: both have a talk share, adding up to 100%; bruno cut in on ana
async function insights(h, me, other) {
  const shares = await h.until(
    () => {
      const rows = [...document.querySelectorAll('.call-ins__section')][0]?.querySelectorAll(
        '.call-ins__row'
      )
      if (!rows || rows.length < 2) return null
      const list = [...rows].map((row) => ({
        name: row.querySelector('.call-ins__name')?.textContent.trim(),
        pct: parseInt(row.querySelector('.call-ins__pct')?.textContent, 10)
      }))
      return list.every((row) => row.pct > 0) ? list : null
    },
    'a talk share for both',
    60000
  )
  const sum = shares.reduce((total, row) => total + row.pct, 0)
  h.check(
    sum >= 99 && sum <= 101,
    `talk share adds up to 100% (${shares.map((row) => row.name + ' ' + row.pct + '%').join(', ')})`
  )
  await h.expect(
    (name) => {
      const section = [...document.querySelectorAll('.call-ins__section')].find(
        (el) => el.querySelector('.call-ins__label')?.textContent.trim() === 'Overlaps'
      )
      const row = [...(section?.querySelectorAll('.call-ins__row') || [])].find((el) =>
        el.querySelector('.call-ins__name')?.textContent.trim().startsWith(name)
      )
      const cutIn = [...(row?.querySelectorAll('.call-ins__count') || [])].find((el) =>
        /started over someone/.test(el.textContent)
      )
      return cutIn && parseInt(cutIn.textContent, 10) >= 1
    },
    'bruno counts as cutting in on ana',
    { args: [me.startsWith('Bruno') ? me : other], ms: 150000 }
  )
}
