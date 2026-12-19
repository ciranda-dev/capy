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
    fs.writeFileSync(path.join(ctx.shared, 'done'), 'done')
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

const WORKER_CEILING = 1536 * 1024 * 1024
const WORKER_GROWTH = 400 * 1024 * 1024
const HEAP_CEILING = 512 * 1024 * 1024
const ANSWER_CEILING = 150
const LATE_CEILING = 250
const DURING_A = (h) => `Ana talks through the flood ${h.tag}`
const DURING_B = (h) => `Bruno talks through the flood ${h.tag}`

async function underFlood(h, roomId, { mine, theirs }) {
  const before = workerMemory()
  const samples = []
  const sample = async () => {
    const worker = workerMemory()
    const heap = await h.js(() => window.performance.memory?.usedJSHeapSize || 0)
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
  // a broken decoder is rebuilt at most once a second (REBUILD_EVERY), so at most about 40 over the 40 s flood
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

function watchWorker(h) {
  return h.js(() => {
    window.capyWorkerExit = null
    window.bridge.onWorkerExit('/workers/main.js', (code) => {
      window.capyWorkerExit = code
    })
  })
}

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
