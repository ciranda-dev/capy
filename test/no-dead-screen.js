const test = require('brittle')
const fs = require('fs')
const path = require('path')
const rescue = require('../electron/rescue')

// "Nothing may crash, freeze or leave a dead screen": the window's page that dies or hangs
// (electron/rescue.js), one view's listener that throws (renderer/js/events.js), a peer's
// record with a time Intl can't write (views/chat/format.js), and the boot's splash when app.js
// can't start (js/boot-guard.js). The renderer is plain ES modules, so its files are read and
// evaluated here with their imports handed in, as test/stickers.js does.
const JS = path.join(__dirname, '..', 'renderer', 'js')

function load(file, scope, names) {
  const source = fs
    .readFileSync(path.join(JS, file), 'utf8')
    .replace(/^import[\s\S]*?from\s+'[^']+'\s*$/gm, '')
    .replace(/^export /gm, '')
  const keys = Object.keys(scope)
  return new Function(...keys, source + '\nreturn { ' + names.join(', ') + ' }')(
    ...keys.map((key) => scope[key])
  )
}

function fakeWindow() {
  const handlers = {}
  const win = {
    destroyed: false,
    reloads: 0,
    crashes: 0,
    isDestroyed: () => win.destroyed,
    webContents: {
      on: (name, fn) => (handlers[name] = fn),
      isDestroyed: () => win.destroyed,
      reload: () => win.reloads++,
      forcefullyCrashRenderer: () => {
        win.crashes++
        handlers['render-process-gone']({}, { reason: 'killed', exitCode: 9 })
      }
    },
    emit: (name, ...args) => handlers[name]?.(...args)
  }
  return win
}

// Timers run when the test says so
function clock() {
  let time = 1000
  let timers = []
  return {
    now: () => time,
    setTimer: (fn, ms) => {
      const timer = { fn, at: time + ms }
      timers.push(timer)
      return timer
    },
    clearTimer: (timer) => (timers = timers.filter((one) => one !== timer)),
    async advance(ms) {
      time += ms
      const due = timers.filter((timer) => timer.at <= time)
      timers = timers.filter((timer) => timer.at > time)
      for (const timer of due) await timer.fn()
    }
  }
}

test('a page that dies loads again, but not in a loop', async (t) => {
  const win = fakeWindow()
  const c = clock()
  const errors = []
  rescue.watch(win, { onError: (err) => errors.push(err.message), ...c })
  for (let i = 0; i < rescue.LIMIT; i++) {
    win.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 11 })
    await c.advance(500)
  }
  t.is(win.reloads, rescue.LIMIT, 'each death loads the page again')
  win.emit('render-process-gone', {}, { reason: 'oom', exitCode: 0 })
  await c.advance(500)
  t.is(win.reloads, rescue.LIMIT, 'one too many in a short while: it stays')
  t.is(errors.length, rescue.LIMIT + 1, 'every death is in the error log')
  t.ok(errors.at(-1).includes('too often'))
  await c.advance(rescue.WITHIN)
  win.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 11 })
  await c.advance(500)
  t.is(win.reloads, rescue.LIMIT + 1, 'a while later it loads again')
})

test('a page that dies while the app quits, or exits cleanly, is left alone', async (t) => {
  const win = fakeWindow()
  const c = clock()
  let closing = false
  rescue.watch(win, { onError: () => {}, closing: () => closing, ...c })
  win.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 })
  closing = true
  win.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 11 })
  await c.advance(500)
  t.is(win.reloads, 0)
  const gone = fakeWindow()
  rescue.watch(gone, { onError: () => {}, ...c })
  gone.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 11 })
  gone.destroyed = true // the window closed before the reload
  await c.advance(500)
  t.is(gone.reloads, 0, 'no reload on a destroyed window')
})

