const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { createLog, diagnostics, BURST, LINE } = require('../electron/log')

test('the log keeps redacted lines with their time, in a ring of two files', async (t) => {
  const dir = path.join(await t.tmp(), 'logs')
  const log = createLog(dir, { now: () => Date.UTC(2026, 9, 23, 10, 0, 0), max: 2000 })
  const key = 'ab'.repeat(32)
  log.write(`worker could not start (locked): ${key} at 10.1.2.3 in /Users/lia/Library/Capy`)
  const first = fs.readFileSync(log.file, 'utf8')
  t.ok(first.startsWith('2026-10-23T10:00:00.000Z worker could not start (locked):'))
  t.absent(first.includes(key), 'no key')
  t.absent(first.includes('10.1.2.3'), 'no address')
  t.absent(first.includes('lia'), 'no path')
  t.is(fs.statSync(log.file).mode & 0o777, 0o600, 'only this user reads it')

  for (let i = 0; i < 40; i++) log.write('line ' + i + ' ' + 'z'.repeat(40))
  t.ok(fs.existsSync(path.join(dir, 'main.old.log')), 'the older half moved aside')
  const both = fs.statSync(log.file).size + fs.statSync(path.join(dir, 'main.old.log')).size
  t.ok(both <= 2000, 'never more than the ring holds')
  const tail = log.tail(5)
  t.is(tail.length, 5)
  t.ok(tail[4].includes('line 39'), 'the newest last')
  t.ok(log.tail().length > 5, 'both files are read')

  log.write('one\nline\twith ' + 'q '.repeat(LINE))
  const last = log.tail(1)[0]
  t.absent(last.includes('\n'))
  t.ok(last.length <= LINE + 30, 'cut short')
})

test("the worker's stderr is kept a burst a minute, what's left out counted", async (t) => {
  let now = 0
  const log = createLog(await t.tmp(), { now: () => now })
  log.stderr('first\r\nsecond\n\n')
  for (let i = 0; i < BURST + 5; i++) log.stderr('again ' + i)
  let lines = log.tail(500)
  t.ok(lines[0].endsWith('worker stderr: first'))
  t.ok(lines[1].endsWith('worker stderr: second'))
  t.is(lines.length, BURST, 'a burst at most')
  now = 61000
  log.stderr('later')
  lines = log.tail(2)
  t.ok(lines[0].endsWith(`worker stderr: ${BURST + 7 - BURST} more lines left out`))
  t.ok(lines[1].endsWith('worker stderr: later'))
})

test('a log with nowhere to go, or a folder that fails, never throws', async (t) => {
  const none = createLog(null)
  t.execution(() => none.write('x'))
  t.alike(none.tail(), [])
  const file = path.join(await t.tmp(), 'a-file')
  fs.writeFileSync(file, '')
  const broken = createLog(path.join(file, 'logs')) // a folder under a file can't be made
  t.execution(() => broken.write('x'))
  t.alike(broken.tail(), [])
})

test('diagnostics are the versions, then the log', (t) => {
  const text = diagnostics(
    {
      version: '1.0.11',
      platform: 'win32',
      release: '10.0.26100',
      arch: 'x64',
      electron: '40.0.0',
      chrome: '140',
      node: '22',
      packaged: true
    },
    ['a', 'b']
  )
  t.is(
    text,
    'Capy 1.0.11\nwin32 10.0.26100 (x64)\nElectron 40.0.0 · Chromium 140 · Node 22\npackaged\n\na\nb'
  )
  t.ok(diagnostics({ packaged: false }, []).includes('dev'))
})
