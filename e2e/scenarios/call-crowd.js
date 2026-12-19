// A crowd in one call: calls have no 16-person cap, and what each device sends and decodes
// stops growing with the call. CAPY_E2E_CROWD people (6 by default, a to z), each a real app with
// its fake camera on, join one call, every window small (720 × 520), so a page of the stage holds
// few tiles (4: 3 others and you). Every window then checks that everyone is in the call, that the
// stage pages its tiles (1 / 2), that only the people on its page send it video, the others none,
// and that turning the page turns that around; that how many take each person's camera (the
// worker's `audience`) adds up to what the windows show; and Ana sees someone off her page who
// starts to talk come onto it, video and all. Everyone is muted but the one who talks.
//
// With CAPY_E2E_CROWD_MEASURE=<seconds> the checks give way to a measure instead (everyone unmuted,
// the windows as the harness places them unless CAPY_E2E_CROWD_SMALL=1): each window says in a
// MEASURE line its frame rate and long tasks, the audio and camera frames that reach it per person,
// what its decoders take and give back and how far they fall behind, the worker's event-loop lag
// and the loss it measures, and the CPU and memory of the app's processes; the machine's own load
// is sampled into <work>/sampler.log
const { execFileSync } = require('child_process')
const kit = require('../lib/kit')

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'
const N = Math.max(3, Math.min(LETTERS.length, Number(process.env.CAPY_E2E_CROWD) || 6))
const MEASURE = Number(process.env.CAPY_E2E_CROWD_MEASURE) || 0
const SMALL = MEASURE ? process.env.CAPY_E2E_CROWD_SMALL === '1' : true
const PEOPLE = LETTERS.slice(0, N).split('')
const ROOM = (h) => `Crowd ${h.tag}`
const NAME = (h, me) => `P${me.toUpperCase()} ${h.tag}`
const PAGER = '#pane-call .call__grid .call__pager'
const TILES = '#pane-call .call__grid .call__tile[data-tile^="person:"]'

module.exports = {
  order: 128,
  plan: [PEOPLE],
  timeout: 600000 + N * 60000,
  speech: Object.fromEntries(PEOPLE.map((p, i) => [p, i % 2 ? 'bruno' : 'ana'])),
  before(ctx) {
    const script =
      'while :; do date +%s; top -l 1 -n 0 -s 0 | sed -n 3,9p; sysctl vm.swapusage; sleep 10; done'
    ctx.spawn('sampler', 'sh', ['-c', script])
  },
  roles: Object.fromEntries(PEOPLE.map((p, i) => [p, (h) => person(h, p, i)]))
}

async function person(h, me, i) {
  const call = require('../lib/calls')(h)
  await h.signUp(NAME(h, me), { look: i % 6 })
  // The call is what is looked at: no transcript, no captions (each app would run Whisper)
  await h.js(async () => {
    const settings = await import('./js/settings.js')
    settings.set('transcribe', false)
    settings.set('captions', false)
    return true
  })
  if (SMALL) h.win.setBounds({ ...h.win.getBounds(), width: 720, height: 520 })
  await probes(h)
  if (me === 'a') {
    await h.createRoom(ROOM(h))
    await h.shareInvite(ROOM(h))
    const id = await kit.roomIdOf(h, ROOM(h))
    await h.waitMessage(
      'members',
      (m) => m.roomId === id && m.members.length === N,
      N * 60000,
      `all ${N} in the room`
    )
    for (const other of PEOPLE.slice(1)) await h.untilFile('joined-' + other, N * 60000)
    await h.startCall({ video: true })
    h.signal('calling')
  } else {
    await h.joinRoom(await h.untilFile('invite', 300000), ROOM(h), N * 60000)
    h.signal('joined-' + me)
    await h.untilFile('calling', N * 90000)
    await h.joinCall({ camera: true })
  }
  if (!MEASURE) await setMuted(h, true)
  h.signal('in-' + me)
  for (const other of PEOPLE) await h.untilFile('in-' + other, N * 60000)
  const roomId = await kit.roomIdOf(h, ROOM(h))
  await h.expect(
    (n) => (window.__m.call || []).length === n,
    `all ${N} in the call: no 16-person cap, nobody left out`,
    { ms: 180000, args: [N] }
  )
  if (MEASURE) await measured(h, me)
  else await checks(h, me, roomId, call)
  h.signal('done-' + me)
  for (const other of PEOPLE) await h.untilFile('done-' + other, 300000)
  await h.leaveCall()
}

// ---- The checks