test('a page that hangs asks, and reloads only when asked to', async (t) => {
  const c = clock()
  const asked = []
  const win = fakeWindow()
  let answer = false
  rescue.watch(win, {
    onError: () => {},
    ask: (w) => {
      asked.push(w)
      return Promise.resolve(answer)
    },
    ...c
  })
  win.emit('unresponsive')
  win.emit('responsive')
  await c.advance(rescue.HANG_MS)
  t.is(asked.length, 0, 'a page that answers again in time is not asked about')
  win.emit('unresponsive')
  await c.advance(rescue.HANG_MS)
  t.is(asked.length, 1, 'still hung: the dialog')
  t.is(win.crashes, 0, 'Wait leaves it')
  answer = true
  win.emit('unresponsive')
  await c.advance(rescue.HANG_MS)
  t.is(win.crashes, 1, 'Reload ends the hung page')
  await c.advance(500)
  t.is(win.reloads, 1, 'and loads it again')
})

test('a dialog that fails is in the error log, and nothing throws', async (t) => {
  const c = clock()
  const errors = []
  const win = fakeWindow()
  rescue.watch(win, {
    onError: (err) => errors.push(err.message),
    ask: () => Promise.reject(new Error('no dialog')),
    ...c
  })
  win.emit('unresponsive')
  await c.advance(rescue.HANG_MS)
  t.ok(errors.includes('no dialog'))
  t.is(win.crashes, 0)
})

test('one listener that throws or rejects never stops the others', async (t) => {
  const reported = []
  const events = load('events.js', { report: (err) => reported.push(err.message) }, ['on', 'emit'])
  const heard = []
  events.on('x', () => {
    throw new Error('first')
  })
  events.on('x', () => Promise.reject(new Error('second')))
  events.on('x', (value) => heard.push(value))
  t.execution(() => events.emit('x', 1), 'emit does not throw')
  t.alike(heard, [1], 'the last listener still heard it')
  await new Promise((resolve) => setImmediate(resolve))
  t.alike(reported, ['first', 'second'], 'both failures reported')
  const off = events.on('y', () => heard.push('y'))
  off()
  events.emit('y')
  t.alike(heard, [1], 'off still works')
})

test('a time Intl cannot write is an empty label, never a throw', (t) => {
  const format = load(
    'views/chat/format.js',
    {
      t: (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (all, k) => vars[k]) : text),
      liveWords: (build) => build(), // js/i18n.js's tables in one language here
      lang: 'en',
      clockLocale: 'en',
      capital: (s) => s
    },
    ['timeOf', 'dayLabel', 'shortWhen', 'sinceOf', 'sameDay']
  )
  for (const bad of [NaN, undefined, null, 'soon', Infinity, 9e15, {}]) {
    t.is(format.timeOf(bad), '', 'timeOf ' + String(bad))
    t.is(format.dayLabel(bad), '', 'dayLabel ' + String(bad))
    t.is(format.shortWhen(bad), '', 'shortWhen ' + String(bad))
    t.is(format.sinceOf(bad), '', 'sinceOf ' + String(bad))
  }
  const now = Date.now()
  t.ok(format.timeOf(now).length > 0, 'a real time still has its label')
  t.is(format.dayLabel(now), 'Today')
  t.is(format.shortWhen(now, now), 'now')
})

test('the boot has a last word when app.js cannot start', (t) => {
  const html = fs.readFileSync(path.join(JS, '..', 'index.html'), 'utf8')
  const guard = html.indexOf('src="js/boot-guard.js"')
  const app = html.indexOf('src="app.js"')
  t.ok(guard !== -1 && guard < app, 'boot-guard.js is loaded, as a classic script, before app.js')
  t.ok(
    fs.readFileSync(path.join(JS, '..', 'app.js'), 'utf8').includes('window.capyStarted = true'),
    'app.js says it started'
  )
  // The guard on a page whose app.js never ran, and on one where it did
  for (const started of [false, true]) {
    const listeners = {}
    const splash = { classes: new Set(), classList: { add: (c) => splash.classes.add(c) } }
    const status = { textContent: '' }
    const window = {
      capyStarted: started,
      addEventListener: (name, fn) => (listeners[name] = fn)
    }
    const document = { getElementById: (id) => (id === 'splash' ? splash : status) }
    const source = fs
      .readFileSync(path.join(JS, 'boot-guard.js'), 'utf8')
      .replace("import('./i18n.js')", 'Promise.reject(new Error("no modules"))')
    new Function('window', 'document', source)(window, document)
    listeners.load()
    t.is(splash.classes.has('splash--error'), !started, 'the splash error: ' + !started)
    t.is(status.textContent.length > 0, !started)
  }
})
