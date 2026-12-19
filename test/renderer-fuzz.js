const test = require('brittle')

// "One app (a modified one, or a bug) must never break the others": the whole renderer booted on
// a small fake DOM (test/helpers/boot-app.js), fed records of every shape a peer could make them
// (test/helpers/hostile.js), the real way in (worker frames through bus.js to every view that
// listens) and straight into the functions that draw peer data. Whatever they get, no error
// escapes (none uncaught, none thrown at the caller) and the screens still draw: after the storm
// a good message still shows in the room, and every panel still has something in it.
//
// Seeded: FUZZ_SEED=<n> runs that seed alone, FUZZ_RUNS=<n> sets the inputs per seed. A failure
// names its seed and step, and the same seed gives the same inputs again. Node only: Bare runs
// the renderer's pure modules in their own tests, and has no ES module copy of the renderer.
const { random, mutate } = require('./helpers/hostile.js')
const { ME, BO, ROOM, CALL, who, messageOf, frames, sendAll } = require('./helpers/fuzz-frames.js')
const { drawEverything, modules, SETTINGS, PANELS } = require('./helpers/fuzz-views.js')
const { DIRECT, liveBoard } = require('./helpers/fuzz-direct.js')

const env = typeof process === 'undefined' ? {} : process.env // Bare has no process
const SEEDS = env.FUZZ_SEED ? [Number(env.FUZZ_SEED)] : [1, 7, 42, 1337, 9001]
const RUNS = Number(env.FUZZ_RUNS) || 150
const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

const isNode = (value) => value instanceof globalThis.Node