async function checks(h, me, roomId, call) {
  // How many others a page holds here: the tiles on it but yours
  await h.expect((sel) => !!document.querySelector(sel), 'the stage pages its tiles', {
    ms: 60000,
    args: [PAGER]
  })
  const each = (await call.tiles()) - 1
  const pages = Math.ceil((N - 1) / each)
  const pager = await h.js((sel) => document.querySelector(sel).textContent.trim(), PAGER)
  h.check(each >= 1 && each < N - 1, `a page holds ${each} others and you`)
  h.check(pager.replace(/\s+/g, ' ') === `1 / ${pages}`, `on page 1 of ${pages} ("${pager}")`)
  const keys = keysOf(h, roomId)
  h.signal('seated-' + me)
  for (const other of PEOPLE) await h.untilFile('seated-' + other, 120000)

  // Only the people on the page send this window video
  await onlyFromPage(h, keys, each, 'page 1')
  // How many take each camera adds up to what the windows show
  const { audience } = await h.until(
    () => {
      const camera = (window.__m.call || []).find((p) => p.me)?.audience?.camera
      return Number.isInteger(camera) ? { audience: camera } : null
    },
    'how many take my camera',
    { ms: 30000, every: 500 }
  )
  h.signal('audience-' + me, JSON.stringify({ audience, each }))
  if (me === 'a') {
    let taken = 0
    let shown = 0
    for (const other of PEOPLE) {
      const said = JSON.parse(await h.untilFile('audience-' + other, 120000))
      taken += said.audience
      shown += said.each
    }
    h.check(taken === shown, `the cameras sent add up to the tiles shown: ${taken} = ${shown}`)
  }
  h.signal('counted-' + me)
  for (const other of PEOPLE) await h.untilFile('counted-' + other, 120000)

  // The next page: its people's video comes, the first page's stops
  await h.clickSelector(PAGER + ' .call__page-turn:last-child')
  await h.expect(
    (sel, want) => document.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() === want,
    'the next page',
    { args: [PAGER, `2 / ${pages}`] }
  )
  await onlyFromPage(h, keys, Math.min(each, N - 1 - each), 'page 2')
  await h.clickSelector(PAGER + ' .call__page-turn:first-child')
  await call.untilTiles(each + 1, 'back on page 1', 30000)
  h.signal('paged-' + me)
  for (const other of PEOPLE) await h.untilFile('paged-' + other, 120000)

  // Someone off Ana's page talks: they come onto it
  if (me === 'a') {
    const onPage = await h.js(
      (sel) => [...document.querySelectorAll(sel)].map((el) => el.dataset.tile.slice(7)),
      TILES
    )
    const [role, key] = Object.entries(keys).find(([, k]) => !onPage.includes(k))
    h.signal('talk', role)
    await h.expect(
      (sel, k) =>
        [...document.querySelectorAll(sel)].some((el) => el.dataset.tile === 'person:' + k),
      `P${role.toUpperCase()}, off the page, talks and comes onto it`,
      { ms: 45000, args: [TILES, key] }
    )
    await h.sleep(3000)
    await h.js(() => {
      window.__m.video = {}
      return true
    })
    await h.sleep(4000)
    const frames = await h.js((k) => window.__m.video[k] || 0, key)
    h.check(frames > 0, `and their camera comes with them (${frames} frames)`)
    h.signal('talked')
  } else {
    const talker = await h.untilFile('talk', 240000)
    if (talker === me) await setMuted(h, false)
    await h.untilFile('talked', 240000)
    if (talker === me) await setMuted(h, true)
  }
}

// Over 4 s, camera frames came from each of the `count` people on the page, and none from anyone
// else
async function onlyFromPage(h, keys, count, what) {
  await h.sleep(3000) // the senders heard what this window takes, and sent a keyframe
  await h.js(() => {
    window.__m.video = {}
    return true
  })
  await h.sleep(4000)
  const { shown, video } = await h.js(
    (sel) => ({
      shown: [...document.querySelectorAll(sel)]
        .filter((el) => !el.classList.contains('is-me'))
        .map((el) => el.dataset.tile.slice(7)),
      video: window.__m.video
    }),
    TILES
  )
  const off = Object.values(keys).filter((key) => !shown.includes(key))
  const from = shown.map((key) => video[key] || 0)
  h.check(from.length === count, `${what}: ${from.length} others on it`)
  h.check(
    from.every((n) => n > 0),
    `${what}: video from each of them (${from.join(', ')} frames)`
  )
  const stray = off.reduce((sum, key) => sum + (video[key] || 0), 0)
  h.check(stray === 0, `${what}: none from the ${off.length} off it (${stray} frames)`)
}

// The other people's identity keys, by role
function keysOf(h, roomId) {
  const out = {}
  for (const member of kit.membersOf(h, roomId)) {
    if (member.me) continue
    const role = /^P([A-Z]) /.exec(member.name || '')?.[1]?.toLowerCase()
    if (role) out[role] = member.key
  }
  return out
}

// The call's mic button, until it says what was asked
async function setMuted(h, muted) {
  await h.until(
    (want) => {
      const button = document.querySelector('#pane-call .call__controls .call__mic')
      if (!button) return false
      if ((button.getAttribute('aria-pressed') === 'true') === want) return true
      button.click()
      return false
    },
    muted ? 'muted' : 'unmuted',
    { args: [muted], every: 500 }
  )
}

// ---- The measure

