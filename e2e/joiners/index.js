const fs = require('fs')
const path = require('path')
const { performance } = require('perf_hooks')
const Corestore = require('corestore')
const Hyperswarm = require('hyperswarm')
const Room = require('capy-worker/lib/room')
const { Identity, generateWords } = require('capy-worker/lib/identity')

const NAMES = ['Bruno', 'Cris', 'Dani', 'Eva']

const [shared, storage] = process.argv.slice(2)
if (!shared || !storage) {
  console.error('usage: node e2e/joiners/index.js <shared dir> <storage dir>')
  process.exit(2)
}

const people = []

main().then(
  () => process.exit(0),
  (err) => {
    log('FAIL ' + (err.stack || err))
    signal('joiners-failed', String(err.message || err))
    process.exit(1)
  }
)

async function main() {
  const invite = (await untilFile('invite', 5 * 60000)).trim()
  for (const [i, name] of NAMES.entries()) {
    const identity = await Identity.from(generateWords())
    const store = new Corestore(path.join(storage, name))
    const swarm = new Hyperswarm()
    swarm.on('connection', (socket) => {
      socket.on('error', noop)
      if (!store.closing) store.replicate(socket)
    })
    const room = new Room(store, swarm, { invite, identity })
    await room.ready()
    await room.setProfile({ name, look: i + 1, status: '', at: Date.now(), photo: null })
    people.push({ name, identity, store, swarm, room })
    signal('joined-' + name, identity.hex)
    log(name + ' joined')
  }
  await untilFile('leave', 5 * 60000)
  await people.at(-1).room.people.leave()
  signal('left', people.at(-1).name)
  await untilFile('done', 10 * 60000)
  for (const { room, swarm, store } of people) {
    await room.close().catch(noop)
    await swarm.destroy().catch(noop)
    await store.close().catch(noop)
  }
}

async function untilFile(name, ms) {
  const end = performance.now() + ms
  while (performance.now() < end) {
    try {
      return fs.readFileSync(path.join(shared, name), 'utf8')
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
  throw new Error('no ' + name + ' signal')
}

function signal(name, content = '') {
  const file = path.join(shared, name)
  fs.writeFileSync(file + '.tmp', content)
  fs.renameSync(file + '.tmp', file)
}

function log(text) {
  console.log('[joiners] ' + text)
}

function noop() {}