test(
  'the renderer survives hostile peer data, the real way in and straight into its views',
  { skip: isBare, timeout: 600000 },
  async (t) => {
    // The app's own console lines (each frame's type…) stay out of the test's output
    const quiet = { log: console.log, warn: console.warn, error: console.error }
    const fromTest = (fn) =>
      function (...args) {
        if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) fn(...args)
      }
    console.log = fromTest(quiet.log)
    console.warn = fromTest(quiet.warn)
    console.error = fromTest(quiet.error)
    const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
    const app = await boot()
    try {
      app.frame({
        type: 'identity',
        state: 'ready',
        me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
      })
      await app.settle(1300) // the splash's least time
      const mods = await modules(app)
      const good = frames()
      sendAll(app, good)
      await app.settle(20)
      mods.chat.filesPage.showFilesPage(mods.state.rooms.get(ROOM))
      const panes = []
      for (const tab of SETTINGS) {
        mods.events.emit('open-settings', { tab })
        const panel = document.querySelector('#view-settings .set-panel')
        if (panel && panel.childNodes.length > 0) panes.push(tab)
      }
      mods.router.go('main')
      // the call's board, which hears the room's 'canvas' frames and the live ones
      const session = mods.call.canvas.openCanvas({
        roomId: ROOM,
        boardId: CALL,
        me: { key: ME, name: 'Ana', look: 1 },
        who,
        people: () => [ME, BO],
        members: () => []
      })
      document.body.append(session.element)
      session.show?.()
      app.frame(good.canvas)
      await app.settle(20)
      await app.settle(20)

      // The control: good records draw with nothing reported, so what fails later is the data's
      // doing and not the fake DOM's
      const controlThrown = await drawEverything(app, mods)
      for (const [name, target] of Object.entries(DIRECT)) {
        try {
          const out = target.draw(mods, target.good, mods)
          if ('node' in out && !isNode(out.node)) {
            t.fail(name + ' draws no element from a good record')
          }
        } catch (err) {
          controlThrown.push(err)
        }
      }
      for (const draw of Object.values(PANELS)) {
        try {
          draw(mods)
        } catch (err) {
          controlThrown.push(err)
        }
      }
      await app.settle(20)
      t.alike(
        [...controlThrown, ...app.uncaught, ...app.reported].map(String),
        [],
        'good records draw everywhere with nothing thrown or reported'
      )
      t.ok(
        document.querySelectorAll('#pane-chat .bubble').length >= 5,
        'the room shows its messages'
      )
      t.ok(
        panes.length === SETTINGS.length,
        'the settings panes were built, to hear their frames: ' + panes.join(', ')
      )
      t.ok(
        session.element.querySelector('[data-id="n1"]'),
        "the call's board drew the room's elements"
      )

      let inputs = 0
      let failures = 0
      // Each kind of failure once (its message and where it threw), with the first seed and
      // step that gave it
      const distinct = new Set()
      const fail = (message) => {
        failures++
        const lines = message.split('\n')
        const kind = lines[0].replace(/^seed \d+, step \d+: /, '') + ' ' + (lines[1] || '').trim()
        if (distinct.has(kind) || distinct.size >= 30) return
        distinct.add(kind)
        t.fail(lines.slice(0, 3).join(' | '))
      }
      const goodFrames = Object.entries(good)
      for (const seed of SEEDS) {
        const r = random(seed)
        for (let step = 0; step < RUNS; step++) {
          const where = `seed ${seed}, step ${step}`
          // 1. A hostile frame the real way in, then every panel drawn from what it left
          const [kind, template] = r.pick(goodFrames)
          const frame = mutate(template, r, { json: true, rate: 0.3 })
          if (frame && typeof frame === 'object' && !Array.isArray(frame)) {
            frame.type = template.type
          }
          const before = app.uncaught.length
          try {
            app.frame(frame)
          } catch (err) {
            fail(`${where}: a ${kind} frame threw out of the pipe: ${err.message}`)
          }
          const thrown = await drawEverything(app, mods)
          for (const err of thrown) {
            fail(`${where}: drawing after a ${kind} frame threw: ${err.stack}`)
          }
          for (const name of Object.keys(PANELS)) {
            let drawn = null
            try {
              drawn = PANELS[name](mods)
            } catch (err) {
              fail(`${where}: the ${name} panel threw after a ${kind} frame: ${err.stack}`)
            }
            if (drawn !== null && !isNode(drawn)) {
              fail(`${where}: the ${name} panel gave no element`)
            } else if (
              drawn &&
              drawn.childNodes.length === 0 &&
              name !== 'breakout' &&
              name !== 'round'
            ) {
              fail(`${where}: the ${name} panel is blank after a ${kind} frame`)
            }
          }
          inputs++

          // The AI worker's frames too (Settings → Notes & AI, every AI panel)
          if (r.chance(0.2) && app.ipc.ai) {
            const status = {
              t: 'status',
              asr: { model: 'whisper-base', downloaded: ['whisper-base'], size: 1e8 },
              llm: { model: 'qwen3-1.7b', downloaded: [], size: 1e9 },
              memory: 16e9
            }
            const aiFrame = mutate(
              r.chance(0.5)
                ? status
                : { t: 'progress', kind: 'llm', percentage: 40, downloaded: 4e8, total: 1e9 },
              r,
              { json: true, rate: 0.35 }
            )
            try {
              app.ipc.ai(new TextEncoder().encode(JSON.stringify(aiFrame)))
            } catch (err) {
              fail(`${where}: an AI worker frame threw out of the pipe: ${err.message}`)
            }
          }

          // 2. A hostile record straight into a function that draws one, with values no frame
          // carries too (a getter that throws, a Proxy)
          const [name, target] = r.pick(Object.entries(DIRECT))
          const value = mutate(target.good, r, { json: r.chance(0.5), rate: 0.35 })
          try {
            const out = target.draw(mods, value, mods)
            if ('node' in out && !isNode(out.node)) fail(`${where}: ${name} returned no element`)
            if (out.panel && out.panel.childNodes.length === 0) {
              fail(`${where}: ${name} left its panel blank`)
            }
          } catch (err) {
            fail(`${where}: ${name} threw: ${err.stack}`)
          }
          inputs++
          await app.settle(1)
          for (const err of app.uncaught.slice(before)) {
            fail(
              `${where}: an uncaught error after a ${kind} frame / ${name}: ${err?.stack || err}`
            )
          }
        }

        // 3. After each seed's storm, good records draw again: the room is still there, a new
        // message shows, and the panels have their content back
        sendAll(app, good)
        const fresh = messageOf(100 + seed, { text: 'Still here after seed ' + seed })
        app.frame({ type: 'messages', roomId: ROOM, messages: [fresh] })
        await app.settle(10)
        const shown = [...document.querySelectorAll('#pane-chat .bubble')].some((bubble) =>
          bubble.textContent.includes(fresh.text)
        )
        if (!shown) fail(`seed ${seed}: a good message no longer shows after the storm`)
        if (!document.querySelector('#sidebar .room-row')) {
          fail(`seed ${seed}: the room list is gone`)
        }
        // the board still draws a good element, and its view is a place, not NaN
        const board = liveBoard()
        if (board) {
          const id = 'ok-' + seed
          board.load([{ id, data: { type: 'rect', x: 0, y: 0, w: 10, h: 10 }, at: 9e12 }])
          await app.settle(10)
          if (!board.element.querySelector(`[data-id="${id}"]`)) {
            fail(`seed ${seed}: the board stopped drawing`)
          }
          const world = board.element.querySelector('.cv__world')
          if (/NaN|Infinity/.test(world?.getAttribute('transform') || '')) {
            fail(`seed ${seed}: the board's view went to ${world.getAttribute('transform')}`)
          }
        }
        // the call's board drew the room's good elements again, the real way in
        if (!session.element.querySelector('[data-id="n1"]')) {
          fail(`seed ${seed}: the call's board no longer draws the room's elements`)
        }
        // and no dialog was left up behind a veil
        if (document.querySelector('.modal-overlay')) fail(`seed ${seed}: a dialog stayed up`)
      }
      t.is(failures, 0, `${inputs} hostile inputs over ${SEEDS.length} seeds, no error escaped`)
      t.comment(`${app.reported.length} kinds of error reported (each once), none escaped`)
      if (env.FUZZ_VERBOSE) {
        for (const err of app.reported) {
          t.comment(
            String(err?.stack || err)
              .split('\n')
              .slice(0, 3)
              .join(' | ')
          )
        }
      }
    } finally {
      Object.assign(console, quiet)
      app.close()
    }
  }
)
