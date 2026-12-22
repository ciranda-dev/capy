const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn, spawnSync } = require('child_process')
const { EventEmitter } = require('events')

const E2E = path.join(__dirname, '..')
const SCENARIOS = path.join(E2E, 'scenarios')
const HARNESS = path.join(__dirname, 'harness.js')
const GRACE = 60000
const SNAP_BIN = process.env.CAPY_E2E_SNAP_BIN || ''
const SNAP_NAME = process.env.CAPY_E2E_SNAP || 'capy'
const FLATPAK_APP = process.env.CAPY_E2E_FLATPAK_APP || ''
const FLATPAK_ID = process.env.CAPY_E2E_FLATPAK || 'dev.ciranda.Capy'

const children = new Set()

main().then(
  (ok) => process.exit(ok ? 0 : 1),
  (err) => {
    console.error(err)
    stopAll()
    process.exit(1)
  }
)

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopAll()
    process.exit(130)
  })
}

async function main() {
  const args = process.argv.slice(2)
  const appArg = args.find((arg) => fs.existsSync(path.join(arg, 'electron', 'main.js')))
  const which = args.filter((arg) => arg !== appArg)
  if (which.length === 0) {
    console.log('usage: e2e/run.sh <scenario...|all> [appDir]\nscenarios: ' + names().join(', '))
    return false
  }
  const appDir = path.resolve(appArg || path.join(E2E, '..'))
  const list = which.flatMap((name) => (name === 'all' ? names() : [name]))
  for (const name of list) {
    if (!fs.existsSync(path.join(SCENARIOS, name + '.js'))) {
      console.log(`no scenario "${name}" (scenarios: ${names().join(', ')})`)
      return false
    }
  }
  fixtures()
  const results = []
  for (const name of list) results.push(await runScenario(name, appDir))
  if (list.length > 1) table(results)
  return results.every((r) => r.ok)
}

function names() {
  return fs
    .readdirSync(SCENARIOS)
    .filter((file) => file.endsWith('.js'))
    .map((file) => file.slice(0, -3))
    .map((name) => ({ name, order: require(path.join(SCENARIOS, name)).order ?? 100 }))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    .map((s) => s.name)
}

function fixtures() {
  const made = spawnSync(process.execPath, [path.join(E2E, 'fixtures', 'make.js')], {
    stdio: 'inherit',
    env: cleanEnv()
  })
  if (made.status !== 0) throw new Error('e2e/fixtures/make.js failed')
}

async function runScenario(name, appDir) {
  const scenario = require(path.join(SCENARIOS, name))
  const started = Date.now()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `capy-e2e-${name}-`))
  const shared = path.join(work, 'shared')
  fs.mkdirSync(shared)
  const tag = Math.random().toString(36).slice(2, 6)
  const plan = (scenario.plan || []).map((step) => [].concat(step))
  const people = [...new Set(rolesOf(plan).map(personOf))]
  console.log(`\n== ${name} (work dir ${work}, tag ${tag})`)

  const extras = []
  const ctx = {
    name,
    work,
    shared,
    app: appDir,
    tag,
    flags: [], // more flags for electron/main.js; each must be declared to paparam
    env: {},
    log: (...parts) => console.log(`[${name}] ` + parts.join(' ')),
    spawn(label, command, args = [], opts = {}) {
      const child = start(
        label,
        command,
        args,
        { cwd: appDir, ...opts, env: { ...cleanEnv(), ...opts.env } },
        work
      )
      extras.push(child)
      return child
    },
    line(child, regex, ms = 30000) {
      return waitLine(child, regex, ms)
    }
  }

  const results = []
  let ok = true
  try {
    if (scenario.before) await scenario.before(ctx)
    const timeout = (scenario.timeout || 300000) + GRACE
    const run = (role) =>
      typeof role !== 'string'
        ? untilShared(shared, role.until, timeout)
        : runRole(role, {
            appDir,
            work,
            shared,
            env: {
              CAPY_E2E_SCENARIO: name,
              CAPY_E2E_TAG: tag,
              CAPY_E2E_SLOT: String(people.indexOf(personOf(role))),
              CAPY_E2E_SLOTS: String(people.length),
              CAPY_E2E_FLAGS: JSON.stringify(ctx.flags),
              ...ctx.env
            },
            timeout
          })
    for (const step of plan) {
      const runs = step.map((entry) => (Array.isArray(entry) ? runChain(entry, run) : run(entry)))
      const done = (await Promise.all(runs)).flat()
      results.push(...done)
      if (done.some((r) => !r.ok)) {
        ok = false
        break
      }
    }
  } catch (err) {
    ok = false
    console.log(`[${name}] FAIL ${err.stack || err}`)
  } finally {
    try {
      if (scenario.after) await scenario.after(ctx)
    } catch (err) {
      console.log(`[${name}] FAIL in after: ${err.message}`)
      ok = false
    }
    for (const child of extras) stop(child)
  }
  const roles = rolesOf(plan)
  ok = ok && roles.every((role) => results.find((r) => r.role === role && r.ok))
  const seconds = Math.round((Date.now() - started) / 1000)
  const summary = roles
    .map((role) => {
      const r = results.find((x) => x.role === role)
      return r
        ? `${role} ${r.ok ? 'PASS' : 'FAIL'} ${r.passes}/${r.passes + r.fails}`
        : `${role} not run`
    })
    .join(', ')
  console.log(`== ${name}: ${ok ? 'PASS' : 'FAIL'} in ${seconds}s (${summary})`)
  if (!ok) console.log(`   logs and screenshots: ${work}`)
  return { name, ok, seconds, summary }
}

