// A call takes a limited number of people at once (workers/lib/seats.js): a technical bound of 64
// nobody meets, here lowered to 2 (`callLimit`) so the full call's path is still seen end to end.
// Ana and Bruno are in the call: Cris's room says it's full ("This call is full · 2 of 2", Join off
// and saying why) and Join only says so. Bruno leaves and Cris joins. Then Bruno and Cris join at
// the same moment for the one seat left: exactly one of them stays (the other's app finds the call
// filled up just before it, or sees it full in the lobby). Last, all three start again and Cris
// plays an app that ignores the limit (`forceCall`): it joins the full call anyway and sends audio,
// and Ana and Bruno give it nothing: no tile, none of its audio played, none of theirs sent to it.
const kit = require('../lib/kit')

const ROOM = (h) => `Seats ${h.tag}`
const NAMES = { a: 'Ana', b: 'Bruno', c: 'Cris' }
const PILL = '#pane-chat .chat-header .call-pill__main'

module.exports = {
  order: 127,
  callLimit: 2,
  forceCall: ['c-forced'],
  plan: [
    ['a', 'b', 'c'],
    ['a-again', 'b-again', 'c-forced']
  ],
  timeout: 480000,
  speech: { a: 'ana', b: 'bruno', c: 'ana' },
  roles: {
    a: (h) => first(h, 'a'),
    b: (h) => first(h, 'b'),
    c: (h) => first(h, 'c'),
    'a-again': (h) => forced(h, 'a'),
    'b-again': (h) => forced(h, 'b'),
    'c-forced': (h) => forced(h, 'c')
  }
}

async function first(h, me) {
  const call = require('../lib/calls')(h)
  await h.signUp(`${NAMES[me]} ${h.tag}`, { look: { a: 0, b: 1, c: 3 }[me] })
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
    await call.untilTiles(2, 'ana and bruno on the stage', 120000)
    await h.untilFile('c-in', 240000)
    await call.untilTiles(2, 'ana and cris on the stage', 120000)
    h.check(true, 'the seat bruno left went to cris')
    await h.untilFile('race-done', 240000)
    await call.untilTiles(2, 'ana and one of the two who raced', 60000)
    h.check((await call.tiles()) === 2, 'the call holds 2 after the race')
    h.signal('a-race-checked')
    await h.leaveCall()
    return
  }
  await h.joinRoom(await h.untilFile('invite'), ROOM(h))
  h.signal('joined-' + me)
  await h.untilFile('calling', 240000)
  if (me === 'b') {
    await h.answerRing()
    await call.untilTiles(2, 'ana and bruno on the stage', 120000)
    h.signal('b-in')
    await h.untilFile('c-saw-full', 240000)
    await h.leaveCall()
    h.signal('b-left')
  } else {
    await h.openRoom(ROOM(h))
    await h.untilFile('b-in', 240000)
    // The room says the call is full, and its Join says why instead of joining
    const label = await h.expect(
      (sel) => {
        const pill = document.querySelector(sel)
        return pill?.getAttribute('aria-disabled') === 'true' && pill.getAttribute('aria-label')
      },
      'the full call in the header, its Join off',
      { ms: 60000, args: [PILL] }
    )
    h.check(/This call is full · 2 of 2/.test(label), `it says why: "${label}"`)
    await call.record()
    await h.clickSelector(PILL)
    await call.expectToast('This call is full', 'Join says the call is full')
    h.check(
      await h.js(() => document.getElementById('pane')?.dataset.pane !== 'call'),
      'and no lobby opened'
    )
    await h.shot('full')
    h.signal('c-saw-full')
    await h.untilFile('b-left', 240000)
    await h.expect(
      (sel) => document.querySelector(sel)?.getAttribute('aria-disabled') !== 'true',
      'Join is on again once bruno left',
      { ms: 60000, args: [PILL] }
    )
    await h.joinCall()
    await call.untilTiles(2, 'ana and cris on the stage', 120000)
    h.signal('c-in')
    await h.leaveCall()
    h.signal('c-left')
  }

  // The race: bruno and cris join at once for the one seat next to ana
  await h.untilFile('c-left', 240000)
  await call.record()
  await h.expect(
    (sel) => document.querySelector(sel)?.getAttribute('aria-disabled') === null,
    'a seat free next to ana',
    { ms: 60000, args: [PILL] }
  )
  await h.clickSelector(PILL)
  await call.lobbyReady()
  h.signal('ready-' + me)
  await h.untilFile('ready-' + (me === 'b' ? 'c' : 'b'), 120000)
  await h.js(() => {
    window.__e2e.toasts = [] // the full call's toast from before is not this one
    return true
  })
  await h.clickSelector('#pane .lobby__join')
  // In and staying, or told the call filled up (by the worker's seat rule or in the lobby)
  const outcome = await h.until(
    () => {
      const toasts = (window.__e2e?.toasts || []).join(' | ')
      if (/filled up just before you|This call is full/.test(toasts)) return 'out'
      const inCall =
        !document.querySelector('#pane .lobby') &&
        document.querySelectorAll('#pane .call__tile[data-tile^="person:"]').length === 2
      return inCall ? 'in' : false
    },
    'in the call with ana, or told it filled up',
    60000
  )
  // Settled: an app that stays stays past the settling time
  await h.sleep(outcome === 'in' ? 16000 : 2000)
  const still = await h.js(
    () =>
      document.getElementById('pane')?.dataset.pane === 'call' &&
      !document.querySelector('#pane .lobby') &&
      !!document.querySelector('#pane .call__tile.is-me')
  )
  const result = still ? 'in' : 'out'
  h.check(outcome === result, `${NAMES[me]} is ${result} (first saw ${outcome})`)
  h.signal('race-' + me, result)
  const other = await h.untilFile('race-' + (me === 'b' ? 'c' : 'b'), 120000)
  h.check([result, other].sort().join() === 'in,out', `exactly one stays (${result}, ${other})`)
  if (me === 'b') h.signal('race-done')
  if (result === 'out') {
    const said = await h.js(() => (window.__e2e?.toasts || []).join(' | '))
    h.check(true, `told: ${said}`)
  }
  if (result === 'in') {
    await h.untilFile('a-race-checked', 120000)
    await h.leaveCall()
  }
}

