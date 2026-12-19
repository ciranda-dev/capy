// The update that restarts by itself: an update ready for a while restarts at a safe moment, after
// a 60 s countdown with Restart now and Not now. The schedule's times are shortened through
// electron/autoupdate.js's test hook (seconds for the two hours, the countdown and the hour Not now
// puts off), which also gives the idle time and a ready update's status in place of the worker's (a
// dev build never updates), and the version a restart by itself went to (the strip after it). The
// window's card is told the update is ready as the worker tells it. Checked: the ready card's foot
// with a time; Settings → About's plan; nothing restarts during a call, and a card that says it
// restarts after it; the countdown once the call is over and the person is idle; Not now three
// times, then no Not now; a call that starts in the countdown stops it; the apply is then asked for
// (main's pear:applyUpdate, answered here) through the card's own Restart now; the rail's ring; and
// the strip "Updated to … while you were away" after a reload. Pictures in dark, light and Arabic.
const path = require('path')
const { ipcMain } = require('electron')
const { sleep } = require('../lib/page')

const WORKER = '/workers/main.js'
const appDir = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
const { version } = require(path.join(appDir, 'package.json'))

const READY = {
  state: 'ready',
  next: '99.0.5',
  staged: true,
  place: { kind: 'app', writable: true, path: '/Applications/Capy.app' },
  held: null,
  error: null
}
const QUICK = { readyFor: 1000, countdown: 8000, postpone: 3000 }

