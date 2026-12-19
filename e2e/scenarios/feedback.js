// Feedback and bug reports: the runner starts the team's inbox (scripts/feedback-inbox.js under
// node, on the public DHT) and points the app at it with --feedback-key. From the app: feedback,
// then a bug report with a screenshot, both Delivered; a renderer error brings up "Something went
// wrong. Send a report?" and its Send delivers the error report. With the inbox stopped a report
// waits ("Waiting to send"), and goes once it's back. In a secure room nothing is captured, no
// strip shows and captureWindow() gives null. The inbox, read with its own list and show, holds the
// four reports, opened and redacted: none has the 24 words, keys, room ids, invites, room names,
// message text, paths or names, and they're sealed on disk. The bug report's preview shows the
// network's summary (status, NAT, counters, failure codes) and the inbox opens it the same, with no
// address and no key of the device's. No window makes a web request.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const flows = require('../lib/flows')
const { watchRequests } = require('../lib/net')

const ROOM = (h) => `Feedback room ${h.tag}`
const SECURE = (h) => `Secret plans ${h.tag}`
const NAME = (h) => `Ana ${h.tag}`
const SECRET = 'The launch code is pineapple seventeen'
const PLANTED = '/Users/e2e-person/Documents/private-notes.txt'
const KEY_LINE = /Feedback key \(package\.json#capy\.feedbackKey\): (\S+)/

let watcher = null

module.exports = {
  order: 50,
  plan: [['a']],
  timeout: 600000,
  speech: false,
  // The renderer errors this scenario throws on purpose
  ignoreErrors: [/Boom in /],

  async before(ctx) {
    const dir = path.join(ctx.work, 'inbox')
    const start = async (label) => {
      const child = ctx.spawn(label, process.execPath, [
        'scripts/feedback-inbox.js',
        '--storage',
        dir
      ])
      const [, key] = await ctx.line(child, KEY_LINE, 60000)
      await ctx.line(child, /Listening/, 60000)
      return { child, key }
    }
    let inbox = await start('inbox')
    ctx.log('inbox listening at ' + inbox.key.slice(0, 12) + '…')
    ctx.flags.push('--feedback-key', inbox.key)
    ctx.env.CAPY_E2E_INBOX = dir
    ctx.env.CAPY_E2E_NODE = process.execPath

    // The role stops and starts the inbox with signal files: inbox-stop → inbox-stopped,
    // inbox-start → inbox-started (holding the key it listens on again)
    const has = (name) => fs.existsSync(path.join(ctx.shared, name))
    const signal = (name, text = '') => {
      const file = path.join(ctx.shared, name)
      fs.writeFileSync(file + '.tmp', text)
      fs.renameSync(file + '.tmp', file)
    }
    let busy = false
    watcher = setInterval(async () => {
      if (busy) return
      busy = true
      try {
        if (has('inbox-stop') && !has('inbox-stopped')) {
          const child = inbox.child
          const gone = new Promise((resolve) =>
            child.exitCode !== null || child.signalCode !== null
              ? resolve()
              : child.once('exit', resolve)
          )
          child.kill('SIGTERM')
          await gone
          ctx.log('inbox stopped')
          signal('inbox-stopped')
        }
        if (has('inbox-start') && !has('inbox-started')) {
          inbox = await start('inbox-again')
          ctx.log('inbox listening again')
          signal('inbox-started', inbox.key)
        }
      } catch (err) {
        ctx.log('FAIL the inbox: ' + err.message)
      } finally {
        busy = false
      }
    }, 200)
  },

  after() {
    clearInterval(watcher)
  },

  roles: {
    async a(h) {
      const net = watchRequests()
      const flagKey = JSON.parse(process.env.CAPY_E2E_FLAGS)[1]
      const words = await h.signUp(NAME(h))
      const me = (await h.waitMessage('identity', (m) => m.me?.name)).me
      await h.createRoom(ROOM(h))
      await h.sendMessage(SECRET)
      const invite = await h.inviteOf(ROOM(h))
      await h.waitMessage(
        'feedback-reports',
        (m) => m.ready,
        30000,
        'the worker to have the inbox key'
      )
      await flows.openSettings(h, 'Help & feedback')

      // Feedback, with a secret pasted in: the preview already shows it redacted
      await h.click('Write')
      await h.type('dialog.report textarea', `Love it! My invite is ${invite} and my key ${me.key}`)
      await h.expect(
        (secret) => {
          const json = document.querySelector('dialog.report pre.report__json')?.textContent || ''
          return json.includes('[invite]') && json.includes('[key]') && !json.includes(secret)
        },
        'the preview shows the feedback redacted',
        { args: [invite] }
      )
      const feedback = await send(h, 'feedback')
      await delivered(h, feedback, 'Feedback')

      // A bug report, with a screenshot of the window
      await h.click('Report')
      await h.type(
        'dialog.report .report__field:nth-of-type(1) textarea',
        `It froze after I pasted ${words.slice(0, 6).join(' ')} into ${PLANTED}`
      )
      await h.type('dialog.report .report__field:nth-of-type(2) textarea', 'It goes on')
      await h.click('Add a screenshot of Capy', { within: 'dialog.report' })
      await h.expect(
        () => {
          const img = document.querySelector('dialog.report img.report__thumb')
          return img && !img.hidden && img.src.startsWith('data:image/jpeg;base64,')
        },
        'the screenshot is in the bug report',
        30000
      )
      await h.until(
        () =>
          /"screenshot": "<image\/jpeg, \d+ KB>"/.test(
            document.querySelector('dialog.report pre.report__json')?.textContent
          ) &&
          document.querySelector('dialog.report pre.report__json')?.textContent.includes('[words]'),
        'the preview with the screenshot and the words redacted'
      )
      const preview = await h.expect(() => {
        const json = document.querySelector('dialog.report pre.report__json')?.textContent || ''
        return /"network": \{/.test(json) ? json : null
      }, 'the preview shows the network’s summary')
      const summary = JSON.parse(preview).diagnostics.network
      h.log('network in the report:', JSON.stringify({ ...summary, connections: undefined }))
      await h.focus() // a window in front paints, so the shot shows the preview as it is
      await h.js(() => {
        const pre = document.querySelector('dialog.report pre.report__json')
        const lines = pre.textContent.split('\n')
        const at = lines.findIndex((line) => line.includes('"network"'))
        pre.scrollIntoView({ block: 'center' })
        pre.scrollTop = (pre.scrollHeight / lines.length) * at
      })
      await h.sleep(800)
      await h.shot('bug-network')
      h.check(
        ['checking', 'open', 'good', 'limited', 'offline'].includes(summary.status) &&
          typeof summary.firewalled === 'boolean' &&
          typeof summary.randomized === 'boolean' &&
          Number.isInteger(summary.connections.direct) &&
          Array.isArray(summary.connections.failures),
        'with its status, NAT, counts and failures'
      )
      const bug = await send(h, 'bug')
      await delivered(h, bug, 'Bug report')

      // A renderer error: the strip, and its Send
      await throwError(h, `Boom in ${ROOM(h)} for ${NAME(h)} at ${PLANTED} with ${me.key}`)
      await h.expect(() => {
        const strip = document.getElementById('report-strip')
        return (
          strip &&
          !strip.hidden &&
          strip.querySelector('.report-strip__text')?.textContent ===
            'Something went wrong. Send a report?'
        )
      }, 'the strip asks "Something went wrong. Send a report?"')
      const from = h.worker.messages.length
      await h.click('Send', { within: '#report-strip' })
      const error = await h.poll(
        () => h.worker.messages.slice(from).find((m) => m.type === 'feedback-sent'),
        'the error report to be queued'
      )
      h.check(error.kind === 'error', 'the strip sent an error report')
      await delivered(h, error, 'Error report')

      // The inbox goes away: a report waits, and goes when it's back
      h.signal('inbox-stop')
      await h.untilFile('inbox-stopped', 60000)
      await h.click('Write')
      await h.type('dialog.report textarea', 'Sent while the inbox is away')
      const late = await send(h, 'feedback')
      await h.expect(firstReport, 'the report shows "Waiting to send"', {
        args: ['Feedback', 'Waiting to send']
      })
      await h.sleep(15000) // the outbox tries the inbox and fails, at least once
      h.check(
        status(h, late.id) === 'queued' && (await h.js(firstReport, 'Feedback', 'Waiting to send')),
        'it still waits while the inbox is away'
      )
      h.signal('inbox-start')
      const again = await h.untilFile('inbox-started', 90000)
      h.check(again === flagKey, 'the inbox is back on the same key')
      await delivered(h, late, 'Feedback', 240000)
      h.check(
        h.worker.messages
          .findLast((m) => m.type === 'feedback-reports')
          .reports.filter((r) => r.status === 'delivered').length === 4,
        'all four reports delivered'
      )

      // A secure room: nothing captured, no strip, no screenshot
      await flows.backToRooms(h)
      await h.newRoomMenu('Create a secure room')
      await h.type('#create-name', SECURE(h))
      await h.clickSelector('.modal-dialog button[type=submit].btn--primary')
      await h.roomOpen(SECURE(h))
      await h.expect(
        () => document.documentElement.classList.contains('is-secure'),
        'the secure room is open'
      )
      const logged = await errorLog(h)
      await throwError(h, `Boom in ${SECURE(h)}, which nobody may see`)
      await h.sleep(1500) // what the strip and the log would take to hear it
      h.check((await errorLog(h)) === logged, 'nothing goes in the error log')
      h.check(await h.js(() => document.getElementById('report-strip').hidden), 'no strip shows')
      h.check(
        (await h.js(() => window.bridge.captureWindow())) === null,
        'captureWindow() gives null'
      )
      await flows.openSettings(h, 'Help & feedback')
      await h.click('Report')
      await h.expect(() => {
        const button = [...document.querySelectorAll('dialog.report button')].find(
          (b) => b.textContent.trim() === 'Add a screenshot of Capy'
        )
        const note = document.querySelector('dialog.report .report__shot .set-hint')
        return (
          button?.disabled &&
          note?.textContent === 'Screenshots are off while a secure room is open.'
        )
      }, 'the bug report offers no screenshot')
      await h.click('Cancel', { within: 'dialog.report' })

      // The inbox, read with its own list and show
      const rooms = h.worker.messages.findLast((m) => m.type === 'rooms').rooms
      const devices = await flows.ask(h, 'get-devices', {}, 'devices')
      const seen = await flows.ask(h, 'get-network', {}, 'network')
      const secrets = [
        ['the IP address', seen.ip],
        ['the DHT key', seen.dhtKey],
        ['the swarm key', seen.swarmKey],
        ['the identity key', me.key],
        ['the tag', '#' + me.tag],
        ['the name', NAME(h)],
        ['the room name', ROOM(h)],
        ['the secure room name', SECURE(h)],
        ['the invite', invite],
        ['the message', SECRET],
        ['the planted path', PLANTED],
        ['the storage path', h.storage],
        ['the home folder', os.homedir()],
        ['the user name', os.userInfo().username],
        ...rooms.map((room) => ['a room id', room.id]),
        ...rooms.filter((room) => room.invite).map((room) => ['an invite', room.invite]),
        ...devices.devices.map((device) => ['a device key', device.key]),
        ...words.slice(1).map((word, i) => ['the words', words[i] + ' ' + word])
      ]
      const inbox = readInbox(h)
      h.check(inbox.count === 4, `the inbox lists ${inbox.count} reports`)
      const kinds = inbox.reports.map((r) => r.kind).sort()
      h.check(
        JSON.stringify(kinds) === '["bug","error","feedback","feedback"]',
        'feedback ×2, a bug and an error'
      )
      const byKind = (kind) => inbox.reports.filter((r) => r.kind === kind)
      const [shown] = byKind('bug')
      h.check(
        /^<image\/jpeg, \d+ KB>$/.test(shown.screenshot) && shown.happened.includes('[words]'),
        'the bug opens with its screenshot and the words cut out'
      )
      h.check(
        JSON.stringify(shown.diagnostics?.network) === JSON.stringify(summary),
        'and the network as its preview showed it'
      )
      h.check(
        byKind('feedback').some(
          (r) => r.message.includes('[invite]') && r.message.includes('[key]')
        ),
        'the feedback opens with its invite and key cut out'
      )
      const [err] = byKind('error')
      h.check(
        ['checking', 'open', 'good', 'limited', 'offline'].includes(
          err.diagnostics?.network?.status
        ),
        'the error report carries the network’s summary too'
      )
      const boom = (err.diagnostics?.errors || []).find((e) => e.message.includes('Boom'))
      h.log('the error as the inbox has it: ' + (boom ? boom.message : '(none)'))
      h.check(
        !!boom &&
          ['[room]', '[name]', '[path]', '[key]'].every((label) => boom.message.includes(label)),
        'the error report opens with its room, name, path and key cut out'
      )
      const text = inbox.listed + '\n' + inbox.shown.join('\n')
      const leaks = secrets.filter(
        ([, value]) => value && text.toLowerCase().includes(value.toLowerCase())
      )
      h.check(
        leaks.length === 0,
        'no report holds the words, keys, ids, invites, rooms, message, paths or names' +
          (leaks.length ? ': ' + leaks.map(([what]) => what).join(', ') : '')
      )

      // Sealed at rest: in the inbox's folder and in this device's outbox
      const files = sealedFiles(path.join(process.env.CAPY_E2E_INBOX, 'reports'))
      h.check(files.length === 4, `the inbox keeps ${files.length} sealed files`)
      const outbox = findDir(h.storage, 'outbox').flatMap(sealedFiles)
      const plain = [...files, ...outbox].filter((file) => readable(file, [SECRET, invite, 'Boom']))
      h.check(plain.length === 0, 'every report on disk is sealed (no JSON, no text)')

      const web = net.web()
      h.check(
        web.length === 0,
        `no web request from any window (${net.seen.length} requests watched)` +
          (web.length ? ': ' + web.map((r) => r.url).join(', ') : '')
      )
    }
  }
}

// The dialog's Send; resolves with the worker's feedback-sent { ref, id, kind, at }
async function send(h, kind) {
  const from = h.worker.messages.length
  await h.click('Send', { within: 'dialog.report' })
  const sent = await h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === 'feedback-sent'),
    `the ${kind} to be queued`
  )
  await h.until(() => !document.querySelector('dialog.report'), 'the dialog to close')
  h.check(sent.kind === kind, `the ${kind} is queued`)
  return sent
}

