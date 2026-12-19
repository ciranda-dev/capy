// Breakout rooms, three apps: ana, bruno and cris are in a call. Ana splits it into two groups from
// the Agenda tab (nobody hosts it): all three devices show the same groups, each the group it is in
// and the time left in the call's header, its own group on the stage with a badge on every tile,
// and audio goes only within a group (each window counts the frames that reach it, per person).
// Whoever is alone moves to the other group, and then all three hear each other. Cris sends a line
// to every group and everyone sees it; bruno ends the break for everyone. Then a break of one
// minute ends by itself on every device, the card keeping its size throughout. Ana finds the
// breakout rooms from the call's More, which opens their card in the Agenda tab.
const kit = require('../lib/kit')

const ROOM = (h) => `Breakouts ${h.tag}`
const NAMES = { a: 'Ana', b: 'Bruno', c: 'Cris' }
const LINE = 'Two minutes left, wrap it up'

module.exports = {
  order: 126,
  plan: [['a', 'b', 'c']],
  timeout: 480000,
  speech: { a: 'ana', b: 'bruno', c: 'ana' },
  roles: {
    a: (h) => person(h, 'a'),
    b: (h) => person(h, 'b'),
    c: (h) => person(h, 'c')
  }
}

async function person(h, me) {
  const call = require('../lib/calls')(h)
  const name = `${NAMES[me]} ${h.tag}`
  await h.signUp(name, { look: { a: 0, b: 1, c: 3 }[me] })
  if (me === 'a') {
    await h.createRoom(ROOM(h))
    await h.shareInvite(ROOM(h))
    const id = await kit.roomIdOf(h, ROOM(h))
    await h.waitMessage(
      'members',
      (m) => m.roomId === id && m.members.length === 3,
      240000,
      'bruno and cris in the room'
    )
    await h.untilFile('joined-b', 240000)
    await h.untilFile('joined-c', 240000)
    await h.startCall()
    h.signal('calling')
  } else {
    await h.joinRoom(await h.untilFile('invite'), ROOM(h))
    h.signal('joined-' + me)
    await h.untilFile('calling', 240000)
    await h.answerRing()
  }
  const roomId = await kit.roomIdOf(h, ROOM(h))
  await call.untilTiles(3, 'all three on the stage', 120000)
  h.signal('in-' + me)
  for (const other of ['a', 'b', 'c']) await h.untilFile('in-' + other, 120000)
  await countAudio(h)
  if (me === 'a') {
    // 14: from the bar's More, the card opens in the Agenda tab, in view
    await h.clickSelector('#pane-call .call__overflow')
    await h.clickSelector('.menu .call-more__breakout')
    await h.expect(
      () =>
        document.querySelector('.call-ins__tabs .is-on')?.dataset.panelTab === 'agenda' &&
        document.querySelector('#pane-call .agenda-fold--breakout')?.classList.contains('is-open'),
      'More → Breakout rooms opens their card in the Agenda tab'
    )
  } else {
    await call.tab('agenda')
    await h.openFold('breakout')
  }
  await h.expect(
    () =>
      document.querySelector('.breakout.is-idle') &&
      /3 groups|2 groups of 1 to 2/.test(document.querySelector('.breakout__preview').textContent),
    'the Agenda tab has the breakout card, waiting, with a preview of the split'
  )
  const idleBox = await box(h, '.breakout')

  // Ana splits the call: two groups, two minutes
  if (me === 'a') {
    h.win.show()
    h.win.focus()
    await h.sleep(300)
    await h.shot('breakout-idle')
    await h.click('2 min', { within: '.breakout' })
    await h.click('Split into groups', { within: '.breakout' })
  }
  await h.expect(
    () => document.querySelector('.breakout.is-running .breakout-group.is-mine'),
    'the break is on here',
    60000
  )
  h.check(
    JSON.stringify(await box(h, '.breakout')) === JSON.stringify(idleBox),
    'the card kept its size when the break started'
  )
  h.check(
    await h.js(() => {
      const card = document.querySelector('.breakout').getBoundingClientRect()
      const panel = document.querySelector('.call-ins').getBoundingClientRect()
      return card.right <= panel.right && card.left >= panel.left
    }),
    'the card stays inside the side panel'
  )
  const view = await groupsShown(h)
  h.check(view.groups.length === 2, 'two groups')
  const drawn = view.groups.map((group) => names(group, me))
  h.signal('groups-' + me, drawn)
  const others = ['a', 'b', 'c'].filter((x) => x !== me)
  for (const other of others) {
    const theirs = JSON.parse(await h.untilFile('groups-' + other))
    h.check(
      JSON.stringify(theirs) === JSON.stringify(drawn),
      `${NAMES[other]}’s device drew the same groups`
    )
  }
  const mineNames = view.groups[view.mine]
  await h.expect(
    (n) =>
      document.querySelector('.call__header .breakout-bar__name')?.textContent ===
        `Group ${n} of 2` &&
      /^[0-2]:\d\d$/.test(document.querySelector('.breakout-bar__time')?.textContent || ''),
    `the call's header says Group ${view.mine + 1} of 2, and the time left`,
    { args: [view.mine + 1] }
  )
  await h.expect(
    (n) => {
      const tiles = [...document.querySelectorAll('#pane .call__tile[data-tile^="person:"]')]
      return tiles.length === n && tiles.every((tile) => tile.querySelector('.breakout-badge'))
    },
    `the stage shows my group only (${mineNames.length}), a badge on every tile`,
    { args: [mineNames.length] }
  )
  if (me === 'a') await h.shot('breakout-running')

  // Audio only within a group
  const keys = await keysByName(h, roomId)
  await heardOnlyFrom(h, keys, others, (other) => mineNames.some((n) => n.startsWith(NAMES[other])))
  h.signal('heard-' + me)
  for (const other of others) await h.untilFile('heard-' + other, 120000)

  // Whoever is alone goes to the other group
  if (mineNames.length === 1) {
    await h.click(`Move to Group ${2 - view.mine}`, { within: '.breakout' })
    await h.expect(
      (n) => document.querySelector('.breakout-bar__name')?.textContent === `Group ${n} of 2`,
      'moved to the other group',
      { args: [2 - view.mine] }
    )
    h.signal('moved')
  }
  await h.untilFile('moved', 60000)
  await call.untilTiles(3, 'all three in one group now', 60000)
  await heardOnlyFrom(h, keys, others, () => true)
  h.signal('together-' + me)
  for (const other of others) await h.untilFile('together-' + other, 120000)

  // Cris sends a line to every group
  if (me === 'c') {
    await h.type('.breakout__line-input', LINE)
    await h.click('Send', { within: '.breakout__line' })
  }
  await h.expect(
    (text) => document.querySelector('.breakout-bar__line-text')?.textContent === text,
    'the line to every group shows over the stage',
    { args: [LINE], ms: 30000 }
  )
  if (me === 'a') await h.shot('breakout-line')
  h.signal('line-' + me)
  for (const other of others) await h.untilFile('line-' + other, 120000)

  // Bruno ends it for everyone
  if (me === 'b') await h.click('End for everyone', { within: '.breakout' })
  await h.expect(
    () =>
      document.querySelector('.breakout.is-idle') &&
      !document.querySelector('#pane .breakout-badge') &&
      document.querySelector('.breakout-bar__pill.is-back'),
    'the break ended for everyone: "Everyone is back", no badges',
    30000
  )
  h.signal('ended-' + me)
  for (const other of others) await h.untilFile('ended-' + other, 120000)

  // A break of one minute (the worker takes 1 to 60; the card offers 2 to 15) ends by itself
  if (me === 'a') {
    await h.js(
      async (id) =>
        (await import('./js/bus.js')).send('breakout-start', {
          roomId: id,
          mode: 'count',
          n: 2,
          secs: 60
        }),
      roomId
    )
  }
  await h.expect(
    () => document.querySelector('.breakout.is-running.is-warn'),
    'the one-minute break is on, amber (its last minute)',
    30000
  )
  h.check(
    JSON.stringify(await box(h, '.breakout')) === JSON.stringify(idleBox),
    'the card keeps its size in amber'
  )
  await h.expect(
    () =>
      document.querySelector('.breakout.is-idle') &&
      document.querySelector('.breakout-bar__pill.is-back'),
    'the timer brought everyone back',
    90000
  )
  await call.untilTiles(3, 'all three on the stage again', 30000)
  h.signal('done-' + me)
  for (const other of others) await h.untilFile('done-' + other, 120000)
}