module.exports = {
  order: 66,
  plan: [['a']],
  timeout: 400000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Auto ${h.tag}`)
      const room = `Sprint ${h.tag}`
      await h.createRoom(room)
      const autoUpdate = require(path.join(appDir, 'electron', 'autoupdate.js'))

      // The apply is counted, not done, as main's own handler would start it
      let applied = 0
      ipcMain.removeHandler('pear:applyUpdate')
      ipcMain.handle('pear:applyUpdate', () => {
        autoUpdate.applying()
        return ++applied
      })
      ipcMain.removeHandler('app:afterUpdate')
      ipcMain.handle('app:afterUpdate', () => true)

      const worker = (message) => {
        const text = typeof message === 'string' ? message : JSON.stringify(message)
        h.win.webContents.send('pear:worker:ipc:' + WORKER, Buffer.from(text))
      }
      const ready = async () => {
        worker('updating') // a fresh card: no restart under way
        worker({ type: 'update-version', version: '99.0.5' })
        worker('updated')
        await h.expect(() => document.querySelector('.side__update--ready'), 'the ready card')
      }
      const callState = (state) =>
        h.js(async (value) => (await import('./js/events.js')).emit('call-state', value), state)
      const inCall = () => callState({ roomId: 'room', name: room })
      const text = (selector) =>
        h.js((sel) => document.querySelector(sel)?.textContent?.trim() || null, selector)
      const counting = () => document.querySelector('.side__update--soon:not([hidden])')
      const shoot = async (name) => {
        await sleep(800)
        h.log('shot ' + (await h.shot(name)))
      }
      const notNow = async (label) => {
        await h.clickSelector('.side__update-notnow')
        await h.expect(() => !document.querySelector('.side__update--soon'), label)
      }

      // ---- 1 · Ready, left alone: the foot says when it restarts by itself, About says the plan
      await ready()
      autoUpdate.test({
        timings: { ...QUICK, readyFor: 60 * 60 * 1000 },
        status: READY,
        idle: 600,
        hidden: false
      })
      await h.expect(() => document.querySelector('.side__update-auto'), 'the foot')
      const foot = await text('.side__update-auto')
      h.check(
        /^Left alone, it restarts by itself at a quiet moment after \d/.test(foot || ''),
        `the foot says a time (${foot})`
      )
      await shoot('1-ready-foot')
      await h.js(async () =>
        (await import('./js/events.js')).emit('open-settings', { tab: 'about' })
      )
      await h.expect(
        () => document.querySelector('[data-fact="auto"]'),
        'About: Restarts by itself'
      )
      const plan = await text('[data-fact="auto"] .update-facts__auto')
      h.check(/^At a quiet moment after \d/.test(plan || ''), `About: the plan (${plan})`)
      const hint = await text('[data-fact="auto"] .update-facts__hint')
      h.check(/never in a call/.test(hint || ''), 'About: the hint')
      await shoot('1b-about')
      await h.js(async () => (await import('./js/router.js')).go('main'))
      await h.expect(() => document.querySelector('.side__update--ready'), 'back to the card')

      // ---- 2 · The two hours pass during a call: nothing restarts, the card says after the call
      await inCall()
      autoUpdate.test({ timings: QUICK, status: READY, idle: 600, hidden: false })
      await h.expect(
        () => document.querySelector('.side__update--call .side__update-title'),
        'the in-call card'
      )
      await sleep(3000)
      h.check(
        (await text('.side__update--call .side__update-title')) === 'Restarts after your call',
        'Restarts after your call'
      )
      h.check(await h.js(() => !document.querySelector('.side__update-wait')), 'no switch')
      h.check((await text('.side__update-anyway')) === 'Restart now anyway', 'Restart now anyway')
      h.check(!(await h.js(counting)), 'no countdown during a call')
      h.check(applied === 0, 'nothing restarted during the call')
      await shoot('2-after-your-call')

      // ---- 3 · The call is over and the person idle, but a file is still being written into
      // the stores (the worker's { type: 'uploads' }, workers/lib/busy.js): it waits for it.
      // The frame is the worker's, handed to main as its pipe would
      const uploads = (count) =>
        autoUpdate.onWorkerData(
          Buffer.from(JSON.stringify({ type: 'uploads', count, kinds: count ? ['upload'] : [] }))
        )
      uploads(1)
      await callState(null)
      await sleep(4000)
      h.check(!(await h.js(counting)), 'no countdown while a file uploads')
      h.check(applied === 0, 'nothing restarted during the upload')
      // Then the upload is done: the countdown
      uploads(0)
      await h.expect(counting, 'the countdown appears', { ms: 10000 })
      h.check(
        (await text('.side__update--soon .side__update-title')) === 'Restarting to update',
        'its title'
      )
      const left = await text('.side__update-left')
      h.check(/^0:0\d$/.test(left || ''), `the seconds in m:ss (${left})`)
      h.check(
        (await text('.side__update--soon .side__update-body')) ===
          'What you are writing stays through the restart.',
        'what you are writing stays'
      )
      h.check(
        await h.js(
          () =>
            document.activeElement === document.body ||
            !document.activeElement?.closest('.side__update')
        ),
        'it takes no focus'
      )
      await shoot('3-countdown')

      // ---- 4 · Not now three times, then no more Not now
      await notNow('Not now: the countdown goes')
      const off = await text('.side__update-auto')
      h.check(/^Put off: not before \d/.test(off || ''), `the foot says put off (${off})`)
      h.check(applied === 0, 'Not now kept it from restarting')
      await h.expect(counting, 'the countdown comes back', { ms: 10000 })
      await notNow('Not now, twice')
      await h.expect(counting, 'the third offer', { ms: 10000 })
      h.check(
        (await text('.side__update--soon .side__update-body')) ===
          'What you are writing stays through the restart. Not now works once more.',
        'Not now works once more'
      )
      await notNow('Not now, three times')
      await h.expect(counting, 'the countdown after three Not nows', { ms: 10000 })
      h.check(await h.js(() => !document.querySelector('.side__update-notnow')), 'no Not now')
      h.check(
        /^Put off three times, so this one goes ahead/.test(
          (await text('.side__update--soon .side__update-body')) || ''
        ),
        'it says it goes ahead'
      )
      await shoot('4-no-not-now')

      // ---- 5 · A call that starts in the countdown stops it; then it runs out: the apply
      await inCall()
      await h.expect(() => !document.querySelector('.side__update--soon'), 'a call stops it')
      h.check(
        (await text('.side__update--call .side__update-title')) === 'Restarts after your call',
        'it restarts after the call'
      )
      await sleep(2000)
      h.check(applied === 0, 'nothing restarted under the call')
      await callState(null)
      await h.expect(counting, 'counting again after the call', { ms: 10000 })
      for (let i = 0; i < 20 && applied === 0; i++) await sleep(1000)
      h.check(applied === 1, `the apply was asked for once (${applied})`)
      await h.expect(
        () => document.querySelector('.side__update-now')?.textContent === 'Restarting…',
        'the card says it restarts'
      )

      // ---- 6 · Light, and the rail's ring with the sidebar collapsed
      await h.js(async () => (await import('./js/settings.js')).set('theme', 'light'))
      await ready()
      autoUpdate.test({ timings: { ...QUICK, countdown: 60000 }, status: READY, idle: 600 })
      await h.expect(counting, 'the countdown, light', { ms: 10000 })
      await sleep(5000)
      await shoot('6-countdown-light')
      await h.click('Collapse sidebar')
      await h.expect(
        () => document.querySelector('.rail__update .update-chip__ring'),
        'the rail ring'
      )
      const ring = await h.js(() =>
        document.querySelector('.rail__update')?.getAttribute('aria-label')
      )
      h.check(/^Restarting to update, \d:\d\d$/.test(ring || ''), `the ring's label (${ring})`)
      await shoot('6b-rail-ring-light')
      await h.click('Expand sidebar')

      // ---- 7 · Arabic, dark, after a restart by itself: the strip, once, and the countdown
      autoUpdate.test({ timings: { ...QUICK, countdown: 60000 }, came: { version } })
      await h.js(async () => {
        const settings = await import('./js/settings.js')
        settings.set('theme', 'dark')
        settings.set('language', 'ar')
        settings.set('languageAuto', false)
        try {
          localStorage.removeItem('capy:auto-updated-seen')
        } catch {}
        window.location.reload() // a page loaded after the restart (the language applies in place)
      })
      await sleep(3000)
      await h.expect(() => document.documentElement.dir === 'rtl', 'Arabic, right to left', {
        ms: 30000
      })
      await h.expect(() => document.querySelector('.come-over--updated'), 'the strip after it', {
        ms: 30000
      })
      const strip = await text('.come-over--updated .report-strip__text')
      h.check((strip || '').includes('v' + version), `the strip names the version (${strip})`)
      await ready()
      autoUpdate.test({
        timings: { ...QUICK, countdown: 60000 },
        status: READY,
        idle: 600,
        hidden: false
      })
      await h.expect(counting, 'the countdown, Arabic', { ms: 10000 })
      await sleep(5000)
      await shoot('7-countdown-ar')
      await h.clickSelector('.come-over--updated .report-strip__close')
      await h.expect(() => !document.querySelector('.come-over--updated'), 'Dismiss')
      // Back to English for whoever runs next on this storage
      await h.js(async () => {
        const settings = await import('./js/settings.js')
        settings.set('language', 'en')
      })
    }
  }
}
