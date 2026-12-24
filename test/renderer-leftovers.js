const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

test(
  'a test run that was killed leaves no copy of the renderer once the next one boots, a live one keeps its own',
  { skip: isBare },
  async (t) => {
    const fs = require('fs')
    const path = require('path')
    const { spawn } = require('child_process')
    const { once } = require('events')
    const tmp = await t.tmp()
    const boot = JSON.stringify(path.join(__dirname, 'helpers', 'boot-app.js'))
    const run = (then) => {
      const child = spawn(
        process.execPath,
        [
          '-e',
          `require(${boot}).boot().then(${then}, (err) => { console.error(err); process.exit(1) })`
        ],
        {
          env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp },
          stdio: ['ignore', 'pipe', 'inherit']
        }
      )
      t.teardown(() => child.kill('SIGKILL'))
      return child
    }

    const booted = (child) =>
      new Promise((resolve) => {
        let said = ''
        child.stdout.on('data', (data) => {
          said += data
          if (said.includes('booted')) resolve(true)
        })
        child.once('exit', () => resolve(false))
      })
    const folder = (child) => 'capy-renderer-run-' + child.pid

    const live = run("() => console.log('booted')")
    t.ok(await booted(live), 'a run boots')
    t.alike(fs.readdirSync(tmp), [folder(live)], 'from a copy in its own temp folder')
    // started second, its folder usually lists after the live one's: a sweep that stops early shows
    const killed = run("() => console.log('booted')")
    t.ok(await booted(killed), 'another run boots meanwhile')
    t.alike(fs.readdirSync(tmp).sort(), [folder(live), folder(killed)].sort(), 'each keeps its own')
    killed.kill('SIGKILL')
    if (killed.exitCode === null && killed.signalCode === null) await once(killed, 'exit')

    const next = run('(app) => { app.close(); process.exit(0) }')
    const [code] = await once(next, 'exit')
    t.is(code, 0, 'the next run exits cleanly')
    t.alike(
      fs.readdirSync(tmp),
      [folder(live)],
      'the dead run’s copy and the next one’s are gone, the live one’s stays'
    )
    live.kill('SIGKILL')
    if (live.exitCode === null && live.signalCode === null) await once(live, 'exit')
  }
)

test('every boot of a run shares one copy of the dictionaries', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  t.teardown(() => {
    console.log = quiet
  })
  const first = await boot()
  const words = (await first.load('js/i18n/es.js')).default
  first.close()
  const second = await boot()
  t.teardown(() => second.close())
  t.is((await second.load('js/i18n/es.js')).default, words, 'Spanish is read once for both')
})