// All three again; cris's app ignores the limit and joins the full call through the worker
async function forced(h, me) {
  const call = require('../lib/calls')(h)
  await h.booted()
  await h.openRoom(ROOM(h))
  const roomId = await kit.roomIdOf(h, ROOM(h))
  await countMedia(h)
  if (me === 'a') {
    await h.untilFile('c-ready', 240000)
    await h.startCall()
    h.signal('calling-2')
    await call.untilTiles(2, 'ana and bruno on the stage', 120000)
  } else if (me === 'b') {
    await h.untilFile('calling-2', 240000)
    await h.joinCall()
    await call.untilTiles(2, 'ana and bruno on the stage', 120000)
    h.signal('b-in-2')
  } else {
    h.signal('c-ready')
    await h.untilFile('b-in-2', 240000)
    // Past the limit, by force: the worker joins the full call and sends audio
    await h.js(async (id) => {
      const bus = await import('./js/bus.js')
      bus.send('join-call', { roomId: id })
      let seq = 0
      window.__sending = setInterval(() => {
        seq++
        bus.send('audio', { roomId: id, seq, at: Date.now() >>> 0, data: 'AAAAAAAA' })
      }, 20)
      return true
    }, roomId)
  }
  let key = null
  while (!key) {
    key = kit.membersOf(h, roomId).find((member) => member.me)?.key
    if (!key) await h.sleep(250)
  }
  h.signal('key-' + me, key)
  h.signal('both-in-' + me)
  const keys = {}
  for (const who of ['a', 'b', 'c']) keys[who] = await h.untilFile('key-' + who, 120000)
  for (const who of ['a', 'b', 'c']) await h.untilFile('both-in-' + who, 120000)
  await h.js(() => {
    window.__heard = {}
    window.__seen = {}
    return true
  })
  await h.sleep(8000)
  const heard = await h.js(() => ({ audio: window.__heard, video: window.__seen }))
  if (me === 'c') {
    const got = Object.values(heard.audio).reduce((sum, n) => sum + n, 0)
    h.check(got === 0, `cris, past the limit, got no audio from anyone (${got} frames)`)
    h.check(Object.keys(heard.video).length === 0, 'and no video')
    await h.js(() => clearInterval(window.__sending))
  } else {
    const other = keys[me === 'a' ? 'b' : 'a']
    h.check(
      (heard.audio[keys.c] || 0) === 0,
      `none of cris's audio played (${heard.audio[keys.c] || 0})`
    )
    h.check(
      (heard.audio[other] || 0) > 0,
      `the other one in the call is heard (${heard.audio[other]})`
    )
    h.check((await call.tiles()) === 2, 'no tile for cris')
    h.check(
      await h.js(
        (k) => !document.querySelector(`#pane .call__tile[data-tile="person:${k}"]`),
        keys.c
      ),
      "cris's key has no tile"
    )
  }
  h.signal('checked-' + me)
  for (const who of ['a', 'b', 'c']) await h.untilFile('checked-' + who, 120000)
  if (me !== 'c') await h.leaveCall()
}

// Counts, per person, the audio and video frames the worker hands this window
function countMedia(h) {
  return h.js(async () => {
    const bus = await import('./js/bus.js')
    window.__heard = {}
    window.__seen = {}
    bus.on('audio', (m) => {
      window.__heard[m.from] = (window.__heard[m.from] || 0) + 1
    })
    bus.on('video', (m) => {
      window.__seen[m.from] = (window.__seen[m.from] || 0) + 1
    })
    return true
  })
}
