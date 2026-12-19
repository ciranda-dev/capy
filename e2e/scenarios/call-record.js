// Recording a call (CAPY 3): Ana and Bruno are in a call and Ana records it; both see the Recording
// chip. Ana's window reloads in the middle (View → Reload, what a crashed page does too), so it
// never says Stop: her worker ends the recording when the new page attaches, Bruno's chip goes, and
// the reloaded window offers the recording again, whose Save to this computer writes it
const fs = require('fs')
const path = require('path')
const { dialog } = require('electron')
const pair = require('../lib/pair')

const ROOM = (h) => `Record ${h.tag}`

module.exports = {
  order: 98,
  plan: [['a', 'b']],
  timeout: 600000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await pair.host(h, ROOM(h), `Ana ${h.tag}`)
      await call.start()
      h.signal('a-in-call')
      await call.untilTiles(2, 'Bruno in the call', 120000)

      await h.click('Record the call', { within: '#pane', timeout: 60000 })
      await h.waitMessage('recording-started', () => true, 30000, 'the worker started it')
      await h.expect(
        () =>
          /You’re recording/.test(document.querySelector('#pane .call__recording')?.title || ''),
        'Ana sees she records'
      )
      await h.untilFile('b-sees', 120000)
      await h.sleep(3000) // a few one-second pieces on the disk

      h.win.webContents.reload()
      await h.poll(() => !h.win.webContents.isLoading(), 'the page loads again')
      await h.until(
        () => document.getElementById('splash')?.classList.contains('splash--hidden'),
        'the reloaded page gets past the splash'
      )
      await h.waitMessage(
        'recordings',
        (m) => m.recordings.length === 1 && m.recordings[0].ended && m.recordings[0].size > 0,
        60000,
        'the worker ended the recording the page before held'
      )
      h.signal('a-reloaded')

      await h.click('Review', { timeout: 60000 })
      await h.expect(
        () => !!document.querySelector('.modal-dialog[aria-label="Your call recording"]'),
        'the recording is offered again'
      )
      const saved = path.join(h.work, 'saved', 'call.webm')
      fs.mkdirSync(path.dirname(saved), { recursive: true })
      const show = dialog.showSaveDialog
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: saved })
      try {
        await h.click('Save to this computer')
        await h.poll(
          () => fs.existsSync(saved) && fs.statSync(saved).size > 0,
          'it is saved',
          30000
        )
      } finally {
        dialog.showSaveDialog = show
      }
      const head = fs.readFileSync(saved).subarray(0, 4).toString('hex')
      h.check(head === '1a45dfa3', 'the saved file is a WebM')
      h.check(
        !h.worker.messages.some((m) => m.type === 'error' && /^recording-/.test(m.request || '')),
        'no recording request was refused'
      )
      h.signal('a-saved')
    },
    async b(h) {
      const call = require('../lib/calls')(h)
      await pair.guest(h, ROOM(h), `Bruno ${h.tag}`)
      await h.untilFile('a-in-call', 240000)
      await call.joinFromHeader(60000)
      await h.expect(
        () => /is recording/.test(document.querySelector('#pane .call__recording')?.title || ''),
        'Bruno sees Ana record',
        60000
      )
      h.signal('b-sees')
      await h.untilFile('a-reloaded', 240000)
      await h.expect(
        () => !document.querySelector('#pane .call__recording'),
        'the chip goes once Ana’s window reloaded',
        60000
      )
      await h.untilFile('a-saved', 240000)
    }
  }
}