// The worker says it's delivered, and "Your reports" shows it so, at the top
async function delivered(h, sent, title, ms = 120000) {
  await h.poll(() => status(h, sent.id) === 'delivered', `the ${title} to be delivered`, ms)
  await h.expect(firstReport, `${title}: Delivered`, { args: [title, 'Delivered'] })
}

function status(h, id) {
  const list = h.worker.messages.findLast((m) => m.type === 'feedback-reports')
  return list?.reports.find((r) => r.id === id)?.status
}

// In the page: the newest of "Your reports" has this title and state
function firstReport(title, state) {
  const row = document.querySelector('.report-list > .set-item')
  return (
    row?.querySelector('.set-item__name')?.textContent.trim() === title &&
    row.querySelector('.set-item__actions .chip')?.textContent.trim() === state
  )
}

// An uncaught error in the window, as a bug in a view would throw it
async function throwError(h, message) {
  await h.js((text) => {
    setTimeout(() => {
      throw new Error(text)
    }, 0)
  }, message)
}

function errorLog(h) {
  return h.js(() => localStorage.getItem('capy:errors') || '[]')
}

// `feedback-inbox.js list`, then `show` of each: { count, listed, reports, shown }
function readInbox(h) {
  const run = (...args) =>
    execFileSync(
      process.env.CAPY_E2E_NODE,
      ['scripts/feedback-inbox.js', ...args, '--storage', process.env.CAPY_E2E_INBOX],
      { cwd: appDir(), encoding: 'utf8', timeout: 30000 }
    )
  const listed = run('list')
  const lines = listed.trim().split('\n')
  const count = Number(/^(\d+) reports?$/.exec(lines[lines.length - 1])?.[1])
  const ids = lines.slice(0, -1).map((line) => line.split(' ')[0])
  const shown = ids.map((id) => run('show', id))
  return { count, listed, reports: shown.map((json) => JSON.parse(json)), shown }
}

function appDir() {
  return process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
}

function sealedFiles(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.report'))
      .map((name) => path.join(dir, name))
  } catch {
    return []
  }
}

// Directories named `name` under `root`
function findDir(root, name, depth = 6) {
  const out = []
  let entries = []
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const full = path.join(root, entry.name)
    if (entry.name === name) out.push(full)
    else if (depth > 0) out.push(...findDir(full, name, depth - 1))
  }
  return out
}

// A file a person could read: JSON, or any of these texts in it
function readable(file, texts) {
  const bytes = fs.readFileSync(file)
  const text = bytes.toString('utf8')
  try {
    JSON.parse(text)
    return true
  } catch {}
  return ['"kind"', ...texts].some((needle) => text.includes(needle))
}
