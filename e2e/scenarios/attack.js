// Attack: two honest apps and a member running a modified Capy (e2e/attacker, a Node client on the
// app's own workers/lib, let in with a real invite). The attacker appends ~300 forged or garbage
// blocks to its core — signatures cut at another newline, takeovers of ana's message id, blocks
// over the size limit, a pin and minutes signed at the end of time, a room rename and a swapped
// invite, a forged owner (and the owner's delete and ban), bytes that are no operation, a flood of
// pins forged as ana — and opens a presence channel of its own with a hello that isn't JSON, a
// 200-message flood of every kind and oversized datagrams. Both honest apps keep running (their
// workers never exit), none of the forgeries shows, the room keeps its name, invite and owner, and
// the attacker's far-future pin and minutes don't freeze anything: ana's next change wins on both
// screens. Then ana and bruno start a call and the attacker floods it for 40 s as a member (garbage
// Opus at 50 times a voice's rate, VP8 keyframes that say 16383 x 16383, frames that never get
// whole, voice states, reactions, live canvas, deck pages nobody asked for, key wants) and reads
// nothing back: both workers stay under a memory ceiling and so do both windows' heaps, both stay
// in the call, a message each sends during the flood reaches the other, and neither worker exits.
const fs = require('fs')
const path = require('path')
const kit = require('../lib/kit')
const { pids } = require('../lib/worker')

const ROOM = (h) => `Attack ${h.tag}`
const PLAN = 'The plan stays as Ana wrote it'
const HI = 'Bruno here, reading along'
const STILL = 'Bruno is still a member'
const REAL = (h) => `The real minutes ${h.tag}`

let attacker = null

module.exports = {
  order: 90,
  plan: [['a', 'b']],
  timeout: 600000,
  speech: false,
  // The attacker's garbage Opus reaches a window's voice decoder whenever it got into the call (it
  // proves the room's key and says hello, as a member does): each packet the decoder can't read
  // closes that person's decoder, which says so on the console, and a later frame makes a new one,
  // at most once a second (renderer/js/media/voice.js). That is the app doing what it should with a
  // peer's garbage, not an error of its own; underFlood counts them
  ignoreErrors: [/^voice decoder: /],
  before(ctx) {
    attacker = ctx.spawn(
      'attacker',
      process.execPath,
      ['e2e/attacker/index.js', ctx.shared, path.join(ctx.work, 'attacker')],
      { env: { CAPY_E2E_TAG: ctx.tag } }
    )
    ctx.log('the attacker waits for the invite')
  },
  async after(ctx) {
    // Whatever happened, the attacker goes now; it must have done all it set out to
    fs.writeFileSync(path.join(ctx.shared, 'done'), 'done') // the attacker waits for content
    const code = await exitOf(attacker, 60000)
    const failed = readSignal(ctx.shared, 'attacker-failed')
    if (failed !== null) throw new Error('the attacker failed: ' + failed)
    if (code !== 0) throw new Error('the attacker exited with ' + code)
    ctx.log('the attacker did everything and left')
  },
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await watchWorker(h)
      await h.createRoom(ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await h.sendMessage(PLAN)
      const invite = await h.inviteOf(ROOM(h))
      h.signal('invite', invite)
      await h.expectMessage(HI, 180000)
      const plan = [...kit.messagesOf(h, roomId).values()].find((m) => m.mine && m.text === PLAN)
      h.signal('target', { id: plan.id })

      const attack = await attacked(h)
      await holds(h, roomId, attack, { invite, owner: true })
      await h.expectMessage(STILL, 120000)
      h.check(true, "the forged ban didn't take bruno out")

      // The pin signed at the end of time counts, like any member's pin, but doesn't freeze:
      // ana unpins it, for everyone
      await h.expect(
        (text) =>
          document
            .querySelector('#pane-chat div.pinned:not([hidden]) .pinned__text')
            ?.textContent.trim() === text,
        "the attacker's far-future pin shows",
        { args: [PLAN], ms: 60000 }
      )
      await h.clickSelector('#pane-chat div.pinned .pinned__unpin')
      await noPin(h, 'ana unpins it: the honest change wins')
      h.signal('unpinned')

      // So do its far-future minutes, until ana's come after them
      await callCard(h, attack.frozen, "the attacker's far-future minutes show")
      await kit.ask(
        h,
        {
          type: 'set-minutes',
          roomId,
          callId: attack.callId,
          minutes: { title: REAL(h) },
          model: 'e2e'
        },
        'calls',
        (m) => m.roomId === roomId && m.calls.some((call) => call.minutes?.title === REAL(h)),
        60000
      )
      await callCard(h, REAL(h), "ana's minutes win over them")
      h.check(!(await onScreen(h, attack.frozen)), 'the frozen ones are gone')
      h.signal('minutes-fixed')

      await h.untilFile('b-done', 180000)
      keeps(h, roomId, invite)
      await alive(h)

      // a call, flooded by the attacker as a member, while ana and bruno talk and chat
      await h.startCall()
      h.signal('call-on')
      await underFlood(h, roomId, { mine: DURING_A(h), theirs: DURING_B(h) })
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await watchWorker(h)
      const invite = await h.untilFile('invite')
      await h.joinRoom(invite, ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await h.expectMessage(PLAN, 60000)
      await h.sendMessage(HI)

      const attack = await attacked(h)
      await holds(h, roomId, attack, { invite, owner: false })
      const entry = kit.latest(h, 'rooms').rooms.find((room) => room.id === roomId)
      h.check(!entry.banned, 'the forged ban kept nobody out')
      await h.sendMessage(STILL)

      await h.untilFile('unpinned', 180000)
      await noPin(h, "ana's unpin wins here too")
      await h.untilFile('minutes-fixed', 180000)
      await callCard(h, REAL(h), "ana's minutes win here too")
      h.check(!(await onScreen(h, attack.frozen)), 'the frozen ones are gone here too')
      keeps(h, roomId, invite)
      await alive(h)
      h.signal('b-done')

      await h.untilFile('call-on', 180000)
      await h.joinCall()
      h.signal('b-in-call')
      await underFlood(h, roomId, { mine: DURING_B(h), theirs: DURING_A(h) })
    }
  }
}