// Each window counts the audio frames that reach it, per person
function countAudio(h) {
  return h.js(async () => {
    const bus = await import('./js/bus.js')
    window.__heard = {}
    bus.on('audio', (m) => {
      window.__heard[m.from] = (window.__heard[m.from] || 0) + 1
    })
    return true
  })
}

// Over six seconds, frames came from the people `hears(person)` says, and none from the others
async function heardOnlyFrom(h, keys, others, hears) {
  await h.js(() => {
    window.__heard = {}
  })
  await h.sleep(6000)
  const heard = await h.js(() => ({ ...window.__heard }))
  for (const other of others) {
    const frames = heard[keys[other]] || 0
    if (hears(other)) h.check(frames > 0, `hears ${NAMES[other]} (${frames} frames)`)
    else h.check(frames === 0, `hears nothing of ${NAMES[other]}, in another group (${frames})`)
  }
}

async function keysByName(h, roomId) {
  const members = await kit.membersOf(h, roomId)
  const out = {}
  for (const [role, first] of Object.entries(NAMES)) {
    const member = members.find((m) => (m.name || '').startsWith(first))
    if (member) out[role] = member.key
  }
  return out
}

// The groups the card lists (names, "you" for this person) and which one is mine
function groupsShown(h) {
  return h.js(() => {
    const rows = [...document.querySelectorAll('.breakout-group')]
    return {
      mine: rows.findIndex((row) => row.classList.contains('is-mine')),
      groups: rows.map((row) =>
        row
          .querySelector('.breakout-group__people')
          .textContent.split(', ')
          .map((n) => n.trim())
      )
    }
  })
}

// A group's first names, the same on every device ("you" is that device's own person)
function names(group, me) {
  return group.map((n) => (n === 'you' ? NAMES[me] : n.split(' ')[0])).sort()
}

function box(h, selector) {
  return h.js((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect()
    return [r.width, r.height].map((n) => Math.round(n))
  }, selector)
}
