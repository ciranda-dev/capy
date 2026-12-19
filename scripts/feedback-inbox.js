const DHT = require('hyperdht')
const goodbye = require('graceful-goodbye')
const fs = require('fs')
const b4a = require('b4a')
const Inbox = require('capy-worker/lib/inbox')

const args = globalThis.Bare ? globalThis.Bare.argv.slice(2) : globalThis.process.argv.slice(2)
const exit = (code) =>
  globalThis.Bare ? globalThis.Bare.exit(code) : globalThis.process.exit(code)

const flags = { storage: 'feedback-inbox', bootstrap: null, screenshot: null }
const words = []
for (let i = 0; i < args.length; i++) {
  const name = args[i].startsWith('--') ? args[i].slice(2) : null
  if (name && name in flags) flags[name] = args[++i] ?? null
  else if (name) fail('Unknown flag --' + name)
  else words.push(args[i])
}
const [command = 'run', id] = words

main().catch((err) => fail(err.message))

async function main() {
  if (command === 'run') return run()
  const inbox = new Inbox(null, flags.storage)
  if (command === 'list') {
    const reports = await inbox.list()
    for (const report of reports) {
      const when = new Date(report.receivedAt).toISOString().slice(0, 16).replace('T', ' ')
      console.log(
        report.id,
        when,
        report.kind.padEnd(8),
        (report.app || '-').padEnd(7),
        report.summary.slice(0, 60)
      )
    }
    console.log(reports.length + ' report' + (reports.length === 1 ? '' : 's'))
  } else if (command === 'show') {
    const report = id && (await inbox.show(id))
    if (!report) fail('No report ' + (id || '(give its id)'))
    const shot = report.screenshot
    if (shot) {
      if (flags.screenshot) fs.writeFileSync(flags.screenshot, b4a.from(shot.data, 'base64'))
      report.screenshot = `<${shot.type}, ${Math.round((shot.data.length * 0.75) / 1024)} KB>`
    }
    console.log(JSON.stringify(report, null, 2))
  } else {
    fail('Commands: run (the default), list, show <id>')
  }
  await inbox.close()
}

async function run() {
  const dht = new DHT(flags.bootstrap ? { bootstrap: [flags.bootstrap] } : {})
  const inbox = new Inbox(dht, flags.storage)
  inbox.on('report', ({ id, kind, bytes }) => {
    log(`${kind} ${id} (${Math.round(bytes / 1024)} KB) · ${inbox.stored.size} kept`)
  })
  goodbye(async () => {
    await inbox.close()
    await dht.destroy()
  })
  await inbox.listen()
  log('Storage: ' + flags.storage)
  log('Feedback key (package.json#capy.feedbackKey): ' + inbox.key)
  log('Listening')
}

function log(text) {
  console.log(new Date().toISOString().slice(11, 19), text)
}

function fail(message) {
  console.error(message)
  exit(1)
}