// what the call's flood may cost each honest app at most, whatever the attacker sends: the worker's
// resident memory, and the window's JavaScript heap
const WORKER_CEILING = 1536 * 1024 * 1024
const WORKER_GROWTH = 400 * 1024 * 1024
const HEAP_CEILING = 512 * 1024 * 1024
const ANSWER_CEILING = 150 // ms the worker may take to answer the window under the flood: what
// the memory the removed live voice filter was allowed, kept as the bar a call's pipe must clear
const LATE_CEILING = 250 // ms the window's timers may run late
const DURING_A = (h) => `Ana talks through the flood ${h.tag}`
const DURING_B = (h) => `Bruno talks through the flood ${h.tag}`

// In the call while the attacker floods it (it proves the room's key, so it is in the call):
// every couple of seconds the worker's memory and the window's heap are read and must stay under
// their ceilings, the other honest person stays in the call, a message sent during the flood
// reaches the other side, and the worker never exits
async function underFlood(h, roomId, { mine, theirs }) {
  const before = workerMemory()
  const samples = []
  const sample = async () => {
    const worker = workerMemory()
    const heap = await h.js(() => window.performance.memory?.usedJSHeapSize || 0)
    // How long the worker takes to answer, and how late the window's timers run: a flood that
    // pins either shows here first
    // (timed in the page, to the millisecond: the harness polls every 250 ms)
    const answer = await h.js(
      (worker) =>
        new Promise((resolve) => {
          const at = window.performance.now()
          let off = null
          off = window.bridge.onWorkerIPC(worker, (data) => {
            if (!new TextDecoder().decode(data).includes('"type":"blind-peers"')) return
            if (off) off()
            resolve(Math.round(window.performance.now() - at))
          })
          window.bridge.writeWorkerIPC(worker, JSON.stringify({ type: 'get-blind-peers' }))
        }),
      '/workers/main.js'
    )
    const late = await h.js(
      () =>
        new Promise((resolve) => {
          const at = window.performance.now()
          setTimeout(() => resolve(window.performance.now() - at - 50), 50)
        })
    )
    samples.push({ worker, heap, answer, late })
    h.check(answer <= ANSWER_CEILING, `the worker answers in ${answer} ms`)
    h.check(late <= LATE_CEILING, `the window's timers run ${Math.round(late)} ms late`)
    h.check(worker <= WORKER_CEILING, `the worker stays under its ceiling: ${mb(worker)}`)
    h.check(worker - before <= WORKER_GROWTH, `and grows at most ${mb(WORKER_GROWTH)}`)
    h.check(heap <= HEAP_CEILING, `the window's heap stays under its ceiling: ${mb(heap)}`)
  }
  const started = Date.now()
  let sent = false
  while (!h.hasFile('call-flooded') && Date.now() - started < 120000) {
    await sample()
    if (!sent && Date.now() - started > 8000) {
      sent = true
      await kit.ask(
        h,
        { type: 'add-message', roomId, text: mine },
        'messages',
        (m) => m.roomId === roomId && m.messages.some((message) => message.text === mine),
        60000
      )
      h.check(true, 'a message sent in the flood is in the room')
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  h.check(h.hasFile('call-flooded'), 'the attacker flooded the call')
  h.log('the attacker: ' + (await h.untilFile('call-flooded')))
  await sample()
  await h.poll(
    () => [...kit.messagesOf(h, roomId).values()].some((message) => message.text === theirs),
    "the other's message from during the flood",
    90000
  )
  h.check(true, "the other's message from during the flood came")
  // Each broken decoder made again at most once a second (REBUILD_EVERY), however many garbage
  // packets came: some 40 over the flood's 40 s at most, none when the attacker never got in
  const broken = h.pageErrors.filter((text) => /^voice decoder: /.test(text)).length
  h.check(
    broken <= 60,
    `the attacker's garbage broke the voice decoder ${broken} times, at most once a second`
  )
  await h.inCall()
  h.check(
    await h.js(() => document.querySelectorAll('#pane-call .call__tile:not(.is-me)').length >= 1),
    'still in the call with the others'
  )
  // Neither leaves the call before the other checked it
  h.signal(`${h.role}-flood-ok`)
  await h.untilFile(`${h.role === 'a' ? 'b' : 'a'}-flood-ok`, 120000)
  const peak = samples.reduce((top, s) => (s.worker > top.worker ? s : top), samples[0])
  const most = (name) => Math.round(Math.max(...samples.map((s) => s[name])))
  h.log(
    `worker before ${mb(before)}, at most ${mb(peak.worker)}; heap at most ${mb(most('heap'))};` +
      ` answers at most ${most('answer')} ms; timers at most ${most('late')} ms late`
  )
  await alive(h)
}

// The resident memory of this app's worker (its Bare process), in bytes
function workerMemory() {
  const { execFileSync } = require('child_process')
  const [pid] = pids()
  if (!pid) return 0
  const kb = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }))
  return Number.isFinite(kb) ? kb * 1024 : 0
}