async function measured(h, me) {
  await h.sleep(5000) // the decoders' first keyframes
  const numbers = await measure(h, MEASURE)
  h.log('MEASURE ' + JSON.stringify({ n: N, me, small: SMALL, ...numbers }))
  h.check(true, `measured ${MEASURE}s in a call of ${N}`)
}

// Counters in the window from now on: frames that reach it by person and track, its decoders'
// input, output and queue, the frames it paints and its long tasks, and the call as the worker
// last said it
function probes(h) {
  return h.js(async () => {
    const bus = await import('./js/bus.js')
    const m = (window.__m = {
      audio: {},
      video: {},
      vin: 0,
      vout: 0,
      vq: 0,
      ain: 0,
      aout: 0,
      aq: 0,
      frames: 0,
      long: 0,
      call: null
    })
    bus.on('audio', (x) => {
      m.audio[x.from] = (m.audio[x.from] || 0) + 1
    })
    bus.on('video', (x) => {
      if (x.track === 'camera') m.video[x.from] = (m.video[x.from] || 0) + 1
    })
    bus.on('call', (x) => {
      if ((x.people || []).some((p) => p.me)) m.call = x.people
    })
    const wrap = (Codec, count) =>
      class extends Codec {
        constructor(init) {
          super({
            ...init,
            output: (out) => {
              m[count + 'out']++
              init.output(out)
            }
          })
        }

        decode(chunk) {
          m[count + 'in']++
          m[count + 'q'] = Math.max(m[count + 'q'], this.decodeQueueSize)
          return super.decode(chunk)
        }
      }
    window.VideoDecoder = wrap(window.VideoDecoder, 'v')
    window.AudioDecoder = wrap(window.AudioDecoder, 'a')
    const paint = () => {
      m.frames++
      window.requestAnimationFrame(paint)
    }
    window.requestAnimationFrame(paint)
    new window.PerformanceObserver((list) => {
      for (const entry of list.getEntries()) m.long += entry.duration
    }).observe({ entryTypes: ['longtask'] })
    return true
  })
}

// Every second for `secs` seconds: what the window counted in it; then the medians and extremes
async function measure(h, secs) {
  const samples = []
  const cpu = []
  for (let s = -1; s < secs; s++) {
    if (s >= 0) await h.sleep(1000)
    const sample = await h.js(() => {
      const m = window.__m
      const people = (m.call || []).filter((p) => !p.me)
      const mine = (m.call || []).find((p) => p.me)
      const out = {
        fps: m.frames,
        long: Math.round(m.long),
        audio: Object.values(m.audio),
        video: Object.values(m.video),
        vin: m.vin,
        vout: m.vout,
        vq: m.vq,
        ain: m.ain,
        aout: m.aout,
        aq: m.aq,
        lag: mine?.lag ?? null,
        lost: people.map((p) => p.quality?.lost).filter((x) => Number.isFinite(x)),
        tiles: document.querySelectorAll('#pane .call__tile[data-tile^="person:"]').length
      }
      Object.assign(m, { audio: {}, video: {}, vin: 0, vout: 0, vq: 0, ain: 0, aout: 0 })
      Object.assign(m, { aq: 0, frames: 0, long: 0 })
      return out
    })
    if (s < 0) continue // what came before the measure began
    samples.push(sample)
    if (s % 5 === 4) cpu.push(processTree())
  }
  const all = (key) => samples.flatMap((x) => [].concat(x[key]).filter((v) => v !== null))
  return {
    fps: stats(all('fps')),
    longMs: stats(all('long')),
    audioPerPerson: stats(all('audio')),
    videoPerPerson: stats(all('video')),
    videoDecodedIn: stats(all('vin')),
    videoDecodedOut: stats(all('vout')),
    videoQueueMax: Math.max(0, ...all('vq')),
    audioDecodedIn: stats(all('ain')),
    audioQueueMax: Math.max(0, ...all('aq')),
    workerLag: stats(all('lag')),
    lost: stats(all('lost')),
    tiles: stats(all('tiles')),
    cpu: stats(cpu.map((x) => x.cpu)),
    rssMB: stats(cpu.map((x) => x.rss))
  }
}

// The CPU (% of one core, as ps says it) and memory (MB) of this app's processes: this main
// process and everything under it (the window, the GPU, the Bare workers)
function processTree() {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,%cpu=,rss='], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
  const children = new Map()
  for (const [pid, ppid] of rows) {
    if (!children.has(ppid)) children.set(ppid, [])
    children.get(ppid).push(pid)
  }
  const tree = new Set([process.pid])
  for (const pid of tree) for (const child of children.get(pid) || []) tree.add(child)
  let cpu = 0
  let rss = 0
  for (const [pid, , pcpu, kb] of rows) {
    if (!tree.has(pid)) continue
    cpu += pcpu
    rss += kb / 1024
  }
  return { cpu: Math.round(cpu), rss: Math.round(rss) }
}

function stats(values) {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
  return { min: sorted[0], p10: at(0.1), med: at(0.5), p90: at(0.9), max: sorted.at(-1) }
}
