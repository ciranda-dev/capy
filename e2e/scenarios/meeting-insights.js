// Insights that make sense: ana and bruno are in a call, each one's voice detector writes when they
// were heard as a signed record in the room (no transcript is on: no model is needed), and both
// apps work the same numbers out of those records. In the call both see a talk share for both
// people, adding up to 100%; after it, the room's Meetings panel lists the call as a meeting of its
// own with both voices, and the call's notes (Insights) show the very same talk times and shares in
// the two apps, for the one who talked less as much as for the other: nobody is at 0% for keeping a
// transcript off.
const ROOM = (h) => `Meeting ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 41,
  plan: [['a', 'b']],
  timeout: 420000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        "bruno's tile is in the call",
        { args: [BRUNO(h)], ms: 60000 }
      )
      await liveShares(h)
      h.signal('a-live')
      await h.untilFile('b-live')
      await h.leaveCall()
      h.signal('a-left')
      await h.untilFile('b-left')
      await afterTheCall(h, 'a', 'b')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      await liveShares(h)
      h.signal('b-live')
      await h.untilFile('a-live')
      await h.untilFile('a-left')
      await h.leaveCall()
      h.signal('b-left')
      await afterTheCall(h, 'b', 'a')
    }
  }
}

// Both people have a talk share beside the call, adding up to 100%
async function liveShares(h) {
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
    'a talk share for both people, from the room',
    150000
  )
  const sum = shares.reduce((total, row) => total + row.pct, 0)
  h.check(
    sum >= 99 && sum <= 101,
    `both have a talk share, adding up to 100% (${shares.map((r) => r.name + ' ' + r.pct + '%').join(', ')})`
  )
}

// The room's Meetings panel, then the call's notes: the same numbers on both apps
async function afterTheCall(h, me, other) {
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back in the room')
  await h.header('Meetings')
  const meeting = await h.until(
    () => {
      const row = document.querySelector('#pane-chat .insights .ins-meeting')
      const who = row?.querySelector('.ins-meeting__who')?.textContent || ''
      const shares = [...who.matchAll(/(\d+)%/g)].map((match) => Number(match[1]))
      return shares.length === 2 ? { who, shares, facts: row.textContent } : null
    },
    "the Meetings panel to list the call with both people's voices",
    90000
  )
  h.check(
    meeting.shares.reduce((a, b) => a + b, 0) >= 99,
    `the Meetings panel lists the call as a meeting of its own (${meeting.who})`
  )
  await h.clickSelector('#pane-chat .insights button[aria-label="Close meetings"]')

  await h.clickSelector('#pane-chat li.call-card button.call-card__open', { timeout: 60000 })
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
  await h.click('Insights', { within: '#pane-notes .notes__tabs' })

  // Each app writes what its notes say; they agree once the other's records arrived
  const read = () =>
    h.js(() =>
      [...document.querySelectorAll('#pane-notes .notes-person')]
        .map((card) => {
          const facts = [...card.querySelectorAll('.notes-facts dt')].reduce((all, dt) => {
            all[dt.textContent.trim()] = dt.nextElementSibling?.textContent.trim()
            return all
          }, {})
          return {
            name: card.querySelector('.notes-person__name').textContent.replace(/ \(you\)$/, ''),
            share: card.querySelector('.notes-person__share').textContent.trim(),
            talked: facts.Talked
          }
        })
        .sort((a, b) => (a.name < b.name ? -1 : 1))
    )
  const started = Date.now()
  let mine
  let theirs
  while (Date.now() - started < 120000) {
    mine = await read()
    h.signal(`${me}-notes`, mine)
    try {
      theirs = JSON.parse(await h.untilFile(`${other}-notes`, 30000))
    } catch {
      continue
    }
    if (
      mine.length === 2 &&
      mine.every((person) => person.share !== '0%' && person.talked !== '0:00') &&
      JSON.stringify(mine) === JSON.stringify(theirs)
    ) {
      break
    }
    await h.sleep(1000)
  }
  h.check(
    mine.length === 2 && JSON.stringify(mine) === JSON.stringify(theirs),
    `both apps' notes say the same: ${mine.map((p) => `${p.name} ${p.share} (${p.talked})`).join(', ')}`
  )
  h.check(
    mine.every((person) => person.share !== '0%'),
    'nobody is at 0%, with no transcript on'
  )
  h.signal(`${me}-done`)
  await h.untilFile(`${other}-done`)
}