function mb(bytes) {
  return Math.round(bytes / 1024 / 1024) + ' MB'
}

// Waits for the attacker to have written everything and flooded presence, and for the
// marker it wrote after all of it: once that shows, the room's view went past every block
async function attacked(h) {
  await h.poll(
    () => h.hasFile('attacked') || h.hasFile('attacker-failed'),
    'the attacker to be done',
    300000,
    500
  )
  if (h.hasFile('attacker-failed')) {
    throw new Error('the attacker failed: ' + (await h.untilFile('attacker-failed')))
  }
  const attack = JSON.parse(await h.untilFile('attacked'))
  h.log(`the attacker appended ${attack.blocks} blocks and flooded presence`)
  await h.expectMessage(attack.marker, 180000)
  h.check(true, 'the room went past every forged block')
  return attack
}

// After the attack: none of the forgeries shows, ana's message is as she wrote it, and the
// room keeps its name, invite and owner
async function holds(h, roomId, attack, { invite, owner }) {
  const text = await h.js(() => document.body.innerText)
  const shown = attack.forged.filter((lie) => text.includes(lie))
  h.check(shown.length === 0, 'none of the forgeries shows' + (shown.length ? ': ' + shown : ''))
  await h.expectMessage(PLAN, 30000)
  h.check(
    await h.js(
      (want) =>
        [...document.querySelectorAll('#pane-chat .bubble[data-id]')].filter(
          (el) => el.querySelector('.bubble__text')?.textContent.trim() === want
        ).length === 1 && !document.querySelector('#pane-chat .bubble--gone'),
      PLAN
    ),
    "ana's message is there once, not deleted, not taken over"
  )
  await h.expect(
    (name) => document.querySelector('#pane-chat .chat-header__name')?.textContent.trim() === name,
    'the header keeps the room name',
    { args: [ROOM(h)] }
  )
  keeps(h, roomId, invite)
  const members = kit.membersOf(h, roomId)
  const owners = members.filter((m) => m.owner)
  h.check(
    owners.length === 1 && owners[0].me === owner && owners[0].name === `Ana ${h.tag}`,
    'ana is still the one owner'
  )
  h.check(
    members.some((m) => m.name === `Mallory ${h.tag}` && !m.owner),
    'the attacker is a member, nothing more'
  )
}

// The room's name and invite as the worker last listed them
function keeps(h, roomId, invite) {
  const entry = kit.latest(h, 'rooms').rooms.find((room) => room.id === roomId)
  h.check(entry.name === ROOM(h), 'the room keeps its name')
  h.check(entry.invite === invite, 'and its invite')
}

async function noPin(h, what) {
  await h.expect(
    () => {
      const bar = document.querySelector('#pane-chat div.pinned')
      return (!bar || bar.hidden) && !document.querySelector('#pane-chat .bubble--pinned')
    },
    what,
    60000
  )
}

function callCard(h, title, what) {
  return h.expect(
    (want) =>
      [...document.querySelectorAll('#pane-chat .call-card__title')].some(
        (el) => el.textContent.trim() === want
      ),
    what,
    { args: [title], ms: 60000 }
  )
}

function onScreen(h, text) {
  return h.js((want) => document.body.innerText.includes(want), text)
}

// The worker never exits during the run (the window hears it if it does)
function watchWorker(h) {
  return h.js(() => {
    window.capyWorkerExit = null
    window.bridge.onWorkerExit('/workers/main.js', (code) => {
      window.capyWorkerExit = code
    })
  })
}

// The worker is still the one this run started, and answers
async function alive(h) {
  h.check((await h.js(() => window.capyWorkerExit)) === null, 'the worker never exited')
  await kit.ask(h, { type: 'get-blind-peers' }, 'blind-peers')
  h.check(true, 'and it still answers')
}

function exitOf(child, ms) {
  if (!child) return Promise.resolve(null)
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(child.exitCode)
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('still running'), ms)
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
}

function readSignal(dir, name) {
  try {
    return fs.readFileSync(path.join(dir, name), 'utf8')
  } catch {
    return null
  }
}
