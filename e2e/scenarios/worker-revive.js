// The worker comes back by itself: ana's worker is killed outright (SIGKILL, as a native crash or
// the system taking its memory would end it: nothing in it runs). Main starts it again after a
// second (electron/revive.js); the window says "Reconnecting…", loads again once the new worker
// booted and attaches to it, and says "Capy reconnected". Nothing is lost: her room and its
// messages are there, the new worker runs on the same storage (the old process was gone before it
// opened it), and a message she writes then reaches bruno, whose app never stopped. What she was
// typing when it stopped is back in the composer.
const { execFileSync } = require('child_process')
const pair = require('../lib/pair')

const ROOM = (h) => `Revive ${h.tag}`
const BEFORE = 'Written before the worker stopped'
const AFTER = 'Written after it came back'
const DRAFT = 'Typed, not sent, when the worker stopped' // it comes back in the composer
const INPUT = '#pane-chat form.composer textarea.composer__input'
const STRIP = '#worker-strip'

// The pid of this app's main worker: a child of this Electron process running workers/main.js
function workerPid() {
  try {
    const out = execFileSync('pgrep', ['-P', String(process.pid), '-f', 'workers/main.js'])
    return Number(String(out).trim().split('\n')[0]) || null
  } catch {
    return null
  }
}

module.exports = {
  order: 37,
  plan: [['a', 'b']],
  timeout: 360000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.sendMessage(BEFORE)
      await h.untilFile('b-got-before', 120000)

      // half a message in the composer, as the worker stops
      await h.js(
        (sel, text) => {
          const input = document.querySelector(sel)
          input.value = text
          input.dispatchEvent(new window.Event('input', { bubbles: true }))
        },
        INPUT,
        DRAFT
      )
      const first = await h.poll(() => workerPid(), 'the main worker’s pid', 10000)
      h.log('killing the worker, pid ' + first)
      process.kill(first, 'SIGKILL')

      await h.expect(
        (sel) => {
          const strip = document.querySelector(sel)
          return !strip.hidden && strip.dataset.state === 'reconnecting'
        },
        'the window says it is reconnecting',
        { ms: 15000, args: [STRIP] }
      )
      await h.expect(
        (sel) => {
          const strip = document.querySelector(sel)
          return !strip.hidden && strip.dataset.state === 'reconnected'
        },
        'it loaded again on the new worker and says "Capy reconnected"',
        { ms: 60000, every: 100, args: [STRIP] }
      )
      const second = workerPid()
      h.check(second && second !== first, `a new worker runs (pid ${second}, was ${first})`)
      // The strip shows as the page loads and the splash goes once the worker says who uses the
      // device, a few ms later: well under the 1.2 s a first start holds it
      await h.expect(
        () => document.getElementById('splash').classList.contains('splash--hidden'),
        'no splash to wait for',
        { ms: 1000, every: 20 }
      )

      await h.openRoom(ROOM(h))
      await h.expectMessage(BEFORE, 60000)
      await h.expect(
        (sel, text) => document.querySelector(sel)?.value === text,
        'what she was typing is back in the composer',
        { ms: 15000, args: [INPUT, DRAFT] }
      )
      await h.js((sel) => {
        const input = document.querySelector(sel)
        input.value = ''
        input.dispatchEvent(new window.Event('input', { bubbles: true }))
      }, INPUT)
      await pair.online(h)
      await h.sendMessage(AFTER)
      await h.untilFile('b-got-after', 180000)
      h.check(true, 'bruno has what she wrote on the new worker')
      await h.expect((sel) => document.querySelector(sel).hidden, 'the strip goes by itself', {
        ms: 10000,
        args: [STRIP]
      })
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.expectMessage(BEFORE, 120000)
      h.signal('b-got-before')
      await h.expectMessage(AFTER, 180000)
      h.signal('b-got-after')
    }
  }
}
