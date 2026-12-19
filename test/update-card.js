// The update card in the sidebar: every state it draws says only words, never "null" or "undefined"
// (the DOM's replaceChildren writes a null it is given as the word). The whole renderer, booted on
// the fake DOM (helpers/boot-app.js), fed the worker's frames and main's events
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const NO_WORDS = /\b(null|undefined|NaN)\b|\[object/

test(
  'should draw every state of the update card with no "null" in it',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never in Bare
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
    })
    await app.settle(1300)
    const events = await app.load('js/events.js')
    const card = document.querySelector('.side__update')
    t.ok(card, 'the card is in the sidebar')
    const parts = () =>
      [card, ...document.querySelectorAll('.update-chip')].map((one) => one.textContent).join(' | ')
    const clean = (what) => {
      t.absent(NO_WORDS.test(parts()), what + ': no null, undefined or NaN in it')
      // a text node of the word alone, the way replaceChildren(…, null) makes one
      const stray = []
      const walk = (node) => {
        for (const child of node.childNodes || []) {
          if (child.nodeType === 3 && /^(null|undefined|false)$/.test(child.textContent)) {
            stray.push(child.textContent)
          }
          walk(child)
        }
      }
      walk(card)
      t.alike(stray, [], what + ': no stray word')
    }

    // Downloading: first with nothing measured, then with what the worker measured
    app.frame('updating')
    await app.settle(10)
    t.ok(card.textContent.includes('Downloading update'))
    clean('downloading, nothing measured yet')
    app.frame({
      type: 'update-progress',
      percent: 40,
      bytes: 4e6,
      total: 1e7,
      speed: 1e6,
      peers: 2
    })
    await app.settle(10)
    clean('downloading')

    // Ready, with no restart by itself scheduled: the maintainer's card ("Update ready · v1.0.11 →
    // v1.0.12", then Restarting…), which must not say "null" under its buttons
    app.frame({ type: 'update-version', version: '1.0.12' })
    app.frame('updated')
    await app.settle(10)
    t.ok(card.textContent.includes('Update ready'))
    t.ok(card.textContent.includes('v0.0.0 → v1.0.12'), 'the versions')
    t.absent(card.querySelector('.side__update-auto'), 'no foot: nothing restarts by itself')
    clean('ready')
    // Ready with a foot: it restarts by itself at a quiet moment after a time
    events.emit('auto-update', { phase: 'waiting', dueAt: Date.now() + 3600000 })
    await app.settle(10)
    t.ok(card.querySelector('.side__update-auto'), 'the foot')
    clean('ready, with its foot')
    events.emit('auto-update', { phase: 'due', dueAt: Date.now() + 3600000 })
    await app.settle(10)
    clean('ready, put off')
    events.emit('auto-update', { phase: 'due', dueAt: 0 })
    await app.settle(10)
    clean('ready, waiting for a quiet moment')

    // The countdown, then with no Not now left
    events.emit('auto-update', {
      phase: 'countdown',
      left: 42000,
      total: 60000,
      canPostpone: true,
      postponesLeft: 1
    })
    await app.settle(10)
    t.ok(card.textContent.includes('Restarting to update'))
    clean('the countdown')
    events.emit('auto-update', { phase: 'countdown', left: 9000, total: 60000, canPostpone: false })
    await app.settle(10)
    clean('the countdown, with no Not now')

    // In a call: it waits, and once the countdown met the call it restarts after it
    events.emit('auto-update', { phase: 'waiting', dueAt: Date.now() + 3600000 })
    events.emit('call-state', { roomId: 'r'.repeat(64), name: 'Team' })
    await app.settle(10)
    t.ok(card.textContent.includes('Update after your call'))
    clean('in a call')
    events.emit('auto-update', { phase: 'countdown', left: 30000, waitingFor: 'call' })
    await app.settle(10)
    t.ok(card.textContent.includes('Restarts after your call'))
    clean('restarts after the call')
    events.emit('call-state', null)
    events.emit('auto-update', null)
    await app.settle(10)

    // Restart now: Restarting… on the button, and still nothing else under it
    app.frame('updated')
    await app.settle(10)
    const now = card.querySelector('.side__update-now')
    now.click()
    await app.settle(10)
    t.ok(card.textContent.includes('Restarting…'))
    clean('restarting')

    // Problems: an update that didn't go in, one the worker holds, one that went back
    events.emit('update', { state: 'failed', reason: 'unknown', version: '1.0.12' })
    await app.settle(10)
    t.ok(card.textContent.includes('Update didn’t go in'))
    clean('failed')
    events.emit('update', { state: 'failed', reason: 'unknown' })
    await app.settle(10)
    clean('failed, no version known')
    events.emit('update', { state: 'failed', reason: 'rolled-back', from: '1.0.12' })
    await app.settle(10)
    clean('rolled back')
    events.emit('update', { state: 'idle' })
    events.emit('update-status', { held: { reason: 'read-only', version: '1.0.12' }, place: null })
    await app.settle(10)
    clean('held')

    // Later: the chip beside the logo
    events.emit('update-status', { held: null, place: null })
    app.frame('updated')
    await app.settle(10)
    const later = card.querySelector('.side__update-later')
    if (later) later.click()
    await app.settle(10)
    clean('the chip')
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)
