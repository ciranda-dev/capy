// The sidebar's update card: downloading with its percent,
// ready with the versions, ready during a call (it waits and never restarts by itself), and the
// "Update" chip beside the logo after Later. The worker's messages are sent to the window from
// main, as the worker writes them ('updating', update-progress, update-version, 'updated'); the
// call's state is the call view's own event. The layout doesn't move: the peers line and the
// user card keep their boxes in every state, and so does the logo row.
const { ipcMain } = require('electron')
const { sleep } = require('../lib/page')

const WORKER = '/workers/main.js'

module.exports = {
  order: 64,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Update ${h.tag}`)
      await h.createRoom(`Sprint ${h.tag}`)

      // A restart is counted, not done: the apply and the relaunch are answered here
      let applied = 0
      ipcMain.removeHandler('pear:applyUpdate')
      // hold: the apply stays open until the test lets it fail
      let hold = false
      let fail = null
      ipcMain.handle('pear:applyUpdate', () => {
        ++applied
        return hold ? new Promise((resolve) => (fail = resolve)) : applied
      })
      ipcMain.removeHandler('app:afterUpdate')
      ipcMain.handle('app:afterUpdate', () => true)

      const worker = (message) => {
        const text = typeof message === 'string' ? message : JSON.stringify(message)
        h.win.webContents.send('pear:worker:ipc:' + WORKER, Buffer.from(text))
      }
      const callState = (state) =>
        h.js(async (value) => (await import('./js/events.js')).emit('call-state', value), state)
      // The window's picture trails the page a little: it is taken a moment after
      const shoot = async (name) => {
        await sleep(800)
        h.log('shot ' + (await h.shot(name)))
      }
      const box = (selector) =>
        h.js((sel) => {
          const node = document.querySelector(sel)
          if (!node || node.hidden) return null
          const rect = node.getBoundingClientRect()
          return [rect.x, rect.y, rect.width, rect.height].map((n) => Math.round(n * 10) / 10)
        }, selector)
      const same = (a, b) => !!a && !!b && a.every((n, i) => Math.abs(n - b[i]) < 0.6)
      const text = (selector) =>
        h.js((sel) => document.querySelector(sel)?.textContent?.trim() || null, selector)

      const fixed = {
        status: await box('.side__status'),
        me: await box('.side__me'),
        top: await box('.side__top')
      }
      const fixedNow = async (label) => {
        const now = {
          status: await box('.side__status'),
          me: await box('.side__me'),
          top: await box('.side__top')
        }
        for (const part of ['status', 'me', 'top']) {
          h.check(same(fixed[part], now[part]), `${label}: the ${part} keeps its box`)
        }
      }
      const card = '.side__update:not(.side__update--nudge):not([hidden])'

      // ---- 1 · Downloading: the percent in mono, the bar, and the chat stays usable
      worker('updating')
      await h.expect(
        (sel) => document.querySelector(sel + '.side__update--down .side__update-bar.is-unknown'),
        'an indeterminate bar before any percent',
        { args: [card] }
      )
      worker({
        type: 'update-progress',
        percent: 62,
        bytes: 372e6,
        total: 600e6,
        speed: 1.3e6,
        left: 190,
        peers: 2
      })
      await h.expect(
        () => document.querySelector('.side__update-pct')?.textContent === '62%',
        'the percent'
      )
      h.check((await text('.side__update-title')) === 'Downloading update', 'its title')
      h.check(
        (await text('.side__update-detail')) ===
          '372 MB of about 600 MB · 1.3 MB/s · about 3 min left',
        'the bytes of the whole, the speed and the time left, as the worker measured them'
      )
      h.check(
        (await h.js(() =>
          document.querySelector('.side__update-bar').getAttribute('aria-valuetext')
        )) === '372 MB of about 600 MB · 1.3 MB/s · about 3 min left',
        'and the progress bar says them too'
      )
      h.check(
        (await h.js(() =>
          document.querySelector('.side__update-bar').getAttribute('aria-valuenow')
        )) === '62',
        'the progress bar says 62'
      )
      h.check(
        (await h.js(() => document.querySelector('.side__update-bar > span').style.width)) ===
          '62%',
        'the bar is filled to 62%'
      )
      h.check(
        (await h.js(() => document.querySelector('.side__search-input')?.disabled)) === false,
        'the app stays usable while it downloads'
      )
      await fixedNow('downloading')
      await shoot('1-downloading')

      // ---- 2 · Ready: from the current version to the new one
      worker({ type: 'update-version', version: '99.0.4' })
      worker('updated')
      await h.expect(() => document.querySelector('.side__update--ready'), 'the ready card')
      h.check((await text('.side__update-title')) === 'Update ready', 'Update ready')
      const versions = await text('.side__update-ver')
      h.check(/^v\d.* → v99\.0\.4$/.test(versions || ''), `the versions (${versions})`)
      h.check((await text('.side__update-now')) === 'Restart now', 'Restart now')
      h.check((await text('.side__update-later')) === 'Later', 'Later')
      await fixedNow('ready')
      await shoot('2-ready')

      // ---- 3 · Ready during a call: it waits; nothing restarts it
      await callState({ roomId: 'room', name: `Sprint ${h.tag}` })
      await h.expect(
        () => document.querySelector('.side__update--call'),
        'the card waits for the call'
      )
      h.check((await text('.side__update-title')) === 'Update after your call', 'its title')
      h.check((await text('.side__update-ver')) === 'v99.0.4 ready', 'v99.0.4 ready')
      h.check(
        (await text('.side__update-body')) ===
          `Restarting now would drop you from Sprint ${h.tag}.`,
        'it names the call'
      )
      h.check(
        (await h.js(() =>
          document.querySelector('.side__update-wait').getAttribute('aria-checked')
        )) === 'false',
        "restarting after the call is the person's choice, off to begin with"
      )
      await h.clickSelector('.side__update-wait')
      await h.expect(
        () => document.querySelector('.side__update-wait[aria-checked="true"]'),
        'the choice on'
      )
      h.check(
        (await text('.side__update-wait')) === 'Restarts when the call ends',
        'the mockup bar'
      )
      await fixedNow('in a call')
      await shoot('3-in-call')
      h.check(applied === 0, 'nothing restarted during the call')
      // Leaving: it restarts after a moment, by the person's choice, not at once
      await callState(null)
      await h.expect(
        () => document.querySelector('.side__update-now')?.textContent === 'Restarting…',
        'the card says it restarts'
      )
      h.check(applied === 0, 'not at the very moment the call ends')
      // Later takes the restart back
      await h.clickSelector('.side__update-later')

      // ---- 4 · After Later: the card is gone and the chip stays beside the logo
      await h.expect(
        () => document.querySelector('.update-chip:not(.rail__update):not([hidden])'),
        'the chip'
      )
      h.check((await box(card)) === null, 'the card is gone')
      h.check((await text('.update-chip:not(.rail__update)')) === 'Update', 'the chip says Update')
      await fixedNow('after Later')
      await shoot('4-chip')
      await sleep(6500)
      h.check(applied === 0, 'Later kept it from restarting')
      // In a call the chip doesn't restart: it brings the card back
      await callState({ roomId: 'room', name: `Sprint ${h.tag}` })
      await h.clickSelector('.update-chip:not(.rail__update)')
      await h.expect(() => document.querySelector('.side__update--call'), 'the card back in a call')
      h.check(applied === 0, 'the chip did not restart a call')
      await callState(null)
      await h.clickSelector('.side__update-later')
      await h.expect(
        () => document.querySelector('.update-chip:not(.rail__update):not([hidden])'),
        'the chip again'
      )
      // Out of a call, the chip restarts
      await h.clickSelector('.update-chip:not(.rail__update)')
      await h.poll(() => applied === 1, 'the chip restarts')
      // A newer download: the card is the downloading one again
      worker('updating')
      await h.expect(() => document.querySelector('.side__update--down'), 'a new download')

      // The light theme, and the rail, which keeps just the dot
      worker('updated')
      await h.expect(() => document.querySelector('.side__update--ready'), 'ready again')

      // While Restart applies, Restart and Later are both off; they come back if it fails
      hold = true
      await h.clickSelector('.side__update-now')
      await h.poll(() => applied === 2, 'Restart asked for the update')
      await h.expect(
        () =>
          document.querySelector('.side__update-now')?.disabled &&
          document.querySelector('.side__update-later')?.disabled,
        'both buttons off while it applies'
      )
      h.check((await text('.side__update-now')) === 'Restarting…', 'the card says it restarts')
      h.check((await box(card)) !== null, 'the card is still there halfway')
      fail({ ok: false, reason: 'timeout', message: 'timeout', retryAt: Date.now() + 300000 })
      await h.expect(() => document.querySelector('.side__update--problem'), 'the failed card')
      worker({ type: 'update-status', state: 'ready', next: '99.0.5' })
      await h.expect(() => {
        const now = document.querySelector('.side__update--ready .side__update-now')
        const later = document.querySelector('.side__update--ready .side__update-later')
        return now && later && !now.disabled && !later.disabled
      }, 'both buttons are back once it failed')
      hold = false
      await h.js(() => (document.documentElement.dataset.theme = 'light'))
      await shoot('5-light')
      await h.js(() => (document.documentElement.dataset.theme = 'dark'))
      await h.clickSelector('.side__toggle')
      await h.expect(
        () => document.querySelector('.rail__update:not([hidden])')?.offsetWidth > 0,
        'the dot in the rail'
      )
      h.check((await text('.rail__update')) === null, 'the rail shows a dot, no word')
      await shoot('6-rail')
    }
  }
}
