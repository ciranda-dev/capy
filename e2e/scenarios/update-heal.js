// Updates that never need a reinstall, the window's part: the sidebar's card for an update the
// worker holds because of where the app is (a Mac app on its disk image: "Move to Applications",
// never during a call), for a Restart that didn't go in (the reason in plain words and when Capy
// tries again by itself, then the update offered again once the worker says it can go), and
// Settings → About's Updates box (this version, where the app is and whether it can update itself
// there, the last check, the update's peers, the progress, the last error). The worker's messages
// are sent to the window from main as the worker writes them; the apply and the move are answered
// here, so nothing is swapped or moved. Nothing moves in the sidebar while the card changes, and
// the facts keep their boxes as values arrive. And a download that stopped: the card and About say
// in plain words what the worker does about it, asking nothing, and the error log gets one entry of
// numbers.
const { ipcMain } = require('electron')
const { sleep } = require('../lib/page')

const WORKER = '/workers/main.js'

module.exports = {
  order: 65,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await h.signUp(`Heal ${h.tag}`)
      await h.createRoom(`Heal ${h.tag}`)
      // The worker's own status first (a dev build: no app path), so it can't land on ours later
      const own = await h.waitMessage('update-status', (m) => m.place, 30000)
      h.check(own.place.kind === 'dev', 'the worker says this is a development build')

      let applied = 0
      let moved = 0
      const retryAt = Date.now() + 5 * 60 * 1000
      ipcMain.removeHandler('pear:applyUpdate')
      ipcMain.handle('pear:applyUpdate', () => {
        applied++
        return { ok: false, reason: 'timeout', message: 'timeout', retryAt }
      })
      ipcMain.removeHandler('app:afterUpdate')
      ipcMain.handle('app:afterUpdate', () => true)
      ipcMain.removeHandler('app:move-app')
      ipcMain.handle('app:move-app', () => {
        moved++
        return { ok: false, reason: 'permission' }
      })

      const worker = (message) => {
        const text = typeof message === 'string' ? message : JSON.stringify(message)
        h.win.webContents.send('pear:worker:ipc:' + WORKER, Buffer.from(text))
      }
      const callState = (state) =>
        h.js(async (value) => (await import('./js/events.js')).emit('call-state', value), state)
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
      const fixed = { status: await box('.side__status'), me: await box('.side__me') }
      const fixedNow = async (label) => {
        for (const part of ['status', 'me']) {
          const now = await box(part === 'status' ? '.side__status' : '.side__me')
          h.check(same(fixed[part], now), `${label}: the ${part} keeps its box`)
        }
      }

      const mac = {
        path: '/Volumes/Capy 99.0.7/Capy.app',
        kind: 'app',
        writable: false,
        reason: 'disk-image'
      }
      const base = {
        version: '99.0.7',
        place: mac,
        state: 'idle',
        next: null,
        progress: null,
        checkedAt: Date.now() - 60000,
        nextCheckAt: null,
        peers: 2,
        peersAt: Date.now(),
        failures: 0,
        retryAt: null,
        error: null,
        held: null
      }

      // ---- 1 · Held where it is: the app runs from its disk image, so the card says to move it
      worker({ type: 'update-status', ...base, held: { reason: 'disk-image', version: '99.0.8' } })
      await h.expect(() => document.querySelector('.side__update--problem'), 'the held card')
      h.check((await text('.side__update-title')) === 'Update waiting', 'Update waiting')
      h.check((await text('.side__update-ver')) === 'v99.0.8', 'the version that waits')
      const held = await text('.side__update-body')
      h.check(
        held ===
          'Capy is running from its disk image, which can’t be changed. Move Capy to Applications so it can update itself.',
        `why, and what fixes it (${held})`
      )
      h.check((await text('.side__update-now')) === 'Move to Applications', 'the move button')
      await fixedNow('held')
      h.check(
        await h.js(() => {
          const card = document.querySelector('.side__update').getBoundingClientRect()
          return [...document.querySelectorAll('.side__update-actions .btn')].every(
            (b) => b.getBoundingClientRect().right <= card.right - 8
          )
        }),
        'the buttons stay inside the card'
      )
      await shoot('1-held')

      // Never during a call
      await callState({ roomId: 'room', name: `Heal ${h.tag}` })
      await h.expect(
        () => document.querySelector('.side__update-now')?.disabled === true,
        'no move in a call'
      )
      h.check((await text('.side__update-later')) === 'Later', 'Later')
      await callState(null)
      await h.expect(
        () => document.querySelector('.side__update-now')?.disabled === false,
        'the move once the call is over'
      )
      await h.clickSelector('.side__update-now')
      await h.poll(() => moved === 1, 'the move asked of main')
      await h.expect(
        () =>
          /Capy couldn’t move itself/.test(
            document.querySelector('.side__update-body')?.textContent
          ),
        'a move that failed says so'
      )
      await h.clickSelector('.side__update-later')
      await h.expect(
        () => !document.querySelector('.side__update:not(.side__update--nudge):not([hidden])'),
        'Later puts it away'
      )

      // ---- 2 · A Restart that didn't go in: the reason, and the next try is Capy's
      worker({ type: 'update-status', ...base, place: { ...mac, writable: true, reason: null } })
      worker('updating')
      worker({ type: 'update-version', version: '99.0.8' })
      worker('updated')
      await h.expect(() => document.querySelector('.side__update--ready'), 'the ready card')
      await h.clickSelector('.side__update-now')
      await h.expect(() => document.querySelector('.side__update--problem'), 'the failed card')
      h.check(applied === 1, 'Restart asked for the update once')
      h.check((await text('.side__update-title')) === 'Update didn’t go in', 'its title')
      const failed = await text('.side__update-body')
      h.check(
        /^The update took too long to go in\. Capy tries again by itself at .+\.$/.test(
          failed || ''
        ),
        `the reason and when it tries again (${failed})`
      )
      h.check(
        (await h.js(() => !document.querySelector('.side__update--problem .btn--primary'))) ===
          true,
        'no button to send anyone away: it heals itself'
      )
      await fixedNow('failed')
      await shoot('2-failed')

      // The worker tried again and the update can go in: Restart is offered again
      worker({ type: 'update-status', ...base, state: 'ready', next: '99.0.8' })
      await h.expect(() => document.querySelector('.side__update--ready'), 'ready again')
      h.check((await text('.side__update-now')) === 'Restart now', 'Restart now again')

      // ---- 3 · Settings → About: the Updates box
      await settings.open('About')
      await sleep(1500) // the worker answers the tab's own question first
      const facts = (name) =>
        h.js(
          (n) =>
            document.querySelector(`.update-facts__value[data-fact="${n}"]`)?.textContent.trim(),
          name
        )
      const rows = () =>
        h.js(() =>
          [...document.querySelectorAll('.update-facts__row')].map((row) => {
            const r = row.getBoundingClientRect()
            return [Math.round(r.y), Math.round(r.height)]
          })
        )
      worker({
        type: 'update-status',
        ...base,
        place: { ...mac, path: '/Applications/Capy.app', writable: true, reason: null },
        state: 'updating',
        next: '99.0.8',
        progress: { percent: 42, bytes: 1, total: 2, speed: 0, peers: 2 }
      })
      await h.expect(
        () =>
          document
            .querySelector('[data-fact="place"]')
            ?.textContent.includes('Can update itself here'),
        'where it is, and that it can update itself there'
      )
      h.check(
        (await facts('version')) === 'v' + (await h.js(() => window.bridge.pkg().version)),
        'this version'
      )
      h.check((await facts('peers')) === 'Connected to 2 peers', 'the update’s peers')
      h.check((await facts('progress')) === 'Downloading v99.0.8 · 42%', 'the progress')
      h.check((await facts('error')) === 'None', 'no error yet')
      h.check(/^\d{1,2}:\d{2}/.test((await facts('check')) || ''), 'the last check, as a time')
      const before = await rows()
      await shoot('3-about')

      // Then it can't: the disk image, the move, the error, peers gone
      worker({
        type: 'update-status',
        ...base,
        state: 'failed',
        peers: 0,
        error: { reason: 'read-only', message: 'EROFS', at: Date.now(), during: 'apply' },
        retryAt
      })
      await h.expect(
        () =>
          document.querySelector('.update-facts__move:not([hidden])')?.textContent ===
          'Move to Applications',
        'the move in the box'
      )
      h.check(
        /^Capy is running from its disk image, which can’t be changed\./.test(
          (await facts('place'))
            .replace(/\u200E/g, '')
            .replace('/Volumes/Capy 99.0.7/Capy.app', '')
            .trim()
        ),
        'why it can’t update itself there'
      )
      h.check(
        (await h.js(() => document.querySelector('.set-hero__meta')?.textContent.trim())) ===
          'Update failed',
        'the header says what the worker says'
      )
      h.check(/^None now · last seen at /.test((await facts('peers')) || ''), 'peers gone')
      h.check(
        /· Capy is on a disk that can’t be written to\.$/.test((await facts('error')) || ''),
        'the last error'
      )
      const after = await rows()
      // eight rows, with "Restarts by itself" under the place
      h.check(
        before.length === 8 && before.slice(0, 2).every((r, i) => r[0] === after[i][0]),
        'the rows above the place keep their place'
      )
      await shoot('4-about-cannot')
      await h.js(() => (document.documentElement.dataset.theme = 'light'))
      await shoot('5-about-light')
      await h.js(() => (document.documentElement.dataset.theme = 'dark'))

      // ---- 4 · A download that stopped: what the worker does, in words, asking nothing
      const stalled = (stall) => ({
        type: 'update-status',
        ...base,
        place: { ...mac, path: '/Applications/Capy.app', writable: true, reason: null },
        state: 'updating',
        next: '99.0.8',
        progress: { percent: 91, bytes: 1, total: 2, speed: 0, peers: 2 },
        stall: {
          stalled: false,
          since: null,
          step: null,
          retryAt: null,
          round: 0,
          last: null,
          ...stall
        }
      })
      worker(stalled({}))
      await h.expect(
        () => document.querySelector('[data-fact="stall"]')?.textContent.trim() === 'None',
        'no stall yet'
      )
      const calm = await rows()
      worker(stalled({ stalled: true, since: Date.now() - 130000, step: 'peers' }))
      await h.expect(
        () =>
          document.querySelector('[data-fact="stall"]')?.textContent.trim() ===
          'Still downloading: looking for peers again…',
        'About says it looks for peers again'
      )
      h.check(
        (await facts('progress')) === 'Still downloading: looking for peers again…',
        'and so does the progress'
      )
      h.check(
        await h.js(() => !!document.querySelector('.update-facts__value--warn[data-fact="stall"]')),
        'marked as something going on'
      )
      const during = await rows()
      h.check(
        calm.every((r, i) => r[0] === during[i][0] && r[1] === during[i][1]),
        'the rows keep their boxes'
      )
      h.check(
        !(await h.js(() =>
          [...document.querySelectorAll('.set-main button')].some((b) =>
            /try again|retry/i.test(b.textContent)
          )
        )),
        'nothing to press'
      )
      await shoot('6-about-stall')
      worker(
        stalled({
          last: { at: Date.now(), since: Date.now() - 200000, seconds: 200, worked: 'updater' }
        })
      )
      await h.expect(
        () =>
          /^\d{1,2}:\d{2}.* · stopped for 3 min, then picked up where it stopped$/.test(
            document.querySelector('[data-fact="stall"]')?.textContent.trim() || ''
          ),
        'About shows the last stall and what got it going'
      )

      // The card, in the sidebar: the same bar, its note says what's going on
      await settings.close()
      worker('updating')
      worker({ type: 'update-progress', percent: 91, bytes: 900, total: 1000, speed: 0, peers: 2 })
      await h.expect(
        () => document.querySelector('.side__update-note')?.textContent.trim().length > 0,
        'the download card'
      )
      const card = await box('.side__update')
      worker(stalled({ stalled: true, since: Date.now() - 130000, step: 'updater' }))
      await h.expect(
        () =>
          document.querySelector('.side__update-note')?.textContent.trim() ===
          'Still downloading: picking up where it stopped…',
        'the card says it picks up where it stopped'
      )
      h.check(
        (await text('.side__update-pct')) === '91%' && same(card, await box('.side__update')),
        'the bar and the card keep their place'
      )
      await fixedNow('stalled')
      await shoot('7-card-stall')
      worker(stalled({ stalled: true, since: Date.now() - 600000, retryAt: Date.now() + 300000 }))
      await h.expect(
        () =>
          /^Still downloading: trying again at \d{1,2}:\d{2}/.test(
            document.querySelector('.side__update-note')?.textContent.trim() || ''
          ),
        'the card says when it tries again'
      )
      worker(stalled({}))
      await h.expect(
        () =>
          document.querySelector('.side__update-note')?.textContent.trim() ===
          'You can keep chatting while it finishes.',
        'back to the usual note once bytes come'
      )
      // One entry in the error log, numbers only
      worker({
        type: 'update-stall',
        at: Date.now(),
        seconds: 212,
        peers: 2,
        bytes: 141000000,
        steps: ['peers', 'updater'],
        rounds: 0,
        worked: 'updater',
        dropped: 1
      })
      await h.expect(
        () =>
          JSON.parse(localStorage.getItem('capy:errors') || '[]').some(
            (e) =>
              e.source === 'update' &&
              e.message ===
                'Update download stalled: 212 s, 2 peers, 141000000 bytes, steps peers>updater, rounds 0, dropped 1, worked updater'
          ),
        'the error log has the stall, in numbers'
      )
    }
  }
}