async function runChain(roles, run) {
  const results = []
  for (const role of roles) {
    const result = await run(role)
    if (!result) continue
    results.push(result)
    if (!result.ok) break
  }
  return results
}

function rolesOf(plan) {
  return plan.flat(2).filter((entry) => typeof entry === 'string')
}

function untilShared(shared, name, ms) {
  const file = path.join(shared, name)
  const started = Date.now()
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      if (!fs.existsSync(file) && Date.now() - started < ms) return
      clearInterval(timer)
      resolve(null)
    }, 250)
  })
}

function runRole(role, { appDir, work, shared, env, timeout }) {
  const storage = path.join(work, personOf(role))
  fs.mkdirSync(storage, { recursive: true })
  const electron = path.join(appDir, 'node_modules', '.bin', 'electron')
  const [command, args, app] = FLATPAK_APP
    ? flatpakLaunch(role, storage, shared, work, env)
    : SNAP_BIN
      ? snapLaunch(role, storage, shared)
      : [electron, [HARNESS, role, storage, shared], appDir]
  const child = start(
    role,
    command,
    args,
    {
      cwd: appDir,
      env: { ...cleanEnv(), CAPY_E2E_APP: app, CAPY_E2E_RUNNER: String(process.pid), ...env }
    },
    work
  )
  const result = { role, ok: false, passes: 0, fails: 0 }
  child.lines.on('line', (line) => {
    if (!line.startsWith(`[${role}] `)) return
    console.log(line)
    if (line.startsWith(`[${role}] PASS `)) result.passes++
    if (line.startsWith(`[${role}] FAIL `)) result.fails++
    if (line.startsWith(`[${role}] RESULT: PASS`)) result.ok = true
  })
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      console.log(`[${role}] FAIL still running after ${Math.round(timeout / 1000)}s: killed`)
      result.ok = false
      stop(child)
    }, timeout)
    child.on('exit', () => {
      clearTimeout(timer)
      children.delete(child)
      resolve(result)
    })
  })
}

function snapLaunch(role, storage, shared) {
  const script = [
    'chain="$SNAP/snap/command-chain/desktop-launch"',
    '[ -x "$chain" ] || chain=',
    'exec $chain "$CAPY_E2E_SNAP_BIN" --no-sandbox "$0" "$1" "$2"'
  ].join('; ')
  return [
    'snap',
    ['run', '--shell', SNAP_NAME, '-c', script, role, storage, shared],
    `/snap/${SNAP_NAME}/current/resources/app`
  ]
}

function flatpakLaunch(role, storage, shared, work, env) {
  const app = `/app/lib/${FLATPAK_ID}/resources/app`
  const vars = Object.entries({ ...env, CAPY_E2E_APP: app })
    .filter(([key]) => key.startsWith('CAPY_'))
    .map(([key, value]) => `--env=${key}=${value}`)
  return [
    'flatpak',
    [
      'run',
      '--user',
      `--app-path=${FLATPAK_APP}`,
      `--filesystem=${path.join(E2E, '..')}:ro`,
      `--filesystem=${work}`,
      ...vars,
      FLATPAK_ID,
      role,
      storage,
      shared
    ],
    app
  ]
}

function start(label, command, args, opts, work) {
  const child = spawn(command, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] })
  const log = fs.createWriteStream(path.join(work, label + '.log'))
  child.lines = new EventEmitter()
  child.lines.setMaxListeners(50)
  child.seen = []
  for (const stream of [child.stdout, child.stderr]) {
    let rest = ''
    stream.on('data', (data) => {
      log.write(data)
      const parts = (rest + data.toString()).split('\n')
      rest = parts.pop()
      for (const line of parts) {
        child.seen.push(line)
        if (child.seen.length > 2000) child.seen.shift()
        child.lines.emit('line', line)
      }
    })
  }
  child.on('exit', () => log.end())
  children.add(child)
  return child
}

function waitLine(child, regex, ms) {
  const seen = child.seen.map((line) => regex.exec(line)).find(Boolean)
  if (seen) return Promise.resolve(seen)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.lines.off('line', onLine)
      reject(new Error(`no line matching ${regex} in ${Math.round(ms / 1000)}s`))
    }, ms)
    function onLine(line) {
      const match = regex.exec(line)
      if (!match) return
      clearTimeout(timer)
      child.lines.off('line', onLine)
      resolve(match)
    }
    child.lines.on('line', onLine)
  })
}

function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  child.kill('SIGTERM')
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }, 5000).unref()
}

function stopAll() {
  for (const child of children) stop(child)
}

function table(results) {
  console.log('\nscenario'.padEnd(23) + 'result  time')
  for (const r of results) {
    console.log(r.name.padEnd(22) + (r.ok ? 'PASS' : 'FAIL').padEnd(8) + r.seconds + 's')
  }
  const passed = results.filter((r) => r.ok).length
  console.log(`${passed}/${results.length} passed`)
}

function personOf(role) {
  return role.replace(/(-.*|\d+)$/, '')
}

// Never as Node: a VS Code terminal exports ELECTRON_RUN_AS_NODE=1
function cleanEnv() {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}
